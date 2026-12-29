// The connection card loads independently of the interview SDK and fonts.
// Use the MCP Apps postMessage protocol with the embedding window only.
const status = document.querySelector("#status")
const discovery = document.querySelector("#discovery")
const detail = document.querySelector(".summary")
const intro = detail.textContent
const button = document.querySelector("#test")
const expand = document.querySelector("#expand")
const mode = document.querySelector("#mode")
const displayNote = document.querySelector("#display-note")
const web = document.querySelector("#web")
const main = document.querySelector("main")
status.textContent = "Script started. Connecting to chat…"

const tool = {
  name: "return_bbq_code",
  description: "Return the six-digit test code in the user’s message to this open BBQ card.",
  inputSchema: {
    type: "object", properties: { code: { type: "string", pattern: "^[0-9]{6}$" } },
    required: ["code"], additionalProperties: false
  }
}
let pending, timer, manual, connected, listed
function setPending(code) {
  // Let hosts that refresh on demand know when a reply becomes actionable.
  // The tool description never carries the code.
  const changed = Boolean(pending) !== Boolean(code)
  pending = code
  if (connected && changed) send({ method: "notifications/tools/list_changed" })
}
function receive(args, via) {
  if (!pending || args?.code !== pending || Object.keys(args).length !== 1) {
    return { isError: true, content: [{ type: "text", text: "No matching test in this card." }] }
  }
  clearTimeout(timer)
  status.textContent = "ChatGPT returned " + pending + " through " + via + "."
  setPending()
  document.querySelector("h1").textContent = manual ? "Panel tool confirmed" : "Two-way connection confirmed"
  detail.classList.remove("copy")
  detail.textContent = manual
    ? "ChatGPT can reach this panel. Automatic messages from the panel are still unconfirmed."
    : "Ask ChatGPT to open the BBQ interview and tell it what you want to decide."
  button.hidden = true
  expand.hidden = displayNote.hidden = true
  return { content: [{ type: "text", text: "The code reached the test card. Use open_bbq_interview with no arguments if the user requests an interview." }] }
}

const requests = new Map()
let nextId = 0
function send(packet) {
  window.parent.postMessage({ jsonrpc: "2.0", ...packet }, "*")
}
function request(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    const timeout = setTimeout(() => {
      requests.delete(id)
      reject(new Error("No response from chat"))
    }, 10000)
    requests.set(id, response => {
      clearTimeout(timeout)
      requests.delete(id)
      if (response.error) reject(response.error)
      else resolve(response.result)
    })
    send({ id, method, params })
  })
}
window.addEventListener("message", ({ source, data }) => {
  if (source !== window.parent || data?.jsonrpc !== "2.0") return
  const { id, method, params } = data
  if (method === "ui/notifications/host-context-changed") return display(params)
  if (id == null) return
  if (!method) return requests.get(id)?.(data)
  if (method === "tools/list") {
    listed = true
    discovery.textContent = "The host requested this panel’s tool list."
    const description = tool.description + (pending ? " This panel is waiting for a reply." : "")
    return send({ id, result: { tools: [{ ...tool, description }] } })
  }
  if (method === "tools/call" && params?.name === tool.name) {
    return send({ id, result: receive(params.arguments, "MCP Apps") })
  }
  if (method === "ping" || method === "ui/resource-teardown") return send({ id, result: {} })
  send({ id, error: { code: -32601, message: "Method not found" } })
})
window.addEventListener("openai:set_globals", event => {
  const globals = event.detail?.globals
  if (globals?.displayMode || globals?.safeArea) display(globals)
})

// An expanded view can acquire WebMCP after the inline card has started.
// Registration is separate from the host asking for tools over MCP Apps.
let registering, registered
async function registerWebTool() {
  if (registering || registered) return
  registering = true
  try {
    if (!document.modelContext?.registerTool) {
      web.textContent = "WebMCP is unavailable in this view."
      return
    }
    await document.modelContext.registerTool({ ...tool, execute: async args => receive(args, "WebMCP") })
    registered = true
    web.textContent = "WebMCP registered the reply tool."
  } catch {
    web.textContent = "WebMCP could not register the reply tool."
  } finally { registering = false }
}

let available
function display(context = {}) {
  if (context.availableDisplayModes) available = context.availableDisplayModes
  const insets = context.safeAreaInsets ?? context.safeArea?.insets
  for (const edge of ["top", "bottom"]) {
    if (Number.isFinite(insets?.[edge])) main.style.setProperty("--safe-" + edge, insets[edge] + "px")
  }
  const current = context.displayMode ?? main.dataset.mode ?? window.openai?.displayMode
  if (current) main.dataset.mode = current
  const full = current === "fullscreen"
  mode.textContent = full ? "Fullscreen" : current === "inline" ? "Inline" : "Mode unknown"
  expand.hidden = full || button.hidden || available?.includes("fullscreen") === false
  if (full || button.hidden) displayNote.hidden = true
  registerWebTool()
}

expand.onclick = async () => {
  expand.disabled = true
  displayNote.hidden = true
  const params = { mode: "fullscreen" }
  try {
    const result = connected ? await request("ui/request-display-mode", params).catch(error => {
      if (error.code !== -32601) throw error
      return window.openai?.requestDisplayMode?.(params)
    }) : await window.openai?.requestDisplayMode?.(params)
    if (result?.mode) display({ displayMode: result.mode })
    else if (window.openai?.displayMode) display(window.openai)
  } catch { /* The host may not support changing modes. */ }
  expand.disabled = false
  if (!expand.hidden) {
    displayNote.textContent = "The host didn’t confirm fullscreen. You can still test this view."
    displayNote.hidden = false
  }
}

// A host may accept ui/message without showing the model any panel tools.
// A manual round trip verifies only the direction back to the card.
function ready(sendPrompt) {
  status.textContent = sendPrompt ? "Ready to send a test message." : "This host does not offer message sending. You can run the test manually."
  button.textContent = sendPrompt ? "Test connection" : "Show test prompt"
  button.disabled = false
  button.onclick = async () => {
    clearTimeout(timer)
    const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000)
    setPending(code)
    manual = false
    detail.textContent = intro
    detail.classList.remove("copy")
    const prompt = 'Test the open BBQ panel. Call its return_bbq_code tool with {"code":"' + code +
      '"}. Only use this panel’s direct tool. If unavailable, say so in chat. Do not open a new panel or use a server tool.'
    const copy = () => {
      if (pending !== code) return
      manual = true
      status.textContent = "Copy this into the same chat and keep this panel open."
      detail.textContent = prompt
      detail.classList.add("copy")
      button.textContent = "New code"
      button.disabled = false
    }
    if (!sendPrompt) return copy()
    button.disabled = true
    status.textContent = "Sending code " + code + "…"
    try {
      const reply = await sendPrompt(prompt)
      if (pending !== code) return
      if (reply?.isError) return copy()
      status.textContent = "Chat accepted the message. Waiting for code " + code + " to come back here…"
      timer = setTimeout(() => {
        status.textContent = listed || registered
          ? "No code has returned yet. A reply in chat alone doesn’t confirm tool access."
          : "No code has returned yet. Chat accepted the message, but this panel hasn’t detected a direct way to reply."
        button.textContent = "Try again"
        button.disabled = false
      }, 20000)
    } catch { copy() }
  }
}

function compatibilitySender() {
  if (typeof window.openai?.sendFollowUpMessage === "function") {
    return prompt => window.openai.sendFollowUpMessage({ prompt })
  }
}

async function connect() {
  registerWebTool()
  try {
    const { hostCapabilities, hostContext } = await request("ui/initialize", {
      appInfo: { name: "BBQ Mobile", version: "1.0.0" },
      protocolVersion: "2026-01-26",
      appCapabilities: { tools: { listChanged: true }, availableDisplayModes: ["inline", "fullscreen"] }
    })
    connected = true
    send({ method: "ui/notifications/initialized", params: {} })
    display(hostContext)
    ready(hostCapabilities?.message?.text
      ? text => request("ui/message", { role: "user", content: [{ type: "text", text }] })
      : compatibilitySender())
    new ResizeObserver(() => send({
      method: "ui/notifications/size-changed", params: { height: main.offsetHeight }
    })).observe(main)
  } catch {
    const fallback = compatibilitySender()
    if (fallback) {
      display()
      return ready(fallback)
    }
    status.textContent = "The card loaded, but ChatGPT didn’t connect to it. Try reopening BBQ Mobile."
    button.hidden = true
  }
}
connect()
