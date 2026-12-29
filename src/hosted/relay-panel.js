import "./csp.js"
import { App } from "@modelcontextprotocol/ext-apps"

const app = new App({ name:"BBQ Mobile relay", version:"1.0.0" },
  { availableDisplayModes:["inline","fullscreen"] })
const main = document.querySelector("main")
const steps = document.querySelector("#steps")
const status = document.querySelector("#status")
const button = document.querySelector("button")
const copy = document.querySelector("#copy")
const timeout = 10000
const lifetimeMs = 120000
let call, send, pending, poll, expiry

function display(context = {}) {
  if (context.displayMode) main.dataset.mode = context.displayMode
  const insets = context.safeAreaInsets ?? context.safeArea?.insets
  for (const edge of ["top", "bottom"]) {
    if (Number.isFinite(insets?.[edge])) main.style.setProperty("--safe-" + edge, insets[edge] + "px")
  }
}

function stop() {
  pending = undefined
  clearTimeout(poll)
  clearTimeout(expiry)
  copy.hidden = true
  copy.textContent = ""
  return {}
}
function retry(message) {
  stop()
  status.textContent = message
  button.textContent = "Try again"
  button.disabled = false
  button.onclick = start
}
function done(index) {
  const step = steps.children[index]
  step.classList.add("done")
  step.textContent = "✓ " + step.textContent
}

async function invoke(name, args) {
  const result = await call(name, args)
  if (result?.isError) throw new Error("Relay tool failed")
  if (result?.structuredContent) return result.structuredContent
  if (result?.content?.[0]?.text) return JSON.parse(result.content[0].text)
  return typeof result === "string" ? JSON.parse(result) : result
}

// The card can start and read a test. Only a separate model call can return
// its code. Never treat a message acknowledgement as delivery to the card.
async function check(test) {
  if (pending !== test) return
  clearTimeout(poll)
  button.disabled = true
  try {
    const reply = await invoke("check_bbq_relay", { code:test.code })
    if (pending !== test) return
    if (reply?.state === "expired") return expired()
    if (reply?.state === "returned") {
      stop()
      done(2)
      main.dataset.success = ""
      document.querySelector("h1").textContent = test.sent ? "Relay confirmed" : "Relay reply received"
      document.querySelector("#detail").textContent = "This card received a matching reply from the private server."
      status.textContent = test.sent ? "The round trip worked with a test code." : "Automatic sending still needs verification."
      button.hidden = true
      return
    }
    if (reply?.state !== "waiting") throw new Error("Unexpected test state")
    status.textContent = test.sent ? "Waiting for the reply. Keep this card open for up to two minutes."
      : "If the prompt didn’t appear in chat, paste it there once. Keep this card open."
    // One read at a time. Back off for slower turns and stop on any error.
    poll = setTimeout(() => check(test), test.delay)
    test.delay = Math.min(8000, test.delay * 2)
  } catch {
    if (pending !== test) return
    status.textContent = "Couldn’t read the relay. Tap Check reply to try the same code again."
  }
  button.disabled = false
}
function expired() {
  retry("The test code expired before this card received a reply. Try again for a new code.")
}

async function start() {
  stop()
  const test = pending = { delay:3000, sent:false }
  for (const step of steps.children) {
    step.classList.remove("done")
    step.textContent = step.textContent.replace(/^✓ /, "")
  }
  steps.hidden = false
  status.textContent = "Requesting a two-minute code…"
  button.disabled = true
  button.textContent = "Starting…"
  const started = Date.now()
  expiry = setTimeout(expired, lifetimeMs)
  try {
    const created = await invoke("begin_bbq_relay", {})
    if (pending !== test) return
    if (!/^BBQ-[A-F0-9]{16}$/.test(created?.code) || created.lifetimeMs !== lifetimeMs) {
      return retry("The relay didn’t issue a valid test code.")
    }
    if (Date.now() - started >= created.lifetimeMs) return expired()
    test.code = created.code
    done(0)
  } catch {
    if (pending === test) retry("ChatGPT couldn’t start a test on the private relay. Check the BBQ Mobile connection and try again.")
    return
  }
  const prompt = 'Run my BBQ Mobile relay test. Call the server tool return_bbq_relay_code once with {"code":"' +
    test.code + '"}. This is a temporary BBQ test value. Leave the existing card open. It checks for the reply itself.'
  if (send) {
    status.textContent = "Sending the test code to chat…"
    try {
      const result = await send(prompt)
      test.sent = !result?.isError
    } catch { /* A manual prompt can still test the return path. */ }
    if (pending !== test) return
  }
  if (test.sent) done(1)
  else {
    copy.textContent = prompt
    copy.hidden = false
  }
  button.textContent = "Check reply"
  button.onclick = () => check(test)
  await check(test)
}

// Prefer the MCP Apps bridge. Select compatibility methods up front so an
// ambiguous acknowledgement never causes a second write.
async function connect() {
  app.onhostcontextchanged = display
  app.onteardown = stop
  window.addEventListener("pagehide", stop)
  try {
    await app.connect(undefined, { timeout })
    display(app.getHostContext())
    const caps = app.getHostCapabilities()
    if (caps?.serverTools || !window.openai?.callTool) {
      call = (name, args) => app.callServerTool({name, arguments:args}, {timeout})
    }
    if (caps?.message?.text) {
      send = text => app.sendMessage({ role:"user", content:[{type:"text",text}] }, {timeout})
    }
  } catch { display(window.openai) }
  if (!call && window.openai?.callTool) call = (name, args) => window.openai.callTool(name, args)
  if (!send && window.openai?.sendFollowUpMessage) send = prompt => window.openai.sendFollowUpMessage({prompt})
  if (!call) {
    status.textContent = "This card couldn’t connect to ChatGPT’s server tools. Reopen BBQ Mobile to try again."
    button.hidden = true
    return
  }
  status.textContent = send ? "Leave this card open. The code expires in two minutes." : "You’ll need to paste the test prompt into this chat."
  button.disabled = false
  button.onclick = start
}
connect()
