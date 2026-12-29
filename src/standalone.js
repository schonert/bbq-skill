import { execFileSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { changeInstallation, installed, refresh, root, run } from "../cli.mjs"
import { pointsAt, serverCommand, skillNames, updateSkillLinks } from "../setup.mjs"
import { verifyReferences } from "../upstream.mjs"
import { main as serve } from "./server.js"
import pkg from "../plugin/plugin.json"
import { languages } from "./locales.js"
// Supplied by the standalone build only. Neither the server nor the panel fetches code.
import { files } from "bbq:package"
import { checkUpdate, forgetPreference, preference, update } from "./updates.js"

const usage = `bbq setup [codex|claude] [--help]
bbq setup [--skills-dir PATH | --no-links]
bbq update
bbq start_interview --plan PATH
bbq save-plan SESSION_ID
bbq project [--context]
bbq save-setup SESSION_ID
bbq save-lessons SESSION_ID
bbq updates [notify|manual|automatic]
bbq rollback
bbq doctor
bbq uninstall
bbq --version`
const home = dirname(root)
const backup = join(home, "previous")
const command = serverCommand(root, true).command
const bin = join(homedir(), ".local", "bin", "bbq")

// Existing manual MCP registrations can continue using node .../bbq.cjs
// until the user switches them to the new command.
const compat = `const { spawn } = require("node:child_process")
const child = spawn(require("node:path").join(__dirname, "bbq"), process.argv.slice(2), {stdio:"inherit"})
for (const signal of ["SIGINT","SIGTERM"]) process.on(signal, () => child.kill(signal))
child.on("exit", code => { process.exitCode = code ?? 1 })
`

function stage(dir, mcp) {
  for (const [file, text] of Object.entries(files)) {
    const path = join(dir, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
  writeFileSync(join(dir, "plugin/mcp.json"), mcp + "\n")
  writeFileSync(join(dir, "plugin/dist/bbq.cjs"), compat)
  const target = serverCommand(dir, true).command
  copyFileSync(process.execPath, target)
  chmodSync(target, 0o755)
}

function check(dir, info) {
  const executable = serverCommand(dir, true).command
  if (!info?.standalone || !lstatSync(executable).isFile()) throw new Error("Missing standalone BBQ installation at " + dir)
  // Thinpack treats spawning process.execPath as a Node subprocess. Test a new
  // build out of process, but inspect the running build directly during doctor.
  const self = realpathSync(process.execPath) === realpathSync(executable)
  const version = self ? pkg.version : execFileSync(executable, ["--version"], { encoding: "utf8", timeout: 10000 }).trim()
  if (version !== info.version) throw new Error("Unexpected BBQ executable version at " + dir)
  const catalog = self ? { languages } : JSON.parse(execFileSync(executable, ["list_languages"], { input: "{}", encoding: "utf8", timeout: 10000 }))
  if (!catalog.languages.includes("en")) throw new Error("BBQ self-test failed.")
  for (const file of ["mcp.json", "plugin/mcp.json"]) {
    const { mcpServers } = JSON.parse(readFileSync(join(dir, file), "utf8"))
    if (mcpServers.bbq.command !== command) throw new Error("Unexpected BBQ server path in " + file)
  }
}

function link(previous) {
  if (previous && !previous.standalone) {
    console.log("For existing Claude Code registrations, run bbq setup claude. Update manual MCP entries using " + join(root, "mcp.json") + " before removing Node.")
  }
  if (!lstatSync(bin, { throwIfNoEntry: false })) {
    mkdirSync(dirname(bin), { recursive: true })
    symlinkSync(command, bin)
  }
  if (!pointsAt(bin, command)) console.log("Left " + bin + " unchanged. Run " + command + " update.")
  else if (!process.env.PATH?.split(":").includes(dirname(bin))) {
    console.log("To use bbq in your terminal, add " + dirname(bin) + " to PATH or run " + bin + " directly.")
  }
}

function checkBackup() {
  const info = installed(backup)
  if (info && !info.standalone) throw new Error("Unrecognized backup at " + backup)
  return info
}

function save(dir) {
  if (checkBackup()) rmSync(backup, { recursive: true })
  renameSync(dir, backup)
}

function rollback(current) {
  const prior = checkBackup()
  if (!prior) throw new Error("No earlier standalone release saved.")
  verifyReferences(backup)
  check(backup, prior)
  // Keep the latest set of linked host profiles when reverting the program.
  writeFileSync(join(backup, "install.json"), JSON.stringify({ ...current, version: prior.version }))
  const temp = mkdtempSync(join(home, ".rollback-"))
  const old = join(temp, "current")
  renameSync(root, old)
  try {
    renameSync(backup, root)
  } catch (error) {
    renameSync(old, root)
    throw error
  }
  renameSync(old, backup)
  updateSkillLinks(root, backup, current.skillDirs)
  rmSync(temp, { recursive: true })
  // A rollback is an explicit choice to stay on an earlier version.
  preference("manual")
  refresh(current.codexProfiles)
  console.log("Restored BBQ " + prior.version + ". Restart the server and open a new conversation.")
}

function uninstall(current) {
  const prior = checkBackup()
  forgetPreference()
  for (const dir of current.skillDirs) {
    for (const name of skillNames) {
      const path = join(dir, name)
      if (pointsAt(path, join(root, "skills", name))) unlinkSync(path)
    }
  }
  if (pointsAt(bin, command)) unlinkSync(bin)
  if (prior) rmSync(backup, { recursive: true })
  rmSync(root, { recursive: true })
  console.log("Removed the BBQ package and its skill links. Saved interviews are unchanged. Remove any remaining client registrations using the setup guide.")
}

async function start() {
  const [action, ...args] = process.argv.slice(2)
  if (["setup", "install", "apply-update", "-h", "--help", "-v", "--version"].includes(action)) {
    return run({ stage, check, checkBackup, save, link, usage })
  }
  if (!["doctor", "update", "updates", "check-update", "rollback", "uninstall"].includes(action)) return serve(true)
  if (args.length > (action === "updates" ? 1 : 0)) throw new Error(usage)
  const current = installed()
  if (!current?.standalone) throw new Error("Run bbq setup first.")
  if (action === "updates") return preference(args[0])
  if (action === "check-update") return checkUpdate(current.version)
  if (action === "rollback") return changeInstallation(current, () => rollback(current))
  if (action === "uninstall") return changeInstallation(current, () => uninstall(current))
  if (action === "doctor") {
    check(root, current)
    verifyReferences(root)
    for (const dir of current.skillDirs) {
      for (const name of skillNames) {
        const path = join(dir, name)
        if (!pointsAt(path, join(root, "skills", name)) || !existsSync(join(path, "SKILL.md"))) throw new Error("Check skill link at " + path)
      }
    }
    return console.log("BBQ " + current.version + " passed its installation checks at " + root)
  }
  update()
}

start().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
