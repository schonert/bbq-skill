import { execFileSync, spawnSync } from "node:child_process"
import { lstatSync, mkdirSync, readlinkSync, symlinkSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

const root = import.meta.dirname
const claude = process.argv[2] === "claude"
const home = claude
  ? process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude")
  : process.env.CODEX_HOME || join(homedir(), ".codex")
const skills = join(home, "skills")
const pending = []

// Check both names before registering anything or creating either link.
for (const name of ["bbq", "bbq-with-docs"]) {
  const source = join(root, "skills", name)
  const target = join(skills, name)
  const existing = lstatSync(target, { throwIfNoEntry: false })
  if (!existing) {
    pending.push({ source, target })
    continue
  }
  if (existing.isSymbolicLink() && resolve(skills, readlinkSync(target)) === source) continue
  throw new Error("An existing skill already uses " + target + ". It was left unchanged.")
}

if (claude) {
  const server = join(root, "plugin", "dist", "bbq.cjs")
  // Ignore project and local servers. Keep the same cwd for relative CLAUDE_CONFIG_DIR paths.
  const found = spawnSync("claude", ["--setting-sources", "user", "mcp", "get", "bbq"], { encoding: "utf8" })
  if (found.error) throw found.error
  if (found.status === 1 && found.stderr.includes('No MCP server named "bbq"')) {
    execFileSync("claude", ["mcp", "add", "--scope", "user", "bbq", "--", "node", server], { stdio: "inherit" })
  } else if (found.status !== 0) {
    throw new Error("Unable to check Claude's user MCP servers. " + found.stderr.trim())
  } else {
    const lines = found.stdout.split("\n").map(line => line.trim())
    if (!lines.includes("Command: node") || !lines.includes("Args: " + server)) {
      throw new Error("Claude already has another MCP server named bbq. It was left unchanged.")
    }
  }
} else {
  execFileSync("codex", ["plugin", "marketplace", "add", root], { stdio: "inherit" })
  execFileSync("codex", ["plugin", "add", "bbq@bbq-skill"], { stdio: "inherit" })
}
mkdirSync(skills, { recursive: true })
for (const { source, target } of pending) symlinkSync(source, target, "dir")
console.log(claude
  ? "Open a new Claude Code session and use /bbq or /bbq-with-docs with your topic."
  : "Open a new Codex thread and use $bbq or $bbq-with-docs with your topic.")
