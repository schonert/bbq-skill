import { createElement, ArrowLeft, ArrowRight, ArrowUpRight, CircleCheck, Copy, Moon, Play, RotateCcw, Sun } from "lucide"
import { mount } from "./demo.js"

const $ = selector => document.querySelector(selector)
const icon = (shape, size) => createElement(shape, { width: size, height: size, "aria-hidden": true })
const icons = { ArrowLeft, ArrowRight, ArrowUpRight, CircleCheck, Copy, Play, RotateCcw }
for (const node of document.querySelectorAll("[data-icon]")) {
  const name = node.dataset.icon
  const size = { ArrowLeft: 19, ArrowRight: 19, CircleCheck: 21, Copy: 18 }[name] ?? 14
  node.replaceWith(icon(icons[name], size))
}

const system = matchMedia("(prefers-color-scheme: dark)")
const root = document.documentElement
const theme = () => root.style.colorScheme || (system.matches ? "dark" : "light")
const motion = matchMedia("(prefers-reduced-motion: reduce)")
const behavior = () => motion.matches ? "instant" : "smooth"
const tablist = $('[role="tablist"]')
const track = $(".track")
let selected = 0
let navigating = false

const slides = DEMOS.map((demo, index) => {
  const tab = document.createElement("button")
  tab.id = "persona-" + index
  tab.role = "tab"
  tab.textContent = demo.persona
  const panel = document.createElement("div")
  panel.id = "demo-" + index
  panel.role = "tabpanel"
  tab.setAttribute("aria-controls", panel.id)
  panel.setAttribute("aria-labelledby", tab.id)
  tab.onclick = () => go(index)
  tablist.append(tab)
  track.append(panel)
  return { tab, panel, ...mount(panel, demo, theme()) }
})

function updateTheme() {
  const dark = theme() === "dark"
  root.dataset.theme = theme()
  $("#theme").replaceChildren(icon(dark ? Moon : Sun, 16))
  $("#theme").setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode")
  slides.forEach(slide => slide.setTheme(theme()))
}
function switchTheme(next) {
  root.classList.add("changing-theme")
  if (next) root.style.colorScheme = next
  updateTheme()
  void document.body.offsetHeight
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("changing-theme")))
}
$("#theme").onclick = () => {
  switchTheme(theme() === "dark" ? "light" : "dark")
  try { localStorage.setItem("bbq-theme", theme()) } catch {}
}
system.onchange = () => switchTheme()
updateTheme()

function select(index) {
  const moveFocus = tablist.contains(document.activeElement)
  const inPanel = slides[selected].panel === document.activeElement
  selected = index
  slides.forEach(({ tab, panel }, i) => {
    tab.setAttribute("aria-selected", i === index)
    tab.tabIndex = i === index ? 0 : -1
    panel.inert = i !== index
    panel.tabIndex = i === index ? 0 : -1
    panel.setAttribute("aria-hidden", i !== index)
  })
  $("#prev").setAttribute("aria-disabled", index === 0)
  $("#next").setAttribute("aria-disabled", index === slides.length - 1)
  const { tab } = slides[index]
  if (moveFocus) tab.focus({ preventScroll: true })
  if (inPanel) slides[index].panel.focus({ preventScroll: true })
  const bounds = tab.getBoundingClientRect()
  const viewport = tablist.getBoundingClientRect()
  if (bounds.left < viewport.left + 18 || bounds.right > viewport.right - 18) {
    tablist.scrollBy({ left: bounds.left - viewport.left - (viewport.width - bounds.width) / 2, behavior: behavior() })
  }
}

// On phones, fade just the edges that have more personas to scroll to.
function showOverflow() {
  const { scrollLeft, scrollWidth, clientWidth } = tablist
  tablist.classList.toggle("more-left", scrollLeft > 1)
  tablist.classList.toggle("more-right", scrollWidth - clientWidth - scrollLeft > 1)
}
tablist.addEventListener("scroll", showOverflow, { passive: true })
new ResizeObserver(showOverflow).observe(tablist)

// The first panel starts at the text column. Measure the actual gap and width
// so touch, trackpad and button navigation all snap to that same left edge.
function offset(index) {
  return slides[index].panel.offsetLeft - slides[0].panel.offsetLeft
}
function go(index) {
  if (!slides[index]) return
  navigating = Math.abs(track.scrollLeft - offset(index)) > 1
  select(index)
  track.scrollTo({ left: offset(index), behavior: behavior() })
}
function sync() {
  // Don't select every tab we pass during a programmatic jump.
  if (navigating && Math.abs(track.scrollLeft - offset(selected)) > 1) return
  navigating = false
  const nearest = Math.round(track.scrollLeft / offset(1))
  if (slides[nearest] && nearest !== selected) select(nearest)
}
if (slides.length > 1) {
  for (const event of ["pointerdown", "wheel", "touchstart"]) {
    track.addEventListener(event, () => { navigating = false }, { passive: true })
  }
  track.addEventListener("scroll", sync, { passive: true })
  // A swipe starting inside the iframe can interrupt a jump without sending
  // a pointer event to this document. Always check where scrolling ended.
  const settle = () => {
    navigating = false
    sync()
  }
  if ("onscrollend" in track) track.addEventListener("scrollend", settle)
  else {
    let timer
    track.addEventListener("scroll", () => {
      clearTimeout(timer)
      timer = setTimeout(settle, 120)
    }, { passive: true })
  }
  new ResizeObserver(() => track.scrollTo({ left: offset(selected), behavior: "instant" })).observe(track)
}
select(0)
$("#prev").onclick = () => go(selected - 1)
$("#next").onclick = () => go(selected + 1)
$("#restart").onclick = () => slides[selected].restart()
tablist.onkeydown = track.onkeydown = event => {
  const n = slides.length
  const index = { ArrowLeft: (selected + n - 1) % n, ArrowRight: (selected + 1) % n, Home: 0, End: n - 1 }[event.key]
  if (index === undefined) return
  event.preventDefault()
  go(index)
}

const original = $("#original")
const credit = $(".credit")
const skills = $("#skills")
let closeTimer
function positionCard() {
  if (skills.hidden) return
  const link = original.getBoundingClientRect()
  const edge = skills.offsetWidth / 2 + 12
  const center = Math.max(edge, Math.min(link.left + link.width / 2, root.clientWidth - edge))
  skills.style.left = center - link.left + "px"
}
function toggleCard(open) {
  clearTimeout(closeTimer)
  skills.hidden = !open
  original.setAttribute("aria-expanded", open)
  positionCard()
}
credit.onpointerenter = event => { if (event.pointerType === "mouse") toggleCard(true) }
credit.onpointerleave = () => {
  if (!credit.contains(document.activeElement)) closeTimer = setTimeout(() => toggleCard(false), 120)
}
credit.addEventListener("focusin", () => toggleCard(true))
credit.addEventListener("focusout", event => { if (!credit.contains(event.relatedTarget)) toggleCard(false) })
original.onclick = event => {
  if (!event.metaKey && !event.ctrlKey && matchMedia("(hover: none)").matches) {
    event.preventDefault()
    toggleCard(true)
  }
}
document.addEventListener("pointerdown", event => { if (!credit.contains(event.target)) toggleCard(false) })
document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || skills.hidden) return
  if (skills.contains(document.activeElement)) original.focus()
  toggleCard(false)
})
window.addEventListener("resize", positionCard)

// Measure the text inside each expanding answer so it also fits after a resize.
const answers = new ResizeObserver(entries => {
  for (const { target, borderBoxSize } of entries) {
    const height = borderBoxSize[0].blockSize
    if (height) target.parentElement.style.setProperty("--height", height + "px")
  }
})
for (const item of document.querySelectorAll("#faq details")) {
  const text = item.querySelector("p")
  const answer = document.createElement("div")
  answer.className = "answer"
  item.append(answer)
  answer.append(text)
  answers.observe(text, { box: "border-box" })

  // WebKit hides the contents as soon as open is removed. Let the native
  // control open normally, and defer closing until the transition finishes.
  item.querySelector("summary").onclick = async event => {
    if (!item.open) return
    event.preventDefault()
    if (!item.classList.toggle("collapsing")) return
    await Promise.allSettled(answer.getAnimations().map(animation => animation.finished))
    if (item.classList.contains("collapsing")) {
      item.open = false
      item.classList.remove("collapsing")
    }
  }
}

const command = $(".command code")
const copy = $("#copy")
const status = $(".command [role=status]")
const agents = document.querySelectorAll("[data-agent]")
const prompts = {
  codex: ["Start a new thread in Codex. One sentence is enough.", "$bbq"],
  claude: ["Start a new Claude Code session. One sentence is enough.", "/bbq"],
  "": ["Follow the printed setup steps, then try this prompt.", "Use bbq."]
}
for (const button of agents) {
  button.onclick = () => {
    for (const agent of agents) agent.setAttribute("aria-pressed", agent === button)
    const { agent } = button.dataset
    command.textContent = ("npx github:schonert/bbq-skill setup " + agent).trim()
    const [prompt, prefix] = prompts[agent]
    $("#prompt").textContent = prompt
    $("blockquote span").textContent = prefix
    clearCopy()
  }
}
let copyTimer
function clearCopy() {
  clearTimeout(copyTimer)
  copy.classList.remove("copied")
  status.textContent = ""
}
copy.onclick = async () => {
  const value = command.textContent
  clearCopy()
  try {
    await navigator.clipboard.writeText(value)
    if (value !== command.textContent) return
    copy.classList.add("copied")
    status.textContent = "Copied"
    copyTimer = setTimeout(clearCopy, 2200)
  } catch {
    if (value !== command.textContent) return
    window.getSelection().selectAllChildren(command)
    status.textContent = "Couldn’t copy. Copy the selected command."
    copyTimer = setTimeout(clearCopy, 5000)
  }
}
