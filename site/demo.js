import { interview } from "./interview.js"

// Minimal MCP Apps host, using the same handshake as the panel integration tests.
export function mount(container, demo, theme, updateHint) {
  const frame = document.createElement("iframe")
  frame.title = demo.persona + " interview"
  frame.loading = "lazy"
  frame.setAttribute("sandbox", "allow-scripts")
  const paused = document.createElement("div")
  paused.className = "resume"
  paused.hidden = true
  const resume = document.createElement("button")
  resume.textContent = "Resume demo"
  paused.append(resume)
  container.append(frame, paused)

  let respond = interview(demo)
  let connected = false
  let checking
  // Give the real panel a turn to show the reply and the empty queue. It
  // polls for the revised plan. Accepting a prepared answer stays instant.
  function act(input) {
    const before = respond({ kind: "read" })
    if (!input || input.kind === "read") {
      if (checking && performance.now() < checking.until) return checking.view
      return before
    }
    if (input.kind === "stop") {
      pause(true)
      return before
    }
    if (input.kind === "discard") {
      const { session, skill, language, revision } = before
      const discarded = { session, skill, language, revision: revision + 1, title: "BBQ",
        answers: [], feedback: [], ready: 0, stopped: true, interviewDiscarded: true }
      respond = () => discarded
      checking = null
      updateHint()
      return discarded
    }
    const editing = before.answers.find(answer => answer.id === input.id)
    const revision = before.revision
    const label = input.kind === "choice" && editing?.choices?.[input.index]
    const state = respond(input)
    if (revision === 0) updateHint()
    checking = null
    if (state.revision === revision || !(editing || input.text || input.kind === "skip")) return state
    const reply = input.text || label || (input.kind === "skip" ? "Skipped" : editing.recommendation)
    const view = {
      ...state, current: null, summary: null, upcoming: [], ready: 0,
      pendingFeedback: true, feedback: [...state.feedback, reply]
    }
    checking = { view, until: performance.now() + 850 }
    return view
  }
  function send(message) {
    // The sandbox has an opaque origin. Only this specific frame receives replies.
    frame.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, "*")
  }
  function show() {
    container.setAttribute("aria-busy", "true")
    frame.inert = true
    if (!connected) return
    const { session, language } = respond({ kind: "read" })
    send({ method: "ui/notifications/tool-result", params: { structuredContent: { session, language } } })
  }
  show()
  function pause(value) {
    frame.inert = value
    paused.hidden = !value
    if (value) resume.focus({ preventScroll: true })
  }
  resume.onclick = () => {
    pause(false)
    frame.focus({ preventScroll: true })
  }
  window.addEventListener("message", ({ source, data }) => {
    if (source !== frame.contentWindow || data?.jsonrpc !== "2.0") return
    const { id, method, params } = data
    if (method === "ui/initialize") {
      send({ id, result: {
        protocolVersion: params.protocolVersion, hostInfo: { name: "BBQ demo", version: "1" },
        hostCapabilities: { serverTools: {} },
        hostContext: { theme, locale: "en", displayMode: "fullscreen" }
      } })
    } else if (method === "ui/notifications/initialized") {
      connected = true
      // The visitor may have switched themes during the handshake.
      send({ method: "ui/notifications/host-context-changed", params: { theme } })
      show()
    } else if (method === "demo/ready") {
      if (params.session !== respond({ kind: "read" }).session) return
      container.setAttribute("aria-busy", "false")
      frame.inert = !paused.hidden
    } else if (method === "tools/call") {
      const current = respond({ kind: "read" })
      // Discard any answer still in flight when the visitor restarted.
      const input = params.arguments.session === current.session ? params.arguments.action : null
      send({ id, result: { structuredContent: act(input) } })
    }
  })
  return {
    load() {
      frame.src = "./panel.html"
    },
    hint() {
      if (respond({ kind: "read" }).revision === 0) return demo.hint
    },
    restart() {
      pause(false)
      checking = null
      respond = interview(demo)
      updateHint()
      show()
    },
    setTheme(next) {
      theme = next
      if (connected) send({ method: "ui/notifications/host-context-changed", params: { theme } })
    }
  }
}
