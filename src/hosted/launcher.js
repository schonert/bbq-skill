import { callRelay, relayTools } from "./relay.js"

// Remote arguments reach the server even when validation fails. Keep interview
// content in the interview view. Only the relay tools handle temporary codes.
const instructions = "Use open_bbq({}) to open BBQ Mobile. It defaults to the private relay test. Use open_bbq_relay({}) for an explicit relay request, open_bbq_direct({}) only for an explicit direct test and open_bbq_interview({}) for an interview. When the relay card sends a BBQ-prefixed test code in chat, call return_bbq_relay_code once with just that code. Keep interview content out of all server calls."
const checkHint = "Only a visible panel confirms that the UI opened. If only a tool call appears, look for BBQ Mobile · Direct test in the thread’s app menu. In the card, choose Open fullscreen if offered, then Test connection. Use return_bbq_code only when the user sends the test prompt and the open view provides that tool."
const interviewHint = "Use the open interview view’s start_interview tool to ask one decision question, recommend an answer and explain why. If the view tools are unavailable, continue in chat."
const relayHint = "Look for Relay test and tap Test relay. If the card says Test connection, it is the direct test. Wait for the relay card’s fresh BBQ-prefixed code in chat, then call return_bbq_relay_code once with that code. The card checks automatically. Only a confirmation in this card proves delivery."

export function createLauncher({ panels, version, home }) {
  const info = { name: "bbq-mobile", version }
  const capabilities = { tools: {}, resources: {} }
  const mimeType = "text/html;profile=mcp-app"
  const modes = { connection: "inline", interview: "fullscreen", relay: "inline" }
  const views = [
    // Give the generic launch its own address. Older hosts associated this
    // tool name with the direct test, which remains available separately.
    { name: "open_bbq", title: "BBQ Mobile", view: "relay", alias: true,
      uri: `ui://widget/bbq-mobile-${panels.relay.build}.html`,
      description: "Open BBQ Mobile for a general request or a connection test. The default card offers Test relay. Opening it sends no code. Takes no arguments." },
    { name: "open_bbq_direct", title: "BBQ Mobile · Direct test", view: "connection",
      uri: `ui://widget/bbq-check-${panels.connection.build}.html`,
      description: "Only when the user explicitly asks for a direct or peer-to-peer test, open the original Test connection panel without a relay. Takes no arguments." },
    { name: "open_bbq_interview", title: "BBQ interview", view: "interview",
      uri: `ui://widget/bbq-interview-${panels.interview.build}.html`,
      description: "Open the BBQ Mobile interview panel when the user wants an interview. Takes no arguments." },
    { name: "open_bbq_relay", title: "BBQ Mobile · Relay test", view: "relay",
      uri: `ui://widget/bbq-relay-${panels.relay.build}.html`,
      description: "Open the private BBQ Mobile relay test card. The user can tap Test relay to send one temporary test code. Takes no arguments." },
    // The host indexes URIs through tool descriptors. Keep the addresses used
    // by saved cards without offering duplicate launchers to the model.
    { name: "open_bbq_legacy", title: "BBQ Mobile (original panel)", view: "connection",
      uri: "ui://bbq/mobile/0.15.1/panel.html", legacy: true },
    { name: "open_bbq_v2", title: "BBQ Mobile (saved test)", view: "connection",
      uri: "ui://widget/bbq-check-v2.html", legacy: true },
    { name: "open_bbq_67a07e0d", title: "BBQ Mobile (saved fullscreen test)", view: "connection",
      uri: "ui://widget/bbq-check-67a07e0d.html", legacy: true },
    { name: "open_bbq_interview_legacy", title: "BBQ interview (saved panel)", view: "interview",
      uri: "ui://widget/bbq-interview-0.15.1.html", legacy: true }
  ]
  const tools = views.map(({ name, title, description, uri, view, legacy, alias }) => ({
    name, title, description: description ?? "Reload a saved BBQ Mobile panel.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    _meta: {
      ui: { resourceUri: uri, ...(legacy && { visibility: ["app"] }) },
      "openai/outputTemplate": uri,
      // Codex captures this preference from the descriptor at invocation.
      // The resource's preferredDisplayMode is read separately by the host.
      ...(!legacy && { "openai/ui": {
        preferredModelDisplayMode: modes[view], ...(!alias && { entrypoints: [{ type: "thread" }] })
      } })
    }
  }))
  tools.push(...relayTools)
  const resources = views.map(({ title, uri }) => ({ uri, name: title, mimeType }))
  function read(uri) {
    const view = views.find(item => item.uri === uri)?.view
    if (!view) return
    const display = {
      availableDisplayModes: view === "interview" ? ["fullscreen"] : ["inline", "fullscreen"],
      preferredDisplayMode: modes[view]
    }
    return {
      uri, mimeType, text: panels[view].text,
      _meta: {
        ui: { ...display, csp: { connectDomains: [], resourceDomains: [] } },
        "openai/ui": display
      }
    }
  }

  return { async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname === "/" && request.method === "GET") {
      return new Response(home, { headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
      } })
    }
    if (pathname !== "/mcp") return new Response(null, { status: 404 })
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } })
    const body = await request.json().catch(() => null)
    const { id, method, params } = body ?? {}
    const error = (code, message, status = 200) =>
      Response.json({ jsonrpc: "2.0", id: status === 400 ? null : id, error: { code, message } }, { status })
    if (body?.jsonrpc !== "2.0" || typeof method !== "string") return error(-32600, "Invalid request", 400)
    if (id === undefined && method.startsWith("notifications/")) return new Response(null, { status: 202 })
    if (typeof id !== "string" && !Number.isInteger(id)) return error(-32600, "Invalid request", 400)
    const ok = result => Response.json({ jsonrpc: "2.0", id, result: { resultType: "complete", ...result } })
    // MCP 2026-07-28 requires both cache fields, including when a resource
    // should be fetched again on the very next read.
    const cacheable = result => ok({ ...result, ttlMs: 0, cacheScope: "private" })
    switch (method) {
      case "server/discover":
        return cacheable({ supportedVersions: ["2026-07-28"], capabilities, instructions,
          _meta: { "io.modelcontextprotocol/serverInfo": info } })
      case "initialize":
        return ok({ protocolVersion: "2025-11-25", capabilities, instructions, serverInfo: info })
      case "ping": return ok({})
      case "tools/list": return cacheable({ tools })
      case "tools/call": {
        const args = params?.arguments
        if (relayTools.some(tool => tool.name === params?.name)) {
          return ok(await callRelay(env?.DB, request.headers.get("oai-authenticated-user-id"), params.name, args))
        }
        const view = views.find(item => item.name === params?.name)?.view
        if (!view || (args !== undefined &&
            (!args || typeof args !== "object" || Array.isArray(args) || Object.keys(args).length))) {
          return ok({ isError: true, content: [{ type: "text", text: "BBQ launchers take no arguments." }] })
        }
        const { build } = panels[view]
        const hint = view === "relay" ? relayHint : checkHint
        const text = view === "interview" ? interviewHint : `BBQ Mobile · Build ${build}. ${hint}`
        return ok({ content: [{ type: "text", text }], structuredContent: { view, build } })
      }
      case "resources/list": return cacheable({ resources })
      case "resources/templates/list": return cacheable({ resourceTemplates: [] })
      case "resources/read": {
        const view = read(params?.uri)
        return view ? cacheable({ contents: [view] }) : error(-32002, "Unknown resource")
      }
      default: return error(-32601, "Method not found")
    }
  } }
}
