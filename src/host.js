// The harness running the interview gives the panel its agent name. A command
// prefix can't be discovered, so it is only shown for harnesses listed here.
const known = [
  { match: /codex/i, name: "Codex", sign: "$" },
  { match: /claude/i, name: "Claude", sign: "/" }
]

// Use an MCP client's title, or a name written for people. An identifier such
// as "some-mcp-client" is left out and the panel says "the agent" instead.
export function identify({ name = "", title = "" } = {}) {
  const match = known.find(host => host.match.test(name) || host.match.test(title))
  if (match) return { name: match.name, sign: match.sign }
  const label = (title || (/[A-Z]/.test(name) ? name : "")).trim().slice(0, 40)
  return label ? { name: label, sign: "" } : undefined
}

// The CLI has no MCP handshake, so look for what harnesses set in their shells.
export function identifyShell(env) {
  if (env.CODEX_THREAD_ID) return identify({ name: "codex" })
  if (env.CLAUDECODE) return identify({ name: "claude" })
  return identify({ name: env.AI_AGENT || env.AGENT })
}

export function command(skill, host) {
  return (host?.sign ?? "") + skill
}

export function resumeCommand({ skill, session }, host) {
  return command(skill, host) + " resume " + session
}
