import { execFileSync } from "node:child_process"
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readdirSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve, sep } from "node:path"
import { sources } from "../../../../upstream.mjs"

const repo = resolve(import.meta.dirname, "../../../..")
const environments = join(repo, "test/spec/environments")

function copyEnvironment(name, target) {
  const choices = readdirSync(environments, { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name)
  if (!choices.includes(name)) throw new Error("Choose an environment from " + choices.join(", "))
  cpSync(join(environments, name), target, {
    recursive: true,
    filter(path) {
      const file = lstatSync(path)
      if (!file.isDirectory() && !file.isFile()) throw new Error("Expected a regular fixture at " + path)
      return !path.endsWith(sep + ".gitkeep")
    }
  })
}

function stageBuild(build, selected) {
  // Compile the checkout in a private tree. Even simultaneous source builds
  // must never replace a sibling run's panel, server or skill references.
  const packaged = selected && statSync(selected).isDirectory()
  const source = packaged ? selected : repo
  const copy = path => cpSync(join(source, path), join(build, path), { recursive: true, dereference: true })
  for (const path of ["skills", "plugin/skills", "plugin/plugin.json"]) copy(path)
  if (!selected) {
    for (const path of ["build.mjs", "build-panel.mjs", "upstream.mjs", "release.mjs", "package.json",
      "package-lock.json", "src", "site/cover-day.webp", "site/cover-night.webp",
      "plugin/assets/Matt-Pocock-skills-LICENSE.txt"]) copy(path)
    const modules = join(build, "node_modules")
    symlinkSync(join(repo, "node_modules"), modules, "dir")
    execFileSync(process.execPath, ["build.mjs"], { cwd: build, stdio: ["ignore", "ignore", "inherit"] })
    unlinkSync(modules)
    return
  }

  const dist = join(build, "plugin/dist")
  mkdirSync(dist)
  const from = packaged ? join(source, "plugin/dist") : dirname(selected)
  const cli = packaged ? join(from, existsSync(join(from, "bbq")) ? "bbq" : "bbq.cjs") : selected
  if (cli.endsWith(".cjs")) {
    copyFileSync(cli, join(dist, "bbq.cjs"))
    copyFileSync(join(from, "panel.html"), join(dist, "panel.html"))
  } else {
    copyFileSync(cli, join(dist, "bbq"))
  }
  if (packaged) copy("plugin/dist/mattpocock")
  else {
    // A loose executable has no skill package. Pair it with this checkout's guides.
    mkdirSync(join(dist, "mattpocock"))
    for (const [path, original] of Object.entries(sources)) {
      if (path.startsWith("dist/")) copyFileSync(join(repo, "node_modules/mattpocock-skills", original), join(build, "plugin", path))
    }
  }
}

const [environment = "empty", selected, ...extra] = process.argv.slice(2)
if (extra.length) throw new Error("Usage: node prepare.mjs ENVIRONMENT [BUILD]")
const temp = realpathSync(tmpdir())
if (temp === repo || temp.startsWith(repo + sep)) throw new Error("Choose a system temp directory outside the BBQ checkout.")
const run = mkdtempSync(join(temp, "bbq-workspace-"))
try {
  copyEnvironment(environment, join(run, "project"))
  for (const dir of ["home", "data", "tmp"]) mkdirSync(join(run, dir))
  stageBuild(join(run, "build"), selected && realpathSync(selected))
  symlinkSync(process.execPath, join(run, "node"))
  copyFileSync(join(import.meta.dirname, "bbq.sh"), join(run, "bbq"))
  chmodSync(join(run, "bbq"), 0o700)
  console.log(run)
} catch (error) {
  rmSync(run, { recursive: true, force: true })
  throw error
}
