import { createElement, Check, ChevronDown, ChevronUp } from "lucide"
import { inline } from "./markdown.js"
import "./stack.css"

const panel = document.querySelector(".interview")
const paper = panel.querySelector(".paper")
const main = panel.parentElement
// Undefined before the first render, null while the question rows are hidden.
let position
const motion = new Set()

function row() {
  const button = document.createElement("button")
  button.type = "button"
  button.className = "neighbor stack-row"
  return button
}
const above = row()
const below = row()

function glyph(shape, size) {
  return createElement(shape, { width: size, height: size, "aria-hidden": true })
}

function neighbor(button, index, state, t, select) {
  const current = state.answers.length
  const answer = state.answers[index]
  const active = index === current
  const upcoming = index > current
  const saved = answer?.kind === "choice" || answer?.kind === "agreed" ? answer.text : answer?.question
  const text = active ? state.current.question : upcoming ? state.upcoming[index - current - 1] : saved
  button.hidden = !text
  if (!text) {
    button.replaceChildren()
    button.onclick = null
    button.removeAttribute("aria-label")
    button.removeAttribute("title")
    delete button.dataset.kind
    return
  }

  const kind = answer?.kind ?? (active ? "current" : "upcoming")
  const labels = { yes: t.accepted, no: t.no, choice: t.selected, agreed: t.agreed, other: t.custom, skip: t.skipped, current: t.current, upcoming: t.ifAccepted }
  const icon = document.createElement("span")
  icon.className = "mark"
  if (answer && kind !== "skip") icon.append(glyph(Check, 14))
  const title = document.createElement("bdi")
  title.append(inline(text))
  const status = document.createElement("span")
  status.textContent = labels[kind]
  status.className = "status"
  button.replaceChildren(icon, title, status, glyph(button === above ? ChevronUp : ChevronDown, 15))
  button.dataset.kind = kind
  button.title = title.textContent
  const action = active ? t.returnToQuestion : upcoming ? t.preview : t.edit
  button.setAttribute("aria-label", action + " " + title.textContent + " " + labels[kind])
  button.onclick = () => select(index)
}

function animate(node, frames, options, cleanup) {
  const animation = node.animate(frames, options)
  motion.add(animation)
  animation.onfinish = animation.oncancel = () => {
    motion.delete(animation)
    cleanup?.()
  }
}

// Reversing this symmetric curve keeps the expanding and folding edges together.
const timing = { duration: 320, easing: "ease-in-out" }

function stackTop(rect) {
  return rect.top - main.getBoundingClientRect().top + "px"
}

function bounds(rect, columnWidth) {
  return { top: stackTop(rect), width: rect.width / columnWidth * 100 + "%", height: rect.height + "px" }
}

function snapshot(card) {
  const heading = card.querySelector("h1, bdi")
  const box = card.getBoundingClientRect()
  const title = heading.getBoundingClientRect()
  const { fontSize, fontWeight, letterSpacing, color } = getComputedStyle(heading)
  return { box, title, size: parseFloat(fontSize), heading, fontWeight, letterSpacing, color }
}

function copyRow(button) {
  const copy = button.cloneNode(true)
  copy.className = "stack-row stack-copy"
  copy.inert = true
  copy.setAttribute("aria-hidden", "true")
  copy.removeAttribute("title")
  return copy
}

function departingRow(button) {
  const row = copyRow(button)
  row.style.top = stackTop(button.getBoundingClientRect())
  return row
}

// Isolate the outgoing controls and their IDs from the live form.
function backdrop(copy, className) {
  const details = document.createElement("div")
  details.className = className
  details.inert = true
  details.setAttribute("aria-hidden", "true")
  copy.querySelector("#screen").classList.remove("changed")
  const shadow = details.attachShadow({ mode: "closed" })
  shadow.append(document.getElementById("panel-styles").cloneNode(true), copy)
  return details
}

function copyPanel({ width, height }) {
  const copy = panel.cloneNode(true)
  // The shadow root has no main element to supply the compact toolbar layout.
  copy.classList.add("stack")
  copy.querySelector("h1").style.visibility = "hidden"
  Object.assign(copy.style, { height: height + "px", background: "transparent", boxShadow: "none" })
  const details = backdrop(copy, "stack-details")
  details.style.width = width + "px"
  return details
}

// Keep the first words aligned while the ellipsis gives way to wrapped text.
// Both versions share one baseline and move at the same speed as the card.
function moveTitle(surface, compact, full, options) {
  const caption = document.createElement("div")
  caption.className = "stack-caption"
  const single = compact.heading.cloneNode(true)
  const wrapped = full.heading.cloneNode(true)
  const scale = compact.size / full.size
  caption.style.width = full.title.width + "px"
  single.style.width = compact.title.width / scale + "px"
  caption.append(single, wrapped)
  surface.append(caption)
  const place = (card, scale) => ({
    fontWeight: card.fontWeight,
    letterSpacing: card.letterSpacing === "normal" ? "0px" : card.letterSpacing,
    color: card.color,
    transform: "translate(" + (card.title.left - card.box.left) + "px," +
      (card.title.top - card.box.top) + "px) scale(" + scale + ")"
  })
  animate(caption, [place(compact, scale), place(full, 1)], options)
  animate(single, [{opacity:1}, {opacity:0,offset:.32}, {opacity:0}], options)
  const firstLine = "inset(0 0 calc(100% - 1lh))"
  animate(wrapped, [
    {opacity:0,clipPath:firstLine}, {opacity:1,clipPath:firstLine,offset:.32},
    {opacity:1,clipPath:"inset(0)",offset:.55}, {opacity:1,clipPath:"inset(0)"}
  ], options)
}

// Each question owns one continuously visible surface. Only the supporting
// text and controls change underneath its title as the card opens or folds.
function morph(compact, full, opening) {
  const options = { ...timing, direction: opening ? "normal" : "reverse", fill: "both" }
  const surface = document.createElement("div")
  surface.className = "stack-surface"
  surface.inert = true
  surface.setAttribute("aria-hidden", "true")
  main.append(surface)
  animate(surface, [bounds(compact.box, full.box.width), bounds(full.box, full.box.width)], options, () => surface.remove())
  const row = compact.row
  row.querySelector("bdi").style.visibility = "hidden"
  surface.append(row)
  animate(row, [{opacity:1}, {opacity:0,offset:.32}, {opacity:0}], options)
  moveTitle(surface, compact, full, options)
  const lift = full.title.top - full.box.top - (compact.title.top - compact.box.top)
  const fade = [{opacity:0}, {opacity:0,offset:.42}, {opacity:1}]
  if (!opening) {
    surface.append(full.details)
    animate(full.details, [{transform:"translateY(" + -lift + "px)"}, {transform:"translateY(0)"}], options)
    animate(full.details, fade, options)
    return
  }
  const side = (full.box.width - compact.box.width) / 2
  const bottom = full.box.height - compact.box.height - lift
  animate(full.heading, [{opacity:0},{opacity:0}], timing)
  animate(panel, {
    transform: ["translateY(" + (compact.title.top - full.title.top) + "px)", "translateY(0)"],
    clipPath: ["inset(" + lift + "px " + side + "px " + bottom + "px round 16px)", "inset(0 round 16px)"],
    boxShadow: ["none", "none"],
    backgroundColor: ["transparent", "transparent"], zIndex: [2, 2]
  }, timing)
  animate(panel, fade, timing)
}

// Give the outer title a little room while the adjacent card crosses it.
// The far end of the move is covered by the card, in both directions.
function slideBehind(row, target, above, retiring) {
  const distance = target.top - row.getBoundingClientRect().top
  const offset = above ? -14 : 14
  const at = (y, opacity) => ({transform: "translateY(" + y + "px)", opacity})
  const frames = [at(0, 1), at(distance / 2 + offset, .78), at(distance, .28)]
  animate(row, retiring ? frames : frames.reverse(), timing, retiring ? () => row.remove() : undefined)
}

// Inert copies move toward the card independently of its changing height.
// The buttons leave the tab order as soon as the question is answered.
function fadeRows() {
  for (const button of [above, below]) {
    if (!button.getClientRects().length) continue
    const row = departingRow(button)
    main.append(row)
    const inward = button === above ? "translateY(10px)" : "translateY(-10px)"
    animate(row, { transform: ["translateY(0)", inward], opacity: [1, 0] },
      { duration: 125, easing: "ease-out", fill: "forwards" }, () => row.remove())
  }
}

// Keep the toolbar mounted and reveal the new body as the bottom edge moves.
// Replies in the same conversation keep the messages already on screen.
function resizePanel(draw, height, returning) {
  const before = paper.cloneNode(true)
  const top = paper.offsetTop
  before.style.translate = "0 " + -paper.scrollTop + "px"
  draw()
  const target = panel.getBoundingClientRect().height
  if (height !== target) {
    // Clip the incoming body at the card edge. Shrinking its scrollport during
    // the reveal would add a temporary scrollbar and rewrap the conversation.
    const options = { duration: 250, easing: "cubic-bezier(.2, 0, 0, 1)" }
    const constrained = paper.scrollHeight > paper.clientHeight || paper.querySelector(".reviewing")
    const bodyHeight = constrained ? paper.getBoundingClientRect().height + "px" : "max-content"
    const end = CSS.supports("interpolate-size", "allow-keywords") ? "auto" : target + "px"
    animate(paper, { minHeight: [bodyHeight, bodyHeight] }, options)
    animate(panel, { height: [height + "px", end] }, options)
  }
  if (returning) {
    for (const button of [above, below]) {
      if (!button.hidden) animate(button, { opacity: [0, 1] }, { duration: 150, delay: 60, fill: "backwards", easing: "ease-out" })
    }
  }
  if (before.querySelector(".conversation") && paper.querySelector(".conversation")) return
  const outgoing = backdrop(before, "stack-outgoing")
  outgoing.style.top = top + "px"
  panel.append(outgoing)
  animate(outgoing, { opacity: [1, 0] }, { duration: 90, easing: "ease-out", fill: "forwards" }, () => outgoing.remove())
  animate(paper, { opacity: [0, 1] }, { duration: 135, delay: 60, fill: "backwards", easing: "ease-out" })
}

// On phones the card fills the screen. Only the text changes pages, so
// neither the header nor the answer controls need a moving copy.
function changePhoneQuestion(draw, direction) {
  const screen = paper.querySelector("#screen")
  const text = () => screen.querySelectorAll(":scope > :not(.response, .previous-question)")
  const previous = text()
  const scroll = paper.scrollTop
  draw({ fade: false })
  const outgoing = document.createElement("div")
  outgoing.className = "previous-question"
  outgoing.inert = true
  outgoing.setAttribute("aria-hidden", "true")
  outgoing.append(...previous)
  outgoing.querySelector("#recommendation")?.removeAttribute("id")
  outgoing.style.top = -scroll + "px"
  screen.prepend(outgoing)

  const fade = { duration: 150, easing: "ease-out" }
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
  const offset = px => "translateX(" + px * direction * (document.dir === "rtl" ? -1 : 1) + "px)"
  const exit = { opacity: [1, 0] }
  const enter = { opacity: [0, 1] }
  if (!reduce) {
    exit.transform = [offset(0), offset(-12)]
    exit.filter = ["blur(0)", "blur(4px)"]
    enter.filter = ["blur(4px)", "blur(0)"]
  }
  animate(outgoing, exit, { ...fade, fill: "forwards" }, () => outgoing.remove())
  for (const node of text()) {
    animate(node, enter, fade)
    if (!reduce) animate(node, { transform: [offset(24), offset(0)] }, { duration: 220, easing: "ease-out" })
  }
}

// Saving an answer changes its ID. Match adjacent cards by their position
// so the outgoing question folds into its own row in either direction.
export function renderStack(index, state, t, select, draw) {
  const single = getComputedStyle(main).getPropertyValue("--single-card")
  const direction = index != null && position != null ? Math.sign(index - position) : 0
  const play = !single && position !== undefined && !matchMedia("(prefers-reduced-motion: reduce)").matches
  // Read the in-flight height before finishing a previous transition. A reply
  // can replace the waiting state before the card has finished shrinking.
  const height = play && panel.getBoundingClientRect().height
  for (const animation of motion) animation.finish()
  const [leaving, entering] = index > position ? [above, below] : [below, above]
  const moving = play && index !== null && position !== null && Math.abs(index - position) === 1 &&
    entering.getClientRects().length && !paper.scrollTop
  const from = moving && snapshot(panel)
  const next = moving && snapshot(entering)
  if (moving) {
    next.row = copyRow(entering)
    from.details = copyPanel(from.box)
  }
  const previous = moving && !leaving.hidden && departingRow(leaving)
  const returning = position === null && index !== null
  if (index === null) {
    if (play && position !== null) fadeRows()
    above.remove()
    below.remove()
  } else {
    panel.before(above)
    panel.after(below)
    neighbor(above, index - 1, state, t, select)
    neighbor(below, index + 1, state, t, select)
  }
  position = index
  // The welcome screen has no question toolbar or neighboring cards to animate.
  if (paper.querySelector(".welcome")) return draw({ fade: false })
  if (single) return direction ? changePhoneQuestion(draw, direction) : draw()
  if (!play) return draw()
  if (!moving) return resizePanel(draw, height, returning)
  draw()
  // A replan can remove either side of the transition while the user is browsing.
  if (leaving.title !== from.heading.textContent || next.heading.textContent !== panel.querySelector("h1").textContent) return
  const folded = snapshot(leaving)
  folded.row = copyRow(leaving)
  morph(folded, from, false)
  morph(next, snapshot(panel), true)
  animate(leaving, [{opacity:0},{opacity:0}], timing)
  if (previous) {
    main.append(previous)
    slideBehind(previous, folded.box, leaving === above, true)
  }
  if (!entering.hidden) slideBehind(entering, next.box, entering === above, false)
}

export function updatePreview(state, t, select) {
  if (position === state.answers.length) neighbor(below, position + 1, state, t, select)
}
