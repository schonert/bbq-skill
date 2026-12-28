import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { root } from "../cli.mjs"
import { stable } from "../release.mjs"
import { installer } from "bbq:package"

const settings = join(dirname(root), "updates.json")
const modes = ["notify", "manual", "automatic"]

function read() {
  if (!existsSync(settings)) return { mode: "notify" }
  const value = JSON.parse(readFileSync(settings, "utf8"))
  if (!modes.includes(value.mode)) throw new Error("Reset the update preference with bbq updates notify.")
  return value
}

function save(value) {
  const temp = settings + "." + process.pid
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: "wx" })
  renameSync(temp, settings)
}

export function preference(mode) {
  if (!mode) return console.log("BBQ updates are set to " + read().mode + ".")
  if (!modes.includes(mode)) throw new Error("Usage: bbq updates notify|manual|automatic")
  save({ mode })
  console.log("Set BBQ updates to " + mode + ".")
}

export function forgetPreference() {
  if (existsSync(settings)) {
    read()
    unlinkSync(settings)
  }
}

// Run the embedded installer. Only the checksums and verified package come from GitHub.
export function update() {
  const result = spawnSync("bash", ["-s", "--", "update"], {
    input: installer, stdio: ["pipe", "inherit", "inherit"], env: { ...process.env, BBQ_HOME: dirname(root) }
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}

// Invoked by the harness before a new interview, never by the MCP server or
// by an open panel. Explicit updates bypass this once-per-day check.
export function checkUpdate(version) {
  if (process.env.BBQ_NO_UPDATE_CHECK) return
  const preferences = read()
  const now = Date.now()
  if (preferences.mode === "manual" || now - preferences.checked < 86400000) return
  const result = spawnSync("bash", ["-s", "--", "check"], {
    input: installer, encoding: "utf8", timeout: 10000
  })
  const latest = result.stdout?.trim()
  if (result.status !== 0 || !stable.test(latest)) return
  const newer = latest.localeCompare(version, "en", { numeric: true }) > 0
  if (newer && preferences.mode === "automatic") {
    save({ ...preferences, checked: now })
    return update()
  }
  if (newer && latest !== preferences.notified) {
    console.log("BBQ " + latest + " is available. Run bbq update when convenient.")
    preferences.notified = latest
  }
  save({ ...preferences, checked: now })
}
