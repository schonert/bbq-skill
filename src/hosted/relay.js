// Only the relay test uses storage. The Site supplies its authenticated caller.
const lifetimeMs = 120000
const format = /^BBQ-[A-F0-9]{16}$/
const empty = { type: "object", properties: {}, additionalProperties: false }
const withCode = {
  type: "object", additionalProperties: false, required: ["code"],
  properties: { code: { type: "string", pattern: format.source, description: "A BBQ relay test code from this chat." } }
}
const panelAccess = { ui: { visibility: ["model", "app"] }, "openai/widgetAccessible": true }
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }

export const relayTools = [
  {
    name: "begin_bbq_relay", title: "Create a BBQ test code",
    description: "Start a two-minute code check. The relay card calls this when tapped. For a user asking to see the relay test, open_bbq_relay instead. Only call directly for a backend diagnostic.",
    inputSchema: empty, annotations: write, _meta: panelAccess
  },
  {
    name: "return_bbq_relay_code", title: "Return a BBQ test code",
    description: "Return only the BBQ-prefixed test code sent by the BBQ relay card in this chat, or a fresh BBQ backend diagnostic code. This records a single match. Never use a login code or interview content.",
    inputSchema: withCode, annotations: write, _meta: { ui: { visibility: ["model"] } }
  },
  {
    name: "check_bbq_relay", title: "Check for the BBQ reply",
    description: "Read the status of a BBQ relay test. The open card checks automatically. Only call directly for a backend diagnostic.",
    inputSchema: withCode, annotations: { ...write, readOnlyHint: true }, _meta: panelAccess
  }
]

function failure(text) {
  return { isError: true, content: [{ type: "text", text }] }
}
function result(data, text = JSON.stringify(data)) {
  return { structuredContent: data, content: [{ type: "text", text }] }
}

async function keyFor(user, code) {
  const input = new TextEncoder().encode(JSON.stringify([user, code]))
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", input))
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("")
}

export async function callRelay(db, user, name, args = {}) {
  if (!user || !db) return failure("The private relay is unavailable. Check your BBQ Mobile connection.")
  if (!args || typeof args !== "object" || Array.isArray(args)) return failure("Invalid relay request.")
  const now = Date.now()
  try {
    if (name === "begin_bbq_relay") {
      if (Object.keys(args).length) return failure("Starting a relay test takes no arguments.")
      const code = "BBQ-" + crypto.randomUUID().replaceAll("-", "").slice(-16).toUpperCase()
      const key = await keyFor(user, code)
      await db.batch([
        db.prepare("DELETE FROM bbq_relay WHERE expires_at <= ?").bind(now),
        db.prepare("INSERT INTO bbq_relay (test_key, expires_at) VALUES (?, ?)").bind(key, now + lifetimeMs)
      ])
      return result({ code, lifetimeMs })
    }

    if (Object.keys(args).length !== 1 || typeof args.code !== "string" || !format.test(args.code)) {
      return failure("Expected only a BBQ relay test code.")
    }
    const key = await keyFor(user, args.code)
    if (name === "return_bbq_relay_code") {
      // Only one caller can change a pending test to returned, even on a retry.
      const saved = await db.prepare(
        "UPDATE bbq_relay SET returned = 1 WHERE test_key = ? AND expires_at > ? AND returned = 0"
      ).bind(key, now).run()
      return saved.meta.changes === 1
        ? result({ state: "returned" }, "The relay matched the test code. Only the original card can confirm that it received the reply.")
        : failure("No pending relay test matches this code. It may have expired or already been returned.")
    }
    if (name === "check_bbq_relay") {
      const row = await db.prepare(
        "SELECT returned FROM bbq_relay WHERE test_key = ? AND expires_at > ?"
      ).bind(key, now).first()
      return result({ state: !row ? "expired" : row.returned ? "returned" : "waiting" })
    }
    return failure("Unknown relay operation.")
  } catch {
    return failure("Couldn’t reach the relay store. Try again.")
  }
}
