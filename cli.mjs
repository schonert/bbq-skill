#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import pkg from "./package.json" with { type: "json" }
import { latestRelease, stable } from "./release.mjs"
import { prepareSetup, profile, refreshCodex, skillNames } from "./setup.mjs"
import { installReferences } from "./upstream.mjs"

const home = resolve(process.env.BBQ_HOME || join(homedir(), ".local", "share", "bbq"))
const root = join(home, "current")
const server = join(root, "plugin/dist/bbq.cjs")
const mcp = JSON.stringify({ mcpServers: { bbq: { command: "node", args: [server] } } }, null, 2)
const usage = `bbq-skill setup [--skills-dir PATH | --no-links]
bbq-skill setup codex|claude
bbq-skill update

Setup installs BBQ and links only bbq and bbq-with-docs into ~/.agents/skills by default.
Setup and update fetch missing private references from mattpocock/skills on GitHub.
Use --skills-dir to choose a harness's skill directory, or --no-links for direct paths.
The optional Codex and Claude Code installers also register the MCP server.
Update refreshes the shared installation used by all harnesses.`

function installed() {
  const existing = lstatSync(root, { throwIfNoEntry: false })
  if (!existing) return
  const marker = join(root, "install.json")
  if (existing.isDirectory() && existsSync(marker)) {
    const info = JSON.parse(readFileSync(marker, "utf8"))
    if (info.name === pkg.name && Array.isArray(info.codexProfiles)) return info
  }
  throw new Error("Won’t replace an unrecognized installation at " + root)
}

function stage(dir, codexProfiles) {
  for (const path of [".agents/plugins/marketplace.json", "plugin", "skills"]) {
    cpSync(join(import.meta.dirname, path), join(dir, path), { recursive: true, dereference: true })
  }
  // npm excludes symlinks. Give each skill its own copy of the bundled icon.
  for (const name of skillNames) {
    const assets = join(dir, "skills", name, "assets")
    mkdirSync(assets, { recursive: true })
    copyFileSync(join(dir, "plugin/assets/bbq.svg"), join(assets, "bbq.svg"))
  }
  for (const path of ["plugin/dist/bbq.cjs", "plugin/dist/panel.html", "plugin/skills/interview/SKILL.md",
    ...skillNames.map(name => join("skills", name, "SKILL.md"))]) {
    if (!existsSync(join(dir, path))) throw new Error("Missing packaged file " + path)
  }
  const release = { name: pkg.name, version: pkg.version }
  writeFileSync(join(dir, "mcp.json"), mcp + "\n")
  writeFileSync(join(dir, "plugin/dist/release.json"), JSON.stringify(release))
  writeFileSync(join(dir, "install.json"), JSON.stringify({ ...release, codexProfiles }))
}

// Git installs contain the launcher. Always resolve the release, even when npm
// reuses a cached checkout. The release handles its own skill dependencies.
async function runLatest(previous) {
  const { version, url, digest } = await latestRelease()
  if (previous && version.localeCompare(previous.version, "en", { numeric: true }) < 0) {
    throw new Error("Installed BBQ " + previous.version + " is newer than the latest GitHub release " + version + ".")
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw new Error("Cannot download BBQ " + version + " (HTTP " + response.status + ").")
  const archive = Buffer.from(await response.arrayBuffer())
  if ("sha256:" + createHash("sha256").update(archive).digest("hex") !== digest) {
    throw new Error("The BBQ download did not match the GitHub checksum. Installation stopped.")
  }
  const dir = mkdtempSync(join(tmpdir(), "bbq-release-"))
  try {
    execFileSync("tar", ["-xzf", "-", "-C", dir], { input: archive })
    const unpacked = join(dir, "package")
    const manifest = JSON.parse(readFileSync(join(unpacked, "package.json"), "utf8"))
    if (manifest.name !== pkg.name || manifest.version !== version || !existsSync(join(unpacked, "plugin/dist/bbq.cjs"))) {
      throw new Error("Expected a complete BBQ " + version + " package.")
    }
    execFileSync(process.execPath, [join(unpacked, "cli.mjs"), ...process.argv.slice(2)], { stdio: "inherit" })
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

async function run() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    "skills-dir": { type: "string" }, "no-links": { type: "boolean" },
    help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" }
  } })
  if (values.help) return console.log(usage)
  if (values.version) return console.log(pkg.version)
  const [action = "setup", agent] = positionals
  const dir = values["skills-dir"]
  const noLinks = values["no-links"]
  if (positionals.length > 2 || !["setup", "install", "update"].includes(action) ||
      (agent && !["codex", "claude"].includes(agent)) || (agent && (dir || noLinks)) ||
      (noLinks && dir) || dir === "" || (action === "update" && (agent || dir || noLinks))) throw new Error(usage)

  const previous = installed()
  if (!previous && action === "update") throw new Error("No package installation at " + root + ". Run setup first.")
  if (!existsSync(join(import.meta.dirname, "plugin/dist/bbq.cjs"))) return runLatest(previous)
  if (action === "update" && stable.test(previous.version) && pkg.version.localeCompare(previous.version, "en", { numeric: true }) < 0) {
    throw new Error("Won’t downgrade BBQ " + previous.version + " to " + pkg.version + ".")
  }
  const skills = noLinks ? null : dir ? resolve(dir) : join(profile(agent), "skills")
  const setup = action === "update" ? undefined : prepareSetup(root, agent, skills)
  const profiles = new Set(previous?.codexProfiles)
  const codex = agent === "codex" ? profile(agent) : undefined
  if (codex) profiles.add(codex)

  // Never point a harness at an npx cache. Stage the whole release before swapping it in.
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const temp = mkdtempSync(join(home, ".setup-"))
  const next = join(temp, "next"), backup = join(temp, "previous")
  try {
    stage(next, [...profiles])
    await installReferences(next, previous && root)
    if (previous) renameSync(root, backup)
    try {
      renameSync(next, root)
      setup?.()
    } catch (error) {
      if (!existsSync(next)) renameSync(root, next)
      if (previous) renameSync(backup, root)
      throw error
    }
    if (previous) rmSync(backup, { recursive: true })
  } finally {
    if (!existsSync(backup)) rmSync(temp, { recursive: true, force: true })
  }
  console.log("Installed BBQ " + pkg.version + " at " + root)
  // An unavailable optional host must not prevent updates to the shared files.
  for (const path of profiles) {
    if (path === codex || !existsSync(join(path, "skills/bbq"))) continue
    try { refreshCodex(path, root) } catch (error) {
      console.error("Could not refresh the Codex plugin in " + path + ". Retry setup codex. " + error.message)
      process.exitCode = 1
    }
  }
  if (setup && skills) console.log("Linked both skills in " + skills)
  if (setup && !agent) {
    console.log("You can also open either skill directly.")
    for (const name of skillNames) console.log(join(root, "skills", name, "SKILL.md"))
    console.log("For stdio MCP, use " + join(root, "mcp.json") + " or copy the server entry below.")
    console.log(mcp)
  }
  console.log("Start a new conversation to use BBQ. Restart any running BBQ server first.")
}

try { await run() } catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
