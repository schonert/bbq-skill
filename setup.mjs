import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readlinkSync, realpathSync, symlinkSync, unlinkSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const skillNames = ["bbq", "bbq-a-plan-document", "bbq-review", "bbq-setup", "bbq-with-docs"]
const linkType = process.platform === "win32" ? "junction" : "dir"

export function pointsAt(path, target) {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() &&
    resolve(dirname(path), readlinkSync(path)) === target
}

// An update swaps the package under existing links. Only add newly shipped
// skills to still-connected profiles, and remove their own links on rollback.
export function updateSkillLinks(root, previous, directories) {
  for (const name of skillNames) {
    const target = join(root, "skills", name)
    const available = existsSync(target)
    if (available === existsSync(join(previous, "skills", name))) continue
    for (const dir of directories) {
      const path = join(dir, name)
      try {
        if (!available) {
          if (pointsAt(path, target)) unlinkSync(path)
        } else if (pointsAt(join(dir, "bbq"), join(root, "skills/bbq")) && !pointsAt(path, target)) {
          symlinkSync(target, path, linkType)
        }
      } catch (error) {
        console.error("Could not update the BBQ skill link at " + path + ". " + error.message)
      }
    }
  }
}

export function profile(agent) {
  if (agent === "codex") return resolve(process.env.CODEX_HOME || join(homedir(), ".codex"))
  if (agent === "claude") return resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"))
  return join(homedir(), ".agents")
}

export function serverCommand(root, standalone = false) {
  const server = join(root, "plugin", "dist", "bbq")
  return standalone ? { type: "stdio", command: server, args: ["mcp"] } : { command: "node", args: [server + ".cjs"] }
}

function claudeRegistration(root, standalone) {
  const target = serverCommand(root, standalone)
  const add = ({ command, args }) => execFileSync("claude", ["mcp", "add", "--scope", "user", "bbq", "--", command, ...args], { stdio: "inherit" })
  // Ignore project and local servers. Keep the same cwd for relative CLAUDE_CONFIG_DIR paths.
  const found = spawnSync("claude", ["--setting-sources", "user", "mcp", "get", "bbq"], { encoding: "utf8" })
  if (found.error) throw found.error
  if (found.status === 1 && found.stderr.includes('No MCP server named "bbq"')) {
    return () => add(target)
  }
  if (found.status !== 0) throw new Error("Unable to check Claude's user MCP servers. " + found.stderr.trim())
  const lines = found.stdout.split("\n").map(line => line.trim())
  const matches = ({ command, args }) => lines.includes("Command: " + command) && lines.includes("Args: " + args.join(" "))
  if (matches(target)) return
  const legacy = serverCommand(root)
  if (!standalone || !matches(legacy)) throw new Error("Claude already has another MCP server named bbq. It was left unchanged.")
  // Only an explicit setup claude may replace this installation's old Node entry.
  return () => {
    execFileSync("claude", ["mcp", "remove", "bbq", "-s", "user"], { stdio: "inherit" })
    try { add(target) } catch (error) {
      add(legacy)
      throw error
    }
  }
}

export function refreshCodex(home, root) {
  const options = { cwd: root, env: { ...process.env, CODEX_HOME: home } }
  // A user may have since disconnected, disabled or replaced this plugin.
  if (root) {
    const list = execFileSync("codex", ["plugin", "list", "--marketplace", "bbq-skill", "--json"], options)
    const source = realpathSync(join(root, "plugin"))
    if (!JSON.parse(list).installed.some(plugin => {
      const path = plugin.source?.path
      return plugin.pluginId === "bbq@bbq-skill" && plugin.enabled &&
        typeof path === "string" && isAbsolute(path) && existsSync(path) && realpathSync(path) === source
    })) return
  }
  execFileSync("codex", ["plugin", "add", "bbq@bbq-skill"], {
    ...options, stdio: "inherit"
  })
}

// Check all skills and any existing server before installing or replacing files.
export function prepareSetup(root, agent, skills = join(profile(agent), "skills"), standalone = false) {
  const pending = []
  for (const name of skills ? skillNames : []) {
    const source = join(root, "skills", name)
    const target = join(skills, name)
    const existing = lstatSync(target, { throwIfNoEntry: false })
    if (!existing) pending.push({ source, target })
    else if (!existing.isSymbolicLink() || resolve(skills, readlinkSync(target)) !== source) {
      throw new Error("An existing skill already uses " + target + ". It was left unchanged.")
    }
  }

  const register = agent === "claude" ? claudeRegistration(root, standalone) : undefined
  return () => {
    if (agent === "codex") {
      execFileSync("codex", ["plugin", "marketplace", "add", root], { stdio: "inherit", cwd: root })
      refreshCodex(profile("codex"))
    }
    register?.()
    if (pending.length) mkdirSync(skills, { recursive: true })
    for (const { source, target } of pending) symlinkSync(source, target, linkType)
  }
}

// Development installs deliberately link the checkout. The npm CLI uses a persistent copy.
if (import.meta.url && process.argv[1] === fileURLToPath(import.meta.url)) {
  const agent = process.argv[2] || "codex"
  prepareSetup(import.meta.dirname, agent)()
  const prefix = agent === "claude" ? "/" : "$"
  console.log(agent === "claude" ? "Open a new Claude Code session." : "Open a new Codex thread.")
  console.log("Choose from " + skillNames.map(name => prefix + name).join(", ") + ".")
}
