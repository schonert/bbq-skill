import { createElement, BookOpen, Check, Compass, ListChecks, Target } from "lucide"
import { inline, markdown } from "./markdown.js"
import "./guidance-review.css"

function node(tag, name, text) {
  const el = document.createElement(tag)
  el.className = name
  if (text) el.textContent = text
  return el
}

// Keep the tip in the top layer so the scrolling summary cannot clip it.
function typeIcon(card, icon, label, input) {
  const button = node("button", "guidance-icon")
  button.type = "button"
  button.setAttribute("aria-label", label)
  button.append(createElement(icon, {
    width: 16, height: 16, "stroke-width": 2.25, "aria-hidden": true
  }))
  const tip = node("div", "guidance-tip", label)
  tip.setAttribute("role", "tooltip")
  tip.popover = "auto"
  button.popoverTargetElement = tip
  card.append(button, tip)

  let timer
  function show() {
    clearTimeout(timer)
    if (document.querySelector("#stop-options:popover-open")) return
    tip.showPopover()
    const rect = button.getBoundingClientRect()
    const left = rect.left + (rect.width - tip.offsetWidth) / 2
    tip.style.left = Math.max(4, Math.min(innerWidth - tip.offsetWidth - 4, left)) + "px"
    const above = rect.top - tip.offsetHeight - 4
    tip.style.top = (above >= 4 ? above : rect.bottom + 4) + "px"
  }
  const hide = () => {
    if (!button.matches(":focus-visible")) timer = setTimeout(() => tip.hidePopover(), 125)
  }
  button.onpointerenter = event => { if (event.pointerType === "mouse") show() }
  button.onpointerleave = event => { if (event.pointerType === "mouse") hide() }
  tip.onpointerenter = () => clearTimeout(timer)
  tip.onpointerleave = hide
  button.onfocus = () => { if (button.matches(":focus-visible")) show() }
  button.onblur = () => tip.hidePopover()
  if (input) {
    input.onpointerenter = event => {
      if (event.pointerType === "mouse" && matchMedia("(hover: hover) and (pointer: fine)").matches) show()
    }
    input.onpointerleave = hide
    input.onfocus = () => { if (input.matches(":focus-visible")) show() }
    input.onblur = () => tip.hidePopover()
  }
  button.onclick = event => {
    event.preventDefault()
    if (event.detail && (event.pointerType === "touch" || !matchMedia("(hover: hover)").matches) && tip.matches(":popover-open")) tip.hidePopover()
    else show()
  }
}

const types = {
  principles: [Compass, "principle"], goals: [Target, "goal"],
  glossary: [BookOpen, "glossary"], rules: [ListChecks, "projectRule"]
}

function cardFor({ id, role, path, before, after, selected, saved }, t, onSelect) {
  const [icon, label] = types[role]
  const card = node("div", "guidance-card " + role)
  const input = id && document.createElement("input")
  typeIcon(card, icon, t[label], input)
  const wording = node("div", "guidance-wording")
  function passage(tag, text, label) {
    const part = node(tag, "passage")
    // Show scope metadata and path patterns exactly as they will be saved.
    const content = role === "rules" ? node("span", "rule-text", text) : markdown(text, t)
    // A heading in the file is part of the wording, not another review section.
    for (const heading of content.querySelectorAll("h2, h3, h4, h5, h6")) {
      const title = node("strong", "passage-title")
      title.append(...heading.childNodes)
      heading.replaceWith(title)
    }
    part.append(node("span", "sr", label + " "), content)
    wording.append(part)
  }
  // An unchanged glossary term belongs above both versions of its definition.
  if (role === "glossary" && before && after) {
    const term = /^\*\*[^*\r\n]+\*\*:(?=\s)/
    const name = before.match(term)?.[0]
    if (name && name === after.match(term)?.[0]) {
      wording.append(markdown(name, t))
      before = before.slice(name.length).trimStart()
      after = after.slice(name.length).trimStart()
    }
  }
  if (before) passage("del", before, after ? t.previousWording : t.removed)
  if (after) passage("ins", after, before ? t.replacement : t.added)
  if (role === "rules") wording.append(node("code", "rule-path", path))
  card.append(wording)
  if (input) {
    const check = node("span", "guidance-check")
    input.type = "checkbox"
    input.checked = selected
    input.disabled = saved
    input.dataset.change = id
    const parts = [...wording.children].map(part => part.textContent.trim())
    input.setAttribute("aria-label", [t[label], ...parts, saved && t.savedChange].filter(Boolean).join(". "))
    input.onchange = () => onSelect(id, input.checked)
    check.append(input, createElement(Check, { width: 14, height: 14, "aria-hidden": true }))
    if (saved) card.append(node("span", "guidance-saved", t.savedChange))
    card.append(check)
    // Let the wording toggle its checkbox without taking over links, code
    // controls, text selection or the separate touch tooltip.
    card.onclick = event => {
      if (event.target.closest("button, a, input, .guidance-tip") || !getSelection().isCollapsed) return
      input.click()
    }
  }
  return card
}

const normalize = text => text.trim().replace(/\s+/g, " ")

// Resolve all destinations before adding any cards. A change must never
// accidentally attach to a matching phrase inside another change.
function locations(recap, state, changes) {
  const destinations = new Map()
  const summary = recap.querySelector(":scope > .markdown")
  const candidates = summary
    ? summary.querySelectorAll(":scope > :is(h2,h3,h4,h5,h6,p), :scope > :is(ul,ol) > li")
    : recap.querySelectorAll(".findings > li")
  for (const el of candidates) {
    const key = normalize(el.textContent)
    // Repeated text is ambiguous. Use the supporting decision instead.
    destinations.set(key, destinations.has(key) ? null : el)
  }
  const groups = new Map()
  for (const change of changes) {
    const answer = state.answers.find(item => change.answerIds?.includes(item.id))
    const { anchor } = change
    let at = anchor && destinations.get(normalize(anchor))
    if (!at && answer) at = destinations.get(normalize(answer.text)) ?? destinations.get(normalize(answer.question))
    if (!at && state.setup) {
      at = candidates.length === 1 ? candidates[0] : recap.querySelector('[data-source="' + CSS.escape(change.path ?? change.role) + '"]')
    }
    // A heading describes the whole following section. A list item or
    // paragraph describes only itself.
    if (at?.matches("h2,h3,h4,h5,h6")) {
      while (at.nextElementSibling && !at.nextElementSibling.matches("h2,h3,h4,h5,h6")) at = at.nextElementSibling
    }
    const key = at ?? answer ?? recap
    if (!groups.has(key)) groups.set(key, { at, answer, changes: [] })
    groups.get(key).changes.push(change)
  }
  return groups.values()
}

export function guidanceReview(recap, state, t, open, onToggle, onSelect) {
  let changes = state.guidanceChanges
  const toggle = node("button", "guidance-toggle")
  toggle.type = "button"
  toggle.setAttribute("role", "switch")
  toggle.setAttribute("aria-label", t.showGuidance)
  toggle.setAttribute("aria-controls", recap.id)
  const total = node("span", "guidance-count")
  total.setAttribute("aria-live", "polite")
  total.setAttribute("aria-atomic", "true")
  total.id = "guidance-count"
  toggle.setAttribute("aria-describedby", total.id)
  toggle.append(node("span", "guidance-track"), node("span", "", t.showGuidance), total)

  function update(next) {
    changes = next
    const pending = changes.filter(change => !change.saved)
    const selected = pending.filter(change => change.selected).length
    const saved = changes.length - pending.length
    const text = changes[0].id ? [
      saved && t.guidanceSaved.replace("{count}", saved),
      pending.length && t.guidanceSelected.replace("{selected}", selected).replace("{total}", pending.length)
    ].filter(Boolean).join(", ") : changes.length === 1 ? t.oneChange : t.changeCount.replace("{count}", changes.length)
    if (total.textContent !== text) total.textContent = text
    for (const input of recap.querySelectorAll(".guidance-check input")) {
      input.checked = changes.find(change => change.id === input.dataset.change).selected
    }
  }

  function display() {
    toggle.setAttribute("aria-checked", open)
    if (!open) {
      for (const group of recap.querySelectorAll(".guidance-group")) group.remove()
      return
    }
    for (const { at, answer, changes: items } of locations(recap, state, changes)) {
      const group = node("div", "guidance-group")
      if (!at && answer) {
        const context = node("p", "guidance-context")
        context.append(inline(answer.text || answer.question))
        group.append(context)
      }
      for (const change of items) group.append(cardFor(change, t, onSelect))
      if (at?.matches("li")) at.append(group)
      else if (at) at.after(group)
      else recap.append(group)
    }
  }
  update(changes)
  display()
  let previousTop = 0
  toggle.onclick = () => {
    if (!open) previousTop = recap.scrollTop
    open = !open
    display()
    if (open) {
      const first = recap.querySelector(".guidance-card")
      const offset = first.getBoundingClientRect().top - recap.getBoundingClientRect().top
      if (offset > recap.clientHeight - 42 || offset < 0) recap.scrollTop += offset - recap.clientHeight / 3
    } else recap.scrollTop = previousTop
    onToggle(open)
  }
  recap.addEventListener("scroll", () => recap.querySelector(".guidance-tip:popover-open")?.hidePopover())
  return { toggle, update }
}
