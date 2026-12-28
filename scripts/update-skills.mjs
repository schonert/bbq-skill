import { execFileSync } from "node:child_process"
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { lockedCommit, sources } from "../upstream.mjs"
import pkg from "../package.json" with { type: "json" }

const repository = "https://github.com/mattpocock/skills.git"
const lock = () => JSON.parse(readFileSync("package-lock.json", "utf8"))
const git = args => execFileSync("git", args, { encoding: "utf8", timeout: 60000 }).trim()

// Compare the exact files consumed by BBQ even if upstream hasn't cut a tag.
// Fetch just the two snapshots into a disposable repo, never into BBQ's history.
export function checkSkills(current, remote = repository) {
  const latest = git(["ls-remote", "--exit-code", remote, "refs/heads/main"]).split("\t")[0]
  if (!/^[a-f0-9]{40}$/.test(latest)) throw new Error("Missing mattpocock/skills main revision.")
  if (latest === current) return { latest, changed: [] }
  const dir = mkdtempSync(join(tmpdir(), "bbq-upstream-"))
  try {
    git(["init", "--quiet", "--bare", dir])
    git(["-C", dir, "fetch", "--quiet", "--no-tags", "--depth=1", remote, current, latest])
    const diff = git(["-C", dir, "diff", "--name-only", current, latest, "--", ...Object.values(sources)])
    return { latest, changed: diff ? diff.split("\n") : [] }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

export function skillReleaseNotes(changelog, version, revision) {
  const heading = "## Unreleased"
  if (!changelog.includes(heading) || !/^[0-9a-f]{40}$/.test(revision)) throw new Error("Missing Unreleased section or skill revision.")
  const entry = `- Updated the bundled [Matt Pocock skills](https://github.com/mattpocock/skills/tree/${revision}).`
  return changelog.replace(heading, `${heading}\n\n## ${version}\n\n${entry}`)
}

export function prepareRelease(latest) {
  // Resolve the moving GitHub branch once. Both tests and the release build
  // use this same lockfile, even if main advances again during the run.
  const npm = args => execFileSync("npm", args, { stdio: "inherit" })
  npm(["update", "mattpocock-skills", "--package-lock-only", "--ignore-scripts", "--no-fund", "--no-audit"])
  if (lockedCommit(lock()) !== latest) throw new Error("Upstream changed during the check. Rerun the workflow.")
  npm(["version", "patch", "--no-git-tag-version", "--ignore-scripts"])
  const version = lock().version
  const path = "plugin/plugin.json"
  const plugin = readFileSync(path, "utf8")
  if (JSON.parse(plugin).version !== pkg.version) throw new Error("Unexpected BBQ plugin version.")
  writeFileSync(path, plugin.replace(`"version": "${pkg.version}"`, `"version": "${version}"`))
  writeFileSync("CHANGELOG.md", skillReleaseNotes(readFileSync("CHANGELOG.md", "utf8"), version, latest))
}

if (import.meta.main) {
  const current = lockedCommit(lock())
  const { latest, changed } = checkSkills(current)
  console.log(`mattpocock/skills ${latest}`)
  if (changed.length) {
    console.log("Changed files", ...changed)
    if (process.argv.includes("--release")) prepareRelease(latest)
  } else console.log("The bundled skills are current.")
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed.length > 0}\ncommit=${latest}\n`)
  }
}
