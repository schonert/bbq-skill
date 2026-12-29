import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps"
import {
  createElement, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, CircleCheck, CircleDashed, CircleUserRound,
  Check, Copy, CornerDownLeft, FileText, History, Layers2, MessageCirclePlus, Minus, Pencil, Plus, Search, Square, X
} from "lucide"
import "@openai/mcp-extensions/app/styles.css"
import "./panel.css"
import { renderStack, updatePreview } from "./stack.js"
import { localize } from "./copy.js"
import { command } from "./host.js"
import { inline, insideFence, markdown } from "./markdown.js"
import { changedLines, changedWords } from "./plan-diff.js"
import { guidanceReview } from "./guidance-review.js"
import { version } from "../plugin/plugin.json"

let locale = navigator.language, host, language
let t = localize(locale)
const screen = document.querySelector("#screen")
const paper = screen.parentElement
const announcement = document.querySelector("#announcement")
const topic = document.querySelector("#title")
const history = document.querySelector("#history")
const stopButton = document.querySelector("#stop")
const stopOptions = document.querySelector("#stop-options")
const saveLessons = stopOptions.querySelector("input")
const confirmStop = stopOptions.querySelector("button")
const stack = document.querySelector("main")
const handoff = element("p", "", "handoff")
handoff.hidden = true
handoff.setAttribute("role", "status")
stack.after(handoff)
let closePanel
const notice = document.querySelector("#notice")
const step = document.querySelector("#step")
let state, request, latestRequest, timer, editing, pending = false, inHistory = false, error = ""
let drafts = new Map(), draftStorage, fieldSize
let previewOffset = 0
let historyQuery = "", historyTop = 0, reviewTop = 0, editsOpen = false
let guidanceOpen = false

function icon(shape, size = 16) {
  return createElement(shape, { width: size, height: size, "aria-hidden": true })
}

function element(tag, label, cls) {
  const node = document.createElement(tag)
  if (label) node.textContent = label
  if (["p", "h1", "h2", "textarea"].includes(tag)) node.dir = "auto"
  if (cls) node.className = cls
  return node
}
function button(label, fn, cls = "quiet") {
  const b = element("button", label, cls)
  b.type = "button"
  b.onclick = fn
  return b
}
function heading(text, parent = screen) {
  const h = element("h1")
  h.append(inline(text))
  h.tabIndex = -1
  parent.append(h)
}
function loading(text) {
  const line = element("p", text.replace(/…$/, ""), "loading")
  const dots = element("span", "", "thinking")
  dots.setAttribute("aria-hidden", "true")
  dots.append(element("span"), element("span"), element("span"))
  line.append(element("span", "…", "sr"), dots)
  return line
}
function message() {
  const paused = state?.idle && !state.done && !state.stopped
  notice.hidden = !error && !paused
  notice.textContent = error || (paused ? t.paused(state.skill) : "")
  if (error === t.failed) notice.append(button(t.retry, () => request ? refresh() : location.reload(), "retry"))
}

function schedule() {
  clearTimeout(timer)
  if (document.hidden || state?.done || state?.stopped) return
  const delay = error ? 4000 : state?.current || state?.summary ? 3000 : 550
  timer = setTimeout(refresh, delay)
}

// A phone can discard a background tab. Keep unsent text in that tab only.
// Sandboxed panels may deny storage, so the in-memory map remains usable.
function loadDrafts(session) {
  try {
    draftStorage = window.sessionStorage
    const saved = draftStorage.getItem("bbq:" + session) ?? draftStorage.getItem("grill:" + session)
    return new Map(JSON.parse(saved))
  } catch { return new Map() }
}

function saveDrafts() {
  if (!draftStorage) return
  try {
    const name = "bbq:" + state.session
    if (drafts.size) draftStorage.setItem(name, JSON.stringify([...drafts]))
    else draftStorage.removeItem(name)
    draftStorage.removeItem("grill:" + state.session)
  } catch { /* Storage is unavailable or full. */ }
}

function usePanelSettings({ host: nextHost, language: nextLanguage } = {}) {
  if (nextLanguage === language && nextHost?.name === host?.name && nextHost?.sign === host?.sign) return
  host = nextHost
  language = nextLanguage
  t = localize(locale, host, language)
}

function accept(next) {
  if (state && next.revision < state.revision) return
  if (!state || next.session !== state.session) drafts = loadDrafts(next.session)
  usePanelSettings(next)
  const pathChanged = state?.revision !== next.revision
  if (pathChanged) {
    stopOptions.hidePopover()
    reviewTop = 0
    editsOpen = false
    guidanceOpen = false
  }
  const reading = !atEnd && state?.discussion && next.current?.discussion && !inHistory
  // Feedback targets one review revision, even if the new summary reads the same.
  const changed = !state || next.language !== state.language || next.current?.id !== state.current?.id || next.summary !== state.summary ||
    (pathChanged && (previewOffset || next.summary)) ||
    next.discussion?.length !== state.discussion?.length || next.stopped !== state.stopped ||
    next.done !== state.done || next.answers.length !== state.answers.length ||
    next.answers.some((answer, i) => answer.id !== state.answers[i]?.id)
  if (previewOffset && (next.current?.id !== state.current?.id ||
      next.upcoming?.[previewOffset - 1] !== state.upcoming[previewOffset - 1])) previewOffset = 0
  const stopChanged = next.canSaveLessons !== state?.canSaveLessons
  state = next
  if (pathChanged && drafts.size) {
    const valid = new Set(state.answers.map(answer => answer.id))
    if (state.current) valid.add(state.current.id)
    if (state.summary) valid.add(state.revision)
    for (const key of drafts.keys()) {
      if (state.done || state.stopped || !valid.has(key)) drafts.delete(key)
    }
    saveDrafts()
  }
  if (!state.answers.length) inHistory = false
  if (editing && (next.done || next.discussion || next.current?.discussion || !next.answers.some(answer => answer.id === editing))) editing = null
  if (next.stopped) {
    editing = null
    inHistory = false
    error = ""
  } else if (next.conflict) error = t.conflict
  if (changed && state.setup && state.done) {
    // Delivery belongs to the agent. Never imply that confirmation wrote files.
    inHistory = false
    previewOffset = 0
    fieldSize?.disconnect()
    contentSize.disconnect()
    stack.hidden = true
    screen.replaceChildren()
    handoff.hidden = false
    const continuing = state.continueAfterSetup && window.parent !== window
    handoff.replaceChildren(continuing ? loading(t.preparing) : t.returnToChat)
    if (!continuing) closePanel()
  } else if (changed) render(reading ? paper.scrollTop : undefined)
  // A queue refill must leave the current draft and focus intact.
  else {
    if (stopChanged) updateStop()
    if (!editing && !inHistory) {
      updateReady()
      if (pathChanged) updatePreview(state, t, selectQuestion)
    }
  }
  message()
}

function refresh() {
  return interact({ kind: "read" })
}

function submit(input) {
  if (pending) return
  const previous = editing && state.answers.find(answer => answer.id === input.id)
  const sameChoice = input.kind !== "choice" || previous?.choices?.[input.index] === previous?.text
  if (previous && input.kind !== "other" && input.kind === previous.kind && sameChoice) {
    drafts.delete(input.id)
    saveDrafts()
    editing = null
    return render()
  }
  return interact(input)
}

function setPending(value) {
  pending = stopButton.disabled = value
  if (value) screen.setAttribute("aria-busy", "true")
  else screen.removeAttribute("aria-busy")
}

// An answer supersedes an unfinished read. Changing interviews retires both.
async function interact(input) {
  if (pending || !request) return
  const read = input.kind === "read"
  clearTimeout(timer)
  if (!read) setPending(true)
  const call = request(input)
  latestRequest = call
  try {
    const next = await call
    if (latestRequest !== call) return
    if (!read) {
      editing = null
      inHistory = false
    }
    if (!read || error === t.failed) error = ""
    accept(next)
  } catch {
    if (latestRequest !== call) return
    error = t.failed
    message()
  } finally {
    if (latestRequest === call) {
      latestRequest = null
      if (!read) setPending(false)
      schedule()
    }
  }
}

// The selected rows make up the first paragraph of one Other answer. Retain
// unchecked additions in the local draft only.
function checklist(card, input, draft) {
  const field = element("fieldset", "", "checklist")
  field.append(element("legend", t.checklist))
  const options = card.checklist
  const bullets = options.map(option => "- " + option)
  const [first, ...notes] = input.value.split("\n\n")
  const lines = first.split("\n")
  const custom = draft === undefined && card.customCount ? lines.splice(-card.customCount) : []
  const restoring = first && lines.join("\n") === bullets.filter(line => lines.includes(line)).join("\n")
  if (restoring) input.value = notes.join("\n\n")
  const checks = options.map((option, i) => {
    const label = element("label")
    const check = element("input")
    check.type = "checkbox"
    check.checked = restoring && lines.includes(bullets[i])
    check.onchange = () => input.oninput()
    const text = element("span")
    text.append(inline(option))
    label.append(check, text)
    field.append(label)
    return check
  })

  const extras = new Map()
  const error = element("p", "", "checklist-error")
  error.id = "checklist-error"
  error.setAttribute("role", "status")
  let add
  function newRow(value = "", checked = true) {
    const row = element("div", "", "custom-option")
    const check = element("input")
    check.type = "checkbox"
    check.checked = checked
    check.onchange = () => input.oninput()
    const editor = element("span", value)
    editor.contentEditable = "plaintext-only"
    editor.dir = "auto"
    editor.setAttribute("role", "textbox")
    editor.setAttribute("aria-label", t.newOption)
    editor.setAttribute("aria-placeholder", card.checklistAdd.placeholder ?? t.newOption)
    editor.setAttribute("aria-errormessage", error.id)
    editor.setAttribute("enterkeyhint", "next")
    const deleteRow = () => {
      const next = row.nextElementSibling?.querySelector("input") ?? add
      extras.delete(editor)
      row.remove()
      input.oninput()
      next.focus()
    }
    const remove = button("", deleteRow)
    remove.title = t.deleteOption
    remove.append(icon(X))
    const changed = () => {
      // WebKit pastes line breaks as br elements. Keep each label on one
      // logical line even when it wraps, and clear stray brs for the hint.
      const text = editor.childElementCount ? editor.innerText : editor.textContent
      if (editor.childElementCount || /[\r\n\u2028\u2029]/.test(text)) {
        editor.textContent = text.trim() ? text.replace(/[\r\n\u2028\u2029]+/g, " ") : ""
        window.getSelection()?.collapse(editor, editor.childNodes.length)
      }
      input.oninput()
    }
    editor.oninput = event => { if (!event.isComposing) changed() }
    editor.addEventListener("compositionend", changed)
    editor.onkeydown = event => {
      if (event.isComposing) return
      if (event.key === "Enter") {
        event.preventDefault()
        if (!event.repeat && editor.textContent.trim() && editor.getAttribute("aria-invalid") !== "true") add.click()
      } else if (event.key === "Escape" || (event.key === "Backspace" && !editor.textContent.trim())) {
        event.preventDefault()
        if (editor.textContent.trim()) add.focus()
        else deleteRow()
      }
    }
    extras.set(editor, { check, remove })
    row.append(check, editor, remove)
    add.before(row)
    return editor
  }

  if (card.checklistAdd) {
    add = button(card.checklistAdd.label, () => {
      // Removing an empty row on blur would move Send between press and click.
      const last = field.querySelector(".custom-option:last-of-type [contenteditable]")
      const editor = last && !last.textContent.trim() ? last : newRow()
      extras.get(editor).check.checked = true
      input.oninput()
      editor.focus({ preventScroll: true })
      add.scrollIntoView({ block: "nearest" })
    }, "quiet add-option")
    add.prepend(icon(Plus, 18))
    field.append(add, error)
    for (const { value, checked } of draft?.extras ?? []) newRow(value, checked)
    if (restoring) for (const line of custom) newRow(line.slice(2))
    contentSize.observe(field)
  }
  screen.append(field)

  return () => {
    const checked = bullets.filter((_, i) => checks[i].checked)
    const prefix = checked.length ? checked.join("\n") + "\n\n" : ""
    const saved = { text: prefix + input.value, extras: [] }
    const seen = new Set(options.map(option => option.toLowerCase()))
    let message = "", customCount = 0, invalidRow
    for (const [editor, { check, remove }] of extras) {
      const value = editor.textContent.trim()
      check.setAttribute("aria-label", value || t.newOption)
      remove.setAttribute("aria-label", value ? t.deleteOption + " " + value : t.deleteOption)
      if (!value) {
        editor.removeAttribute("aria-invalid")
        continue
      }
      saved.extras.push({ value, checked: check.checked })
      const duplicate = seen.has(value.toLowerCase())
      seen.add(value.toLowerCase())
      const problem = value.length > 100 ? t.longOption : duplicate ? t.duplicateOption : ""
      editor.setAttribute("aria-invalid", String(Boolean(check.checked && problem)))
      if (!check.checked) continue
      if (problem) invalidRow ??= editor.parentElement
      message ||= problem
      checked.push("- " + value)
      customCount++
    }
    const selected = checked.length ? checked.join("\n") + "\n\n" : ""
    const remaining = 8000 - selected.length - input.value.length
    if (remaining < 0) message ||= t.longAnswer
    if (error.textContent !== message) error.textContent = message
    if (message) {
      const row = invalidRow ?? document.activeElement.closest(".custom-option") ?? add
      if (row && row.nextElementSibling !== error) row.after(error)
    }
    checks.forEach((check, i) => {
      check.disabled = !check.checked && remaining < bullets[i].length + (selected ? 1 : 2)
    })
    return { selected, customCount, invalid: Boolean(message), draft: saved.extras.length ? saved : saved.text }
  }
}

function answerForm(card, primary) {
  const key = card?.id ?? state.revision
  const form = element("form")
  const input = element("textarea")
  input.rows = 1
  input.setAttribute("enterkeyhint", "send")
  input.maxLength = 8000
  input.placeholder = card ? t.other : t.changes
  if (card?.discussion) input.placeholder = card.choices || card.kind === "agreed" ? t.discuss : t.reply
  if (card?.purpose === "topic") input.placeholder = t.topicReply
  const label = card && !card.discussion ? t.otherLabel : input.placeholder
  input.setAttribute("aria-label", label)
  if (card) input.id = "other"
  input.setAttribute("aria-keyshortcuts", "ArrowUp")
  const draft = drafts.get(key)
  input.value = draft?.text ?? draft ?? (card?.kind === "other" ? card.text : "")
  const updateChecklist = card?.checklist && checklist(card, input, draft)
  let list
  const answer = () => (list?.selected ?? "") + input.value
  const send = element("button", "", "send")
  send.append(icon(ArrowUp, 17))
  // Sandboxed MCP panels can block native form submissions before the submit event.
  send.type = "button"
  form.append(input, send)
  const actions = element("div", "", card ? "actions" : "actions review")
  actions.append(form)
  if (card?.yesNo) {
    const pair = element("div", "", "yes-no")
    const no = button(t.no, () => submit({ kind: "no", id: key, language: document.documentElement.lang }), "secondary")
    if (editing && (card.kind === "yes" || card.kind === "no")) {
      (card.kind === "yes" ? primary : no).setAttribute("aria-current", "true")
    }
    pair.append(no, primary)
    actions.append(pair)
  } else if (primary) actions.append(primary)
  if (card) {
    const response = element("div", "", "response")
    screen.append(response)
    navigation(card, response)
    response.append(actions)
  } else screen.append(actions)
  const fitText = () => {
    input.style.height = "auto"
    input.style.height = input.scrollHeight + "px"
  }
  const updateForm = () => {
    if (updateChecklist) {
      list = updateChecklist()
      const { selected } = list
      input.placeholder = selected ? t.details : t.other
      input.setAttribute("aria-label", selected ? t.details : label)
      input.maxLength = Math.max(0, 8000 - selected.length)
      primary.hidden = Boolean(selected)
    }
    const example = /^ {0,3}(`{3,}|~{3,})/m.test(input.value)
    input.classList.toggle("writing-code", example)
    input.spellcheck = !example
    input.setAttribute("enterkeyhint", example ? "enter" : "send")
    fitText()
    const ready = !list?.invalid && Boolean(answer().trim())
    if (!card) primary.disabled = ready
    send.disabled = Boolean(list?.invalid) || (!card && !ready)
    send.tabIndex = ready ? 0 : -1
    send.classList.toggle("ready", ready)
    send.title = !card ? t.sendChange : !ready ? label : card.discussion ? t.sendReply : t.submit
    send.setAttribute("aria-label", send.title)
  }
  input.oninput = () => {
    updateForm()
    drafts.set(key, list?.draft ?? answer())
    saveDrafts()
    if (card?.discussion) scrollChatToBottom()
  }
  updateForm()
  // The field can widen when the keyboard opens or the phone rotates.
  let width = input.clientWidth
  fieldSize = new ResizeObserver(() => {
    if (input.clientWidth === width) return
    width = input.clientWidth
    // Resizing the input also resizes the observed review area.
    requestAnimationFrame(fitText)
  })
  fieldSize.observe(input)
  input.onkeydown = event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return
    if (!event.metaKey && !event.ctrlKey && insideFence(input)) return
    event.preventDefault()
    if (!event.repeat) send.click()
  }
  form.onsubmit = event => event.preventDefault()
  send.onclick = () => {
    const text = answer().trim()
    if (!text) return input.focus()
    if (!card) return submit({ kind: "feedback", revision: key, text })
    const reply = { kind: "other", id: key, text }
    if (list?.customCount) reply.customCount = list.customCount
    submit(reply)
  }
}

function updateReady() {
  const count = document.querySelector("#ready")
  if (!count) return
  count.hidden = !state.ready
  count.querySelector("span").textContent = state.ready + " " + t.ready
}

function navigation(card, response) {
  if (editing) {
    response.append(element("p", card.kind === "other" ? t.resend : t.caution, "note"))
    return
  }
  const nav = element("div", "", "navigation")
  if (card.purpose === "topic") {
    const back = button(t.back, () => submit({ kind: "back_to_closing", id: card.id }))
    back.setAttribute("aria-keyshortcuts", (document.dir === "rtl" ? "ArrowRight" : "ArrowLeft") + " Escape")
    back.prepend(icon(ArrowLeft))
    nav.append(back)
    response.append(nav)
    return
  }
  const count = element("div")
  count.id = "ready"
  count.append(icon(Layers2), element("span"))
  nav.append(count)
  const directions = element("div", "", "directions")
  if (state.answers.length && !card.discussion) {
    const back = button(t.previous, () => selectQuestion(state.answers.length - 1))
    back.setAttribute("aria-keyshortcuts", document.dir === "rtl" ? "ArrowRight" : "ArrowLeft")
    back.prepend(icon(ArrowLeft))
    directions.append(back)
  }
  const skip = button(t.skip, () => submit({ kind: "skip", id: card.id }))
  skip.setAttribute("aria-keyshortcuts", document.dir === "rtl" ? "ArrowLeft" : "ArrowRight")
  skip.append(icon(ArrowRight))
  directions.append(skip)
  nav.append(directions)
  response.append(nav)
  updateReady()
}

function chatMessage(turn) {
  const prompt = element("div", "", "prompt")
  prompt.setAttribute("role", "group")
  prompt.setAttribute("aria-label", t.agent)
  // Older chats put the explanation in context and the follow-up in question.
  for (const text of [turn.context, turn.question]) {
    if (!text) continue
    prompt.append(markdown(text, t))
  }
  return prompt
}

function agreementNote(answer) {
  const note = element("div", "", "agreement")
  note.setAttribute("role", "group")
  note.setAttribute("aria-label", t.agreed)
  note.append(icon(CircleCheck, 17), markdown(answer.text, t))
  return note
}

function transcript(turns) {
  const thread = element("div", "", "conversation")
  for (const turn of turns) {
    const prompt = chatMessage(turn)
    if (turn.choices) {
      const choices = element("ul", "", "past-choices muted")
      choices.setAttribute("role", "list")
      for (const choice of turn.choices) choices.append(element("li", choice))
      prompt.append(choices)
    }
    const reply = element("div", "", "reply")
    reply.setAttribute("role", "group")
    reply.setAttribute("aria-label", t.you)
    reply.append(markdown(turn.reply, t))
    thread.append(prompt, reply)
  }
  return thread
}

function discussion(turns, card) {
  if (turns.length) screen.append(transcript(turns))
  if (!card) return screen.append(loading(t.replying))
  if (card.choices) {
    const topics = card.purpose === "topic"
    const prompt = element("div", "", "decision")
    prompt.setAttribute("role", "group")
    prompt.setAttribute("aria-label", t.choices)
    prompt.append(chatMessage(card))
    const choices = element("div", "", topics ? "choices topics" : "choices")
    card.choices.forEach((label, index) => {
      const option = button(label, () => submit({ kind: "choice", id: card.id, index }), index === 0 && !topics ? "primary" : "secondary")
      if (index < 3) {
        const key = String(index + 1)
        const hint = element("kbd", key)
        hint.setAttribute("aria-hidden", "true")
        option.setAttribute("aria-keyshortcuts", key)
        option.append(hint)
      }
      if (editing && card.text === label) option.setAttribute("aria-current", "true")
      choices.append(option)
    })
    prompt.append(choices)
    screen.append(prompt)
  } else {
    screen.append(card.kind === "agreed" ? agreementNote(card) : chatMessage(card))
  }
  answerForm(card)
}

function closingQuestion({ id }) {
  const plan = state.skill === "bbq-a-plan-document"
  heading(t.closingQuestion)
  screen.append(element("p", plan ? t.planClosingHint : t.closingHint, "context"))
  const response = element("div", "", "response")
  const actions = element("div", "", "actions closing")
  const more = button(t.keepGoing, () => submit({ kind: "continue", id, language: document.documentElement.lang }), "secondary")
  more.prepend(icon(MessageCirclePlus, 17))
  more.title = t.keepGoingHint
  const wrapUp = button(t.wrapUp, () => submit({ kind: "wrap_up", id }), "primary")
  wrapUp.append(icon(ArrowRight, 17))
  wrapUp.title = plan ? t.reviewPlan : t.review
  actions.append(more, wrapUp)
  response.append(actions)
  screen.append(response)
}

function question(card) {
  if (editing) {
    step.hidden = false
    step.textContent = t.editing + " " + (state.answers.indexOf(card) + 1)
  }
  if (card.discussion) return discussion(card.discussion, card)
  const [title, ...details] = card.question.split("\n")
  heading(title)
  if (details.length) screen.append(markdown(details.join("\n").trim(), t, "context"))
  if (card.context) screen.append(markdown(card.context, t, "context"))
  const suggestion = element("div", "", "suggestion")
  suggestion.setAttribute("role", "group")
  suggestion.setAttribute("aria-label", t.recommendation)
  // Describe the button with the full text, since the group itself has a short accessible name.
  const copy = element("div")
  copy.id = "recommendation"
  copy.append(markdown(card.recommendation, t))
  if (card.why) copy.append(markdown(card.why, t, "muted"))
  suggestion.append(copy)
  screen.append(suggestion)
  const acceptButton = button(card.yesNo ? t.yes : t.accept(copy.firstChild.textContent), () => submit({ kind: "yes", id: card.id }), "primary")
  acceptButton.setAttribute("aria-describedby", "recommendation")
  if (!editing) {
    acceptButton.setAttribute("aria-keyshortcuts", "Enter")
    acceptButton.title = t.enter
    acceptButton.append(icon(CornerDownLeft, 15))
  }
  answerForm(card, acceptButton)
}

function decisions(items, offset = 0) {
  const list = element("ol", "", "decisions")
  list.start = offset + 1
  for (const [index, item] of items.entries()) {
    const row = element("li", "", "item " + item.kind)
    const shape = { yes: CircleCheck, no: CircleCheck, choice: CircleCheck, agreed: CircleCheck, skip: CircleDashed, other: CircleUserRound }[item.kind]
    const kind = { yes: t.accepted, no: t.no, choice: t.selected, agreed: t.agreed, skip: t.skipped, other: t.custom }[item.kind]
    const body = element("div")
    const decided = item.kind === "choice" || item.kind === "agreed"
    const title = decided ? item.text : item.discussion?.[0]?.question ?? item.question
    const name = element("h2")
    name.append(inline(title))
    body.append(element("span", (index + offset + 1) + " " + kind, "sr"), name)
    if (!decided) body.append(markdown(item.text || t.skipped, t, "muted"))
    row.append(icon(shape, 17), body)
    if (!state.done && !state.current?.discussion && !state.discussion) {
      const change = button("", () => {
        historyTop = list.scrollTop
        editing = item.id
        render()
      })
      change.append(icon(Pencil, 15))
      change.title = t.edit
      change.setAttribute("aria-label", t.edit + " " + name.textContent)
      row.append(change)
    }
    list.append(row)
  }
  screen.append(list)
  return list
}

// Show a soft edge only where more text is available. The card can resize
// while the review is open, including when the feedback field grows.
function showEdges(area) {
  const remaining = area.scrollHeight - area.clientHeight - area.scrollTop
  area.style.setProperty("--fade-top", area.scrollTop > 1 ? "min(20px, 25%)" : "0px")
  area.style.setProperty("--fade-bottom", remaining > 1 ? "min(24px, 25%)" : "0px")
  if (area.scrollHeight > area.clientHeight) area.tabIndex = 0
  else area.removeAttribute("tabindex")
}
topic.onscroll = () => showEdges(topic)
const contentSize = new ResizeObserver(entries => {
  let resized = false
  for (const { target } of entries) {
    if (target === paper || target === screen || target.classList.contains("checklist")) resized = true
    else if (target.classList.contains("response")) {
      paper.style.setProperty("--response-height", target.offsetHeight + "px")
      resized = true
    } else showEdges(target)
  }
  if (resized) {
    // Typing can wrap a label or open the keyboard after the new row has focus.
    const row = document.activeElement?.closest(".custom-option")
    if (row) {
      const next = row.nextElementSibling
      if (row.matches(":last-of-type")) row.parentElement.querySelector(".add-option").scrollIntoView({ block: "nearest" })
      else if (next?.matches(".checklist-error")) next.scrollIntoView({ block: "nearest" })
      row.scrollIntoView({ block: "nearest" })
    }
    trackReading(true)
  }
})

function answerHistory() {
  heading(t.decisions)
  const list = decisions(state.answers)
  if (!state.summary || state.answers.length <= 6) return

  const field = element("label", "", "answer-search")
  const input = element("input")
  input.type = "search"
  input.placeholder = t.findAnswer
  input.setAttribute("aria-label", t.findAnswer)
  input.value = historyQuery
  field.append(icon(Search), input)
  list.before(field)
  const empty = element("p", t.noMatches, "muted")
  empty.setAttribute("role", "status")
  list.after(empty)
  const rows = Array.from(list.children)
  const filter = () => {
    historyQuery = input.value
    const term = historyQuery.trim().toLocaleLowerCase()
    const matches = rows.filter(row => row.textContent.toLocaleLowerCase().includes(term))
    list.replaceChildren(...matches)
    list.scrollTop = 0
    empty.hidden = matches.length > 0
    showEdges(list)
  }
  input.oninput = filter
  if (historyQuery) filter()
  else empty.hidden = true
}

function diffLine(kind, text, parts) {
  const added = kind === "added"
  const line = element(added ? "ins" : "del")
  const gutter = element("span", "", "gutter")
  gutter.append(icon(added ? Plus : Minus))
  const content = element("span", parts ? "" : text, "diff-text")
  for (const part of parts ?? []) {
    if (typeof part === "string") content.append(part)
    else if (part[kind]) content.append(element("mark", part[kind]))
  }
  line.append(gutter, element("span", t[kind] + " ", "sr"), content)
  return line
}

function planChanges(recap, edits) {
  const details = element("details", "", "plan-edits")
  const summary = element("summary")
  const counts = element("span", "", "diff-counts")
  summary.append(element("span", t.planChanges), counts, icon(ChevronDown))
  details.append(summary)
  details.open = editsOpen
  details.ontoggle = () => {
    if (!details.isConnected) return
    editsOpen = details.open
    showEdges(recap)
  }
  const totals = { added: 0, removed: 0 }
  for (const group of edits.flatMap(changedLines)) {
    const pair = element("div")
    const parts = group.removed.length === group.added.length
      ? group.removed.map((text, index) => changedWords(text, group.added[index])) : []
    for (const kind of ["removed", "added"]) {
      totals[kind] += group[kind].length
      group[kind].forEach((text, index) => pair.append(diffLine(kind, text, parts[index])))
    }
    details.append(pair)
  }
  for (const kind of ["added", "removed"]) {
    if (!totals[kind]) continue
    const count = element("span", "", kind)
    const sign = element("span", kind === "added" ? "+" : "−")
    sign.setAttribute("aria-hidden", "true")
    count.append(element("span", t[kind] + " ", "sr"), sign, String(totals[kind]))
    counts.append(count)
  }
  return details
}

// Keep the second press over Stop. On phones the header can be too close
// to the top edge, so put the checkbox below the button instead.
function positionStopOptions() {
  if (!stopOptions.matches(":popover-open")) return
  const rect = stopButton.getBoundingClientRect()
  const end = document.dir === "rtl" ? rect.left : document.documentElement.clientWidth - rect.right
  const { style } = stopOptions
  style.setProperty("--end", end + "px")
  confirmStop.style.minInlineSize = rect.width + "px"
  confirmStop.style.minBlockSize = rect.height + "px"
  const height = stopOptions.scrollHeight + 2 * stopOptions.clientTop
  const above = rect.bottom >= height || rect.top > innerHeight - rect.bottom
  style.setProperty("--offset", (above ? innerHeight - rect.bottom : rect.top) + "px")
  stopOptions.toggleAttribute("data-below", !above)
  if (above !== (stopOptions.lastElementChild === confirmStop)) {
    const label = saveLessons.parentElement
    const focused = document.activeElement === saveLessons
    if (above) stopOptions.prepend(label)
    else stopOptions.append(label)
    if (focused) saveLessons.focus({preventScroll:true})
  }
}

function openStopOptions() {
  const { revision } = state
  saveLessons.checked = false
  confirmStop.textContent = t.stop
  confirmStop.onclick = () => {
    const action = saveLessons.checked ? { kind: "save_and_stop", revision } : { kind: "stop" }
    stopOptions.hidePopover()
    submit(action)
  }
  stopOptions.showPopover({source:stopButton})
  // A double click can arrive before the first ResizeObserver callback.
  positionStopOptions()
}
stopOptions.onbeforetoggle = event => {
  stopButton.setAttribute("aria-expanded", String(event.newState === "open"))
}
stopOptions.addEventListener("focusout", event => {
  if (event.relatedTarget && !stopOptions.contains(event.relatedTarget)) stopOptions.hidePopover()
})
saveLessons.onchange = () => {
  confirmStop.textContent = saveLessons.checked ? t.saveAndStop : t.stop
}
const stopSize = new ResizeObserver(positionStopOptions)
stopSize.observe(stopOptions)
stopSize.observe(stopButton)
window.addEventListener("resize", positionStopOptions)
window.addEventListener("scroll", positionStopOptions, {passive:true})

function updateStop() {
  stopOptions.hidePopover()
  stopButton.hidden = state.done || state.stopped
  stopButton.replaceChildren(icon(Square, 11), t.stop)
  stopButton.title = state.canSaveLessons ? t.stopOptions : t.stopHint
  stopButton.onclick = state.canSaveLessons ? openStopOptions : () => submit({ kind: "stop" })
  if (!state.canSaveLessons) {
    stopButton.removeAttribute("aria-controls")
    stopButton.removeAttribute("aria-haspopup")
    stopButton.removeAttribute("aria-expanded")
    return
  }
  stopButton.setAttribute("aria-controls", stopOptions.id)
  stopButton.setAttribute("aria-haspopup", "dialog")
  stopButton.setAttribute("aria-expanded", "false")
  stopOptions.setAttribute("aria-label", t.stopOptions)
  stopOptions.querySelector("label span").textContent = t.saveLessons
}

function stopped() {
  heading(t.stopped)
  screen.append(element("p", t.saved, "summary"))
  const block = element("div", "", "resume-command")
  const pre = element("pre", "", "code-block")
  const code = element("code", command(state.skill, host) + " resume " + state.session)
  pre.append(code)
  const copy = button("", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent)
    } catch {
      // Some embedded hosts only allow copying selected text.
      if (!code.isConnected) return
      const selection = window.getSelection()
      selection.selectAllChildren(code)
      let copied = false
      try { copied = document.execCommand("copy") } catch { /* Leave the command selected. */ }
      if (!copied) {
        hint.hidden = false
        return
      }
      selection.removeAllRanges()
    }
    if (!code.isConnected) return
    hint.hidden = true
    copy.replaceChildren(icon(Check))
    announcement.textContent = t.copied
    clearTimeout(reset)
    reset = setTimeout(() => copy.replaceChildren(icon(Copy)), 1800)
  })
  let reset
  copy.append(icon(Copy))
  copy.title = t.copyResume
  copy.setAttribute("aria-label", t.copyResume)
  const hint = element("p", t.copyManually, "note")
  hint.hidden = true
  hint.setAttribute("role", "status")
  block.append(pre, copy)
  screen.append(block, hint)
}

function setupSummary(recap) {
  const review = state.setupReview
  recap.append(element("p", t.setupMap))
  if (review.advisory) recap.append(element("p", t.advisory(review.advisory), "advisory"))
  for (const key of ["findings", "managed", "references", "excluded"]) {
    if (!review[key].length) continue
    const list = element("ul", "", key)
    for (const item of review[key]) {
      const row = element("li", typeof item === "string" ? item : t.source(item))
      if (key === "managed") row.dataset.source = item.role
      list.append(row)
    }
    recap.append(element("h2", t[key]), list)
  }
  if (review.instruction) {
    recap.append(element("h2", t.agentInstruction(review.instruction.path)),
      element("p", review.instruction.sentence))
  }
}

function review() {
  const update = state.planPath && state.planEdits
  const [title, confirm] = state.setupReview?.current ? [t.reviewGuidance, t.closeReview]
    : state.setup ? [t.reviewSetup, t.confirmSetup]
    : update ? [state.done ? t.updateConfirmed : t.reviewUpdate, t.confirmUpdate]
    : state.planPath ? [state.done ? t.planConfirmed : t.reviewPlan, t.confirmPlan]
    : [state.done ? t.completed : t.review, t.confirm]
  const recap = element("div", "", "recap")
  recap.id = "review-content"
  recap.setAttribute("role", "region")
  recap.setAttribute("aria-label", title)
  heading(title, recap)
  if (update) {
    const target = element("div", "", "plan-target")
    target.append(icon(FileText), element("span", t.existingFile + " ", "sr"), element("code", state.planPath))
    recap.append(target, planChanges(recap, state.planEdits))
  } else if (state.planPath) recap.append(element("code", state.planPath, "plan-path"))
  if (state.setup) setupSummary(recap)
  else recap.append(markdown(state.summary, t))
  screen.append(recap)
  if (!state.done) {
    if (state.guidanceChanges?.length) {
      screen.append(guidanceReview(recap, state, t, guidanceOpen, open => {
        guidanceOpen = open
        showEdges(recap)
      }))
    }
    answerForm(null, button(confirm, () => submit({ kind: "confirm", revision: state.revision }), "primary"))
  }
}

function selectQuestion(index) {
  if (pending) return
  editing = state.answers[index]?.id
  previewOffset = Math.max(0, index - state.answers.length)
  render()
}

function questionIndex() {
  return editing ? state.answers.findIndex(answer => answer.id === editing) : state.answers.length + previewOffset
}

function render(readingPosition) {
  const index = questionIndex()
  const active = state.answers[index] ?? state.current
  const showNeighbors = !inHistory && !state.stopped && state.current && !state.current.purpose && !active?.discussion
  renderStack(showNeighbors ? index : null, state, t, selectQuestion, options => renderPanel(readingPosition, options))
}

function renderPanel(readingPosition, { fade = true } = {}) {
  if (document.activeElement === history) history.blur()
  fieldSize?.disconnect()
  contentSize.disconnect()
  if (!inHistory) {
    historyQuery = ""
    historyTop = 0
  }
  screen.classList.toggle("changed", fade && Boolean(announcement.textContent))
  screen.classList.toggle("reviewing", Boolean(state.summary && !editing && !state.stopped))
  screen.replaceChildren()
  document.title = topic.textContent = state.title
  contentSize.observe(topic)
  const returnToQuestions = Boolean(inHistory || editing)
  const discussing = state.current?.discussion || state.discussion || state.nextTopic
  step.hidden = state.stopped || state.current?.purpose === "closing" || (!state.current && !discussing) || returnToQuestions
  step.textContent = step.hidden ? "" : discussing ? t.discussion : previewOffset ? t.preview : t.question + " " + (state.answers.length + 1)
  updateStop()
  const historyLabel = state.summary ? t.history + " (" + state.answers.length + ")" : t.history
  const label = editing ? t.cancel : inHistory ? t.back : historyLabel
  history.replaceChildren(icon(returnToQuestions ? ArrowLeft : History, 17))
  if (returnToQuestions || state.summary) history.append(element("span", label))
  history.title = label
  history.setAttribute("aria-label", label)
  history.hidden = state.stopped || !state.answers.length
  history.onclick = () => {
    if (pending) return
    if (state.summary && !returnToQuestions) reviewTop = screen.querySelector(".recap").scrollTop
    previewOffset = 0
    if (editing) editing = null
    else inHistory = !inHistory
    render()
  }
  if (state.stopped) stopped()
  else if (previewOffset) {
    heading(state.upcoming[previewOffset - 1])
    screen.append(element("p", t.conditional, "context"))
    const back = button(t.returnToQuestion + " " + (state.answers.length + 1), () => selectQuestion(state.answers.length), "preview-back")
    back.prepend(icon(ArrowLeft))
    screen.append(back)
  } else if (editing) question(state.answers.find(item => item.id === editing))
  else if (inHistory) answerHistory()
  else if (state.summary) review()
  else if (state.current?.purpose === "closing") closingQuestion(state.current)
  else if (state.current) {
    const last = state.answers.at(-1)
    if (last?.kind === "agreed" && !discussing) screen.append(agreementNote(last))
    question(state.current)
  } else if (state.nextTopic) discussion([{question: t.topicPrompt, reply: state.nextTopic}])
  else if (state.discussion) discussion(state.discussion)
  else {
    const last = state.answers.at(-1)
    if (last?.kind === "agreed" && !state.pendingFeedback) {
      screen.append(transcript(last.discussion), agreementNote(last), loading(t.preparing))
    } else {
      screen.append(loading(last?.kind === "yes" && !state.pendingFeedback ? t.preparing : t.checking))
      if (last && !state.pendingFeedback) decisions([last], state.answers.length - 1)
    }
    if (state.pendingFeedback) screen.append(markdown(state.feedback.at(-1), t, "note"))
  }
  if (screen.classList.contains("reviewing")) {
    const area = screen.querySelector(".recap, .decisions")
    area.scrollTop = inHistory ? historyTop : reviewTop
    area.onscroll = () => showEdges(area)
    contentSize.observe(area)
  }
  const prompt = screen.querySelector(":scope > .prompt, :scope > .decision > .prompt")
  const response = screen.querySelector(".response")
  // Start the topic list at the prompt even when the choices span several screens.
  chatOpen = Boolean(prompt || screen.querySelector(":scope > .conversation")) && !screen.querySelector(".topics")
  if (response) contentSize.observe(response)
  if (chatOpen || response) contentSize.observe(paper)
  if (chatOpen) contentSize.observe(screen)
  const title = screen.querySelector("h1, .loading")
  const receipt = screen.querySelector(":scope > .agreement")
  const update = prompt ? t.agent + " " + prompt.innerText : title?.textContent ?? ""
  announcement.textContent = receipt ? [t.agreed, receipt.textContent, update].join("\n") : update
  if (readingPosition !== undefined) paper.scrollTop = readingPosition
  else if (chatOpen) scrollChatToBottom()
  else paper.scrollTop = 0
}

// Follow the end of the chat as messages wrap or the keyboard changes the
// available space. Sending or typing a reply resumes following the conversation.
let chatOpen = false, atEnd = true, lastBottom = 0
function scrollChatToBottom() {
  atEnd = true
  lastBottom = paper.scrollHeight - paper.clientHeight
  paper.scrollTop = paper.scrollHeight
}
function trackReading(resized = false) {
  const bottom = paper.scrollHeight - paper.clientHeight
  // WebKit can restore the old scroll position between the input event and
  // ResizeObserver. Recheck after layout unless the reader moved away.
  if (chatOpen && atEnd && (resized || bottom !== lastBottom) && !paper.querySelector(".choices:focus-within")) {
    scrollChatToBottom()
  }
  const remaining = bottom - paper.scrollTop
  atEnd = remaining <= 16
  lastBottom = bottom
  paper.toggleAttribute("data-more", remaining > 1)
}
paper.addEventListener("scroll", () => trackReading(), { passive: true })

// The keyboard can shrink the visual viewport, then pan it to the caret.
// Leave zooming to the browser and embedded frame sizing to the host.
if (window.parent === window && window.visualViewport) {
  const viewport = window.visualViewport
  const style = document.documentElement.style
  const fitKeyboard = () => {
    const fit = viewport.scale === 1 && (viewport.height < innerHeight || viewport.offsetTop > 0)
    style.setProperty("--visible-height", fit ? viewport.height + "px" : "")
    style.setProperty("--visible-top", fit ? viewport.offsetTop + "px" : "")
  }
  viewport.addEventListener("resize", fitKeyboard)
  viewport.addEventListener("scroll", fitKeyboard)
  fitKeyboard()
}

function navigateByArrow(event) {
  if (event.shiftKey || event.target.matches("textarea, input") || event.target.isContentEditable) return
  const back = event.key === (document.dir === "rtl" ? "ArrowRight" : "ArrowLeft")
  // Browsing never submits an answer, even when moving back to the live question.
  if (state?.current && !inHistory && (editing || previewOffset)) {
    const next = questionIndex() + (back ? -1 : 1)
    if (next < 0 || next > state.answers.length + state.upcoming.length) return
    event.preventDefault()
    if (!event.repeat) selectQuestion(next)
    return
  }
  const action = back && (inHistory || editing)
    ? history
    : screen.querySelector(`.navigation [aria-keyshortcuts~="${event.key}"]`)
  if (!action) return
  event.preventDefault()
  if (!event.repeat) action.click()
}

document.addEventListener("keydown", event => {
  if (pending || event.isComposing || event.target.isContentEditable || event.altKey || event.metaKey || event.ctrlKey) return
  if (stopOptions.matches(":popover-open")) {
    if (event.key === "Escape") {
      event.preventDefault()
      stopOptions.hidePopover()
      stopButton.focus()
    } else if (event.repeat && event.key === "Enter") {
      event.preventDefault()
    }
    return
  }
  if (event.target.closest(".markdown-scroll") && event.key.startsWith("Arrow")) return
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") return navigateByArrow(event)
  if (previewOffset) {
    if (event.key === "Escape") selectQuestion(state.answers.length)
    return
  }
  if (event.key === "Escape" && (editing || inHistory)) {
    if (event.target.type === "search" && event.target.value) return
    if (editing) editing = null
    else inHistory = false
    return render()
  }
  if (event.key === "Escape" && state?.current?.purpose === "topic") {
    if (!event.repeat) screen.querySelector('.navigation [aria-keyshortcuts~="Escape"]')?.click()
    return
  }
  if (event.key === "ArrowUp" && !event.shiftKey) {
    const input = screen.querySelector('textarea[aria-keyshortcuts="ArrowUp"]')
    if (!input || event.target === input) return
    event.preventDefault()
    return input.focus()
  }
  if (!event.shiftKey && /^[1-3]$/.test(event.key) && event.target !== document.getElementById("other")) {
    const option = screen.querySelector(`.choices [aria-keyshortcuts="${event.key}"]`)
    if (!option) return
    event.preventDefault()
    if (!event.repeat) option.click()
    return
  }
  if (event.key !== "Enter" || event.shiftKey || event.target !== document.body) return
  if (!state?.current || state.current.discussion || state.current.purpose || state.stopped || editing || inHistory) return
  event.preventDefault()
  if (!event.repeat) (screen.querySelector(".primary:not([hidden])") ?? screen.querySelector(".send.ready"))?.click()
})
function reconnect() {
  clearTimeout(timer)
  if (!document.hidden && !state?.done && !state?.stopped) refresh()
}
document.addEventListener("visibilitychange", reconnect)
window.addEventListener("online", reconnect)
window.addEventListener("pageshow", event => { if (event.persisted) reconnect() })

function switchTheme(next) {
  const root = document.documentElement
  root.classList.add("changing-theme")
  if (next) applyDocumentTheme(next)
  void document.body.offsetHeight
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("changing-theme")))
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => switchTheme())

function theme(ctx) {
  if (ctx?.theme && ctx.theme !== document.documentElement.dataset.theme) switchTheme(ctx.theme)
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables)
  // Inline hosts size the frame to its content, so a viewport height would collapse it.
  if (ctx?.displayMode) document.documentElement.toggleAttribute("data-inline", ctx.displayMode === "inline" && !ctx.containerDimensions?.height)
  const style = document.documentElement.style
  for (const [side, value] of Object.entries(ctx?.safeAreaInsets || {})) style.setProperty("--safe-" + side, value + "px")
  if (ctx?.["openai/occludingRects"]) {
    const bottoms = ctx["openai/occludingRects"]
      // The host and iframe can round the bottom edge to different pixels.
      .filter(r => r.y > 0 && (r.y > innerHeight / 2 || r.y + r.height >= innerHeight - 1))
      .map(r => innerHeight - r.y)
    style.setProperty("--avoid", Math.max(0, ...bottoms) + "px")
  }
}

// A thread tab can be reused for another interview or an empty result.
// Remove the previous controls before binding the new session's actions.
function resetInterview(content) {
  stopOptions.hidePopover()
  handoff.hidden = true
  handoff.replaceChildren()
  stack.hidden = false
  clearTimeout(timer)
  latestRequest = request = null
  setPending(false)
  editing = null
  inHistory = false
  previewOffset = 0
  error = ""
  fieldSize?.disconnect()
  contentSize.disconnect()
  document.title = topic.textContent = "BBQ"
  step.hidden = history.hidden = stopButton.hidden = true
  announcement.textContent = ""
  const draw = () => {
    screen.classList.remove("changed", "reviewing")
    screen.replaceChildren(content)
  }
  if (state) renderStack(null, state, t, selectQuestion, draw)
  else draw()
  state = null
  message()
}

async function open() {
  screen.append(loading(t.loading))
  if (window.parent === window && location.hash) {
    const key = location.hash.slice(1)
    closePanel = () => {
      if (window.opener || window.history.length === 1) window.close()
    }
    // A new link on a forwarded port can differ only in its fragment.
    window.addEventListener("hashchange", () => location.reload())
    request = async action => {
      const response = await fetch("/action", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify(action), signal: AbortSignal.timeout(10000)
      })
      if (!response.ok) throw new Error(t.failed)
      return response.json()
    }
    return refresh()
  }
  const app = new App({ name: "BBQ", version }, { availableDisplayModes: ["fullscreen"] })
  closePanel = () => app.requestTeardown().catch(() => { /* Keep the chat handoff if the host cannot close the panel. */ })
  app.onhostcontextchanged = theme
  app.ontoolresult = result => {
    const session = result.structuredContent?.session
    if (session && session === state?.session) {
      if (state.stopped) refresh()
      return
    }
    usePanelSettings(result.structuredContent)
    if (!session) return resetInterview(element("p", t.empty, "note"))
    resetInterview(loading(t.loading))
    request = async action => {
      const read = action.kind === "read"
      const result = await app.callServerTool({
        name: read ? "read_panel" : "interview_panel", arguments: read ? { session } : { session, action }
      }, { timeout: 10000 })
      if (result.isError || !result.structuredContent) throw new Error(t.failed)
      return result.structuredContent
    }
    refresh()
  }
  await app.connect()
  const ctx = app.getHostContext()
  locale = ctx?.locale || navigator.language
  t = localize(locale, host, language)
  theme(ctx)
  const client = app.getHostVersion()
  if (client?.name?.toLowerCase().includes("desktop") && (!host || host.name === "Codex") && /^\d{2}\.\d+\.\d+$/.test(client.version)
      && client.version.localeCompare("26.928.20710", "en", { numeric: true }) < 0) {
    screen.replaceChildren(element("p", t.update, "note"))
  }
}
open().catch(() => { error = t.failed; message() })
