// A scripted interviewer. The real panel handles rendering, drafts and navigation.
// Each instance owns only the answers for its frame, in memory.
export function interview({ title, questions, more }) {
  const state = {
    session: crypto.randomUUID(), language: "en", skill: "bbq", title,
    answers: [], revision: 0, feedback: [], done: false
  }
  const { answers } = state
  const path = questions.slice()
  const remaining = () => more.filter(q => !path.includes(q))

  function review() {
    state.current = null
    const entries = answers.map(a => "## " + a.question + "\n" + (a.text || "Left open"))
    if (state.feedback.length) entries.push("## Requested changes\n" + state.feedback.join("\n"))
    state.summary = entries.join("\n\n")
  }

  function showNext() {
    const next = path[answers.length]
    state.summary = null
    state.upcoming = path.slice(answers.length + 1).map(q => q.question)
    state.ready = state.upcoming.length
    if (!next && !remaining().length) return review()
    state.current = {
      id: String(state.revision),
      ...(next || { purpose: "closing" }),
      ...(next?.choices && { discussion: [] })
    }
  }

  showNext()
  return function respond(input) {
    const { kind, id, index, text } = input
    if (kind === "read" || state.done) return state
    const { current } = state
    state.revision++
    if (kind === "confirm") state.done = true
    else if (kind === "feedback") {
      state.feedback.push(text)
      review()
    } else if (kind === "wrap_up") review()
    else if (kind === "continue") {
      state.current = {
        id: String(state.revision), purpose: "topic", discussion: [],
        question: "Which question would you like to explore?",
        choices: remaining().map(q => q.question)
      }
    } else if (kind === "back_to_closing") showNext()
    else if (current?.purpose === "topic") {
      // A custom topic is an open question in the review, never sent to an AI.
      if (kind === "choice") path.push(remaining()[index])
      else path.push({ question: text, choices: ["Leave this open"] })
      showNext()
    } else {
      const editing = answers.findIndex(a => a.id === id)
      const card = editing < 0 ? current : answers[editing]
      if (card?.id !== id) return state
      if (editing >= 0) answers.splice(editing)
      const answer = kind === "yes" ? card.recommendation : kind === "choice" ? card.choices[index] : text
      answers.push({ ...card, id: "answer-" + state.revision, kind, text: answer ?? "" })
      // A revision replays the remaining questions from the new branch.
      if (card.otherwise) path[answers.length] = kind === "yes" ? questions[answers.length] : card.otherwise
      showNext()
    }
    return state
  }
}

// Minimal MCP Apps host, using the same handshake as the panel integration tests.
export function mount(container, demo, theme) {
  const frame = document.createElement("iframe")
  frame.title = demo.persona + " interview"
  frame.loading = "lazy"
  frame.setAttribute("sandbox", "allow-scripts")
  frame.src = "./panel.html"
  const paused = document.createElement("div")
  paused.className = "resume"
  paused.hidden = true
  const resume = document.createElement("button")
  resume.textContent = "Resume demo"
  paused.append(resume)
  container.append(frame, paused)

  let respond = interview(demo)
  let connected = false
  function send(message) {
    // The sandbox has an opaque origin. Only this specific frame receives replies.
    frame.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, "*")
  }
  function show() {
    const { session, language } = respond({ kind: "read" })
    send({ method: "ui/notifications/tool-result", params: { structuredContent: { session, language } } })
  }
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
      show()
    } else if (method === "tools/call") {
      const input = params.arguments.action ?? { kind: "read" }
      if (input.kind === "stop") pause(true)
      const state = respond(input.kind === "stop" ? { kind: "read" } : input)
      send({ id, result: { structuredContent: state } })
    }
  })
  return {
    restart() {
      pause(false)
      respond = interview(demo)
      if (connected) show()
    },
    setTheme(next) {
      theme = next
      if (connected) send({ method: "ui/notifications/host-context-changed", params: { theme } })
    }
  }
}
