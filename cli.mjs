#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import { homedir, tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"
import { parseArgs } from "node:util"
import pkg from "./package.json" with { type: "json" }
import { latestRelease, stable, standaloneTarget } from "./release.mjs"
import { prepareSetup, profile, refreshCodex, serverCommand, skillNames, updateSkillLinks } from "./setup.mjs"
import { verifyReferences } from "./upstream.mjs"

// A host may launch BBQ without the BBQ_HOME used at setup. macOS can report
// the launcher symlink as execPath, while Linux reports the physical file.
function standaloneHome() {
  const executable = realpathSync(process.execPath)
  const suffix = "/current/plugin/dist/bbq"
  if (!executable.endsWith(suffix)) return
  // Keep the original spelling of symlinked directories used in MCP and skill links.
  const launcher = join(homedir(), ".local", "bin", "bbq")
  if (lstatSync(launcher, { throwIfNoEntry: false })?.isSymbolicLink()) {
    const target = resolve(launcher, "..", readlinkSync(launcher))
    if (target.endsWith(suffix) && existsSync(target) && realpathSync(target) === executable) {
      return resolve(target, "../../../..")
    }
  }
  return resolve(executable, "../../../..")
}
const home = resolve(process.env.BBQ_HOME || (!import.meta.url && standaloneHome()) || join(homedir(), ".local", "share", "bbq"))
export const root = join(home, "current")
const usage = `bbq-skill setup [--skills-dir PATH | --no-links]
bbq-skill setup codex|claude
bbq-skill update

GitHub launcher options: --standalone to migrate, --node to use the Node package.

Setup installs BBQ and links bbq, bbq-a-plan-document and bbq-with-docs into ~/.agents/skills by default.
Each release includes the original grilling and domain-modeling instructions privately.
Use --skills-dir to choose a harness's skill directory, or --no-links for direct paths.
The optional Codex and Claude Code installers also register the MCP server.
Update refreshes the shared installation used by all harnesses.`

export function installed(directory = root) {
  const existing = lstatSync(directory, { throwIfNoEntry: false })
  if (!existing) return
  const marker = join(directory, "install.json")
  if (existing.isDirectory() && existsSync(marker)) {
    const info = JSON.parse(readFileSync(marker, "utf8"))
    if (info.name === pkg.name && stable.test(info.version) && Array.isArray(info.codexProfiles) &&
        (!info.standalone || Array.isArray(info.skillDirs))) return info
  }
  throw new Error("Won’t replace an unrecognized installation at " + directory)
}

// Serialize directory swaps, rollback and removal. Downloads run outside this
// lock, so compare the marker once more before replacing a staged installation.
export function changeInstallation(previous, change) {
  const data = process.env.BBQ_DATA || process.env.GRILL_DATA
  for (const dir of [root, join(home, "previous")]) {
    if (data && (resolve(data) === dir || resolve(data).startsWith(dir + sep))) {
      throw new Error("Move your session directory outside the managed installation before continuing.")
    }
  }
  const lock = join(home, ".install-lock")
  try { mkdirSync(lock) } catch (error) {
    if (error.code !== "EEXIST") throw error
    throw new Error("Another BBQ installation is in progress. Check " + lock + " before retrying.")
  }
  try {
    if (JSON.stringify(installed()) !== JSON.stringify(previous)) throw new Error("BBQ changed during installation. Retry setup.")
    change()
  } finally { rmSync(lock, { recursive: true }) }
}

function stage(dir, info, mcp, native) {
  if (native) native.stage(dir, mcp)
  else for (const path of [".agents/plugins/marketplace.json", "plugin", "skills"]) {
    cpSync(join(import.meta.dirname, path), join(dir, path), { recursive: true, dereference: true })
  }
  // npm excludes symlinks. Give each skill its own copy of the bundled icon.
  for (const name of skillNames) {
    const assets = join(dir, "skills", name, "assets")
    mkdirSync(assets, { recursive: true })
    copyFileSync(join(dir, "plugin/assets/bbq.svg"), join(assets, "bbq.svg"))
  }
  const runtime = native ? ["plugin/dist/bbq"] : ["plugin/dist/bbq.cjs", "plugin/dist/panel.html"]
  for (const path of [...runtime, "plugin/skills/interview/SKILL.md",
    ...skillNames.map(name => join("skills", name, "SKILL.md"))]) {
    if (!existsSync(join(dir, path))) throw new Error("Missing packaged file " + path)
  }
  const release = { name: pkg.name, version: pkg.version, ...(native && { command: serverCommand(root, true).command }) }
  writeFileSync(join(dir, "mcp.json"), mcp + "\n")
  writeFileSync(join(dir, "plugin/dist/release.json"), JSON.stringify(release))
  writeFileSync(join(dir, "install.json"), JSON.stringify(info))
}

// Git installs contain the launcher. Always resolve the release, even when npm
// reuses a cached checkout. Local release archives work offline.
async function runLatest(previous, values, action, agent) {
  const required = values.standalone || previous?.standalone
  const target = !values.node && (!previous || required) ? standaloneTarget() : undefined
  const { version, url, digest, standalone } = await latestRelease(fetch, { target, required })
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
    const args = agent ? [action, agent] : [action]
    if (values["no-links"]) args.push("--no-links")
    if (values["skills-dir"]) args.push("--skills-dir", values["skills-dir"])
    if (standalone) {
      const file = join(dir, "bbq")
      writeFileSync(file, gunzipSync(archive, { maxOutputLength: 64 * 1024 * 1024 }), { mode: 0o700 })
      if (execFileSync(file, ["--version"], { encoding: "utf8" }).trim() !== version) throw new Error("Unexpected BBQ version.")
      if (action === "update") args[0] = "apply-update"
      return execFileSync(file, args, { stdio: "inherit" })
    }
    execFileSync("tar", ["-xzf", "-", "-C", dir], { input: archive })
    const unpacked = join(dir, "package")
    const manifest = JSON.parse(readFileSync(join(unpacked, "package.json"), "utf8"))
    if (manifest.name !== pkg.name || manifest.version !== version || !existsSync(join(unpacked, "plugin/dist/bbq.cjs"))) {
      throw new Error("Expected a complete BBQ " + version + " package.")
    }
    execFileSync(process.execPath, [join(unpacked, "cli.mjs"), ...args], { stdio: "inherit" })
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

export async function run(native) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    "skills-dir": { type: "string" }, "no-links": { type: "boolean" },
    ...(!native && { standalone: { type: "boolean" }, node: { type: "boolean" } }),
    help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" }
  } })
  if (values.help) return console.log(native ? native.usage : usage)
  if (values.version) return console.log(pkg.version)
  const [command = "setup", agent] = positionals
  const action = native && command === "apply-update" ? "update" : command
  const dir = values["skills-dir"]
  const noLinks = values["no-links"]
  if ((values.node && values.standalone) || positionals.length > 2 || !["setup", "install", "update"].includes(action) ||
      (agent && !["codex", "claude"].includes(agent)) || (agent && (dir || noLinks)) ||
      (noLinks && dir) || dir === "" || (action === "update" && (agent || dir || noLinks))) throw new Error(native ? native.usage : usage)

  const previous = installed()
  if (!previous && action === "update") throw new Error("No package installation at " + root + ". Run setup first.")
  if (!native) {
    if (previous?.standalone && values.node) throw new Error("A standalone installation already exists. Use bbq update.")
    if (!existsSync(join(import.meta.dirname, "plugin/dist/bbq.cjs"))) return runLatest(previous, values, action, agent)
    if (previous?.standalone || values.standalone) throw new Error("Use bbq update or the curl installer for a standalone installation.")
  }
  if (previous && pkg.version.localeCompare(previous.version, "en", { numeric: true }) < 0) {
    throw new Error("Won’t downgrade BBQ " + previous.version + " to " + pkg.version + ".")
  }
  const skills = noLinks ? null : dir ? resolve(dir) : join(profile(agent), "skills")
  const setup = action === "update" ? undefined : prepareSetup(root, agent, skills, !!native)
  const profiles = new Set(previous?.codexProfiles)
  const codex = agent === "codex" ? profile(agent) : undefined
  if (codex) profiles.add(codex)

  const directories = new Set(previous?.skillDirs)
  if (setup && skills) directories.add(skills)
  const info = {
    name: pkg.name, version: pkg.version, standalone: !!native,
    codexProfiles: [...profiles], skillDirs: [...directories]
  }
  const mcp = JSON.stringify({ mcpServers: { bbq: serverCommand(root, !!native) } }, null, 2)
  // Never point a harness at an npx cache. Stage the whole release before swapping it in.
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const temp = mkdtempSync(join(home, ".setup-"))
  const next = join(temp, "next"), backup = join(temp, "previous")
  try {
    stage(next, info, mcp, native)
    verifyReferences(next)
    if (native) native.check(next, info)
    changeInstallation(previous, () => {
      const save = native && previous?.standalone && previous.version !== pkg.version
      if (save) native.checkBackup()
      if (previous) renameSync(root, backup)
      try {
        renameSync(next, root)
        setup?.()
      } catch (error) {
        if (!existsSync(next)) renameSync(root, next)
        if (previous) renameSync(backup, root)
        throw error
      }
      if (previous && !noLinks) updateSkillLinks(root, backup, directories)
      if (save) native.save(backup)
      else if (previous) rmSync(backup, { recursive: true })
    })
  } finally {
    if (!existsSync(backup)) rmSync(temp, { recursive: true, force: true })
  }
  console.log("Installed BBQ " + pkg.version + " at " + root)
  if (native) native.link(previous)
  refresh(profiles, codex)
  if (setup && skills) console.log("Linked BBQ skills in " + skills)
  if (setup && !agent) {
    console.log("You can also open any skill directly.")
    for (const name of skillNames) console.log(join(root, "skills", name, "SKILL.md"))
    console.log("For stdio MCP, use " + join(root, "mcp.json") + " or copy the server entry below.")
    console.log(mcp)
  }
  console.log("Start a new conversation to use BBQ. Restart any running BBQ server first.")
}

export function refresh(profiles, codex) {
  // An unavailable optional host must not prevent updates to the shared files.
  for (const path of profiles) {
    if (path === codex || !existsSync(join(path, "skills/bbq"))) continue
    try { refreshCodex(path, root) } catch (error) {
      console.error("Could not refresh the Codex plugin in " + path + ". Retry setup codex. " + error.message)
      process.exitCode = 1
    }
  }
}

if (import.meta.url) run().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
