import { createElement, ArrowLeft, ArrowRight, ArrowUpRight, CircleCheck, Copy, Moon, Play, RotateCcw, Sun } from "lucide"
import { mount } from "./demo.js"

const $ = selector => document.querySelector(selector)
const icon = (shape, size) => createElement(shape, { width: size, height: size, "aria-hidden": true })
const icons = { ArrowLeft, ArrowRight, CircleCheck, Copy, Play, RotateCcw }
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

// The first placeholder reserves the gallery's height before this script loads.
const panelTemplate = track.firstElementChild
panelTemplate.remove()
const slides = DEMOS.map((demo, index) => {
  const tab = document.createElement("button")
  tab.id = "persona-" + index
  tab.role = "tab"
  tab.textContent = demo.persona
  const panel = panelTemplate.cloneNode(true)
  panel.id = "demo-" + index
  tab.setAttribute("aria-controls", panel.id)
  panel.setAttribute("aria-labelledby", tab.id)
  tab.onclick = () => go(index)
  tablist.append(tab)
  track.append(panel)
  return { tab, panel, ...mount(panel, demo, theme(), updateHint) }
})

// Native lazy loading can fetch the bundled panel a full screen before the
// gallery. Wait until it’s nearby, then let the browser load adjacent slides.
const gallery = new IntersectionObserver((entries, observer) => {
  if (!entries.some(entry => entry.isIntersecting)) return
  observer.disconnect()
  for (const slide of slides) slide.load()
}, { rootMargin: "320px 0px" })
gallery.observe(track)

function updateHint() {
  const hint = slides[selected].hint()
  const plan = DEMOS[selected].plan
  $("#demo-plan").hidden = !plan
  const note = $("#demo-note")
  if (!hint) {
    note.textContent = plan ? ". No files are saved." : ". Answers stay in this tab."
    return
  }
  const example = document.createElement("em")
  example.textContent = hint
  note.replaceChildren(". Try typing ", example)
}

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

// Clip one layer to the button edges so the ends stay round as it resizes.
// Measure only on layout changes, including font swaps and wrapped rows.
function selectionPill(group, buttons, onResize) {
  const pill = document.createElement("span")
  pill.className = "selection-pill"
  pill.setAttribute("aria-hidden", "true")
  group.prepend(pill)
  let edges, current = 0
  function draw(position, animate = false) {
    current = position
    const index = Math.floor(position)
    const start = edges[index]
    const end = edges[index + 1] ?? start
    const inset = start.map((value, i) => value + (end[i] - value) * (position - index) + "px")
    pill.classList.toggle("moving", animate)
    // Apply the transition before changing its target, even on the first click.
    if (animate) void pill.offsetWidth
    pill.style.clipPath = `inset(${inset.join(" ")} round 100px)`
  }
  function measure() {
    const origin = group.getBoundingClientRect()
    const left = origin.left - group.scrollLeft
    const boxes = Array.from(buttons, button => button.getBoundingClientRect())
    const right = Math.max(...boxes.map(box => box.right))
    edges = boxes.map(box => [box.top - origin.top, right - box.right, origin.bottom - box.bottom, box.left - left])
    pill.style.width = right - left + "px"
    draw(current, pill.getAnimations().length > 0)
    onResize?.()
  }
  const observer = new ResizeObserver(measure)
  observer.observe(group)
  for (const button of buttons) observer.observe(button, { box: "border-box" })
  measure()
  return draw
}

function select(index) {
  const moveFocus = tablist.contains(document.activeElement)
  const inPanel = slides[selected].panel === document.activeElement
  selected = index
  updateHint()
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
}

// On phones, fade just the edges that have more personas to scroll to.
function showOverflow() {
  const { scrollLeft, scrollWidth, clientWidth } = tablist
  tablist.classList.toggle("more-left", scrollLeft > 1)
  tablist.classList.toggle("more-right", scrollWidth - clientWidth - scrollLeft > 1)
}
tablist.addEventListener("scroll", showOverflow, { passive: true })
const movePersonaPill = selectionPill(tablist, slides.map(slide => slide.tab), () => {
  followTabs(selected)
  showOverflow()
})

// Keep the tab row in step with the gallery. If someone already scrolled the
// row to find a tab, start the move there instead of jumping back first.
function followTabs(position) {
  const range = tablist.scrollWidth - tablist.clientWidth
  if (!range || slides.length < 2) return
  const step = range / (slides.length - 1)
  if (navigating) {
    const { from, to, tabs } = navigating
    tablist.scrollLeft = tabs + (selected * step - tabs) * (track.scrollLeft - from) / (to - from)
  } else tablist.scrollLeft = position * step
}

// The first panel starts at the text column. Measure the actual gap and width
// so touch, trackpad and button navigation all snap to that same left edge.
function offset(index) {
  return slides[index].panel.offsetLeft - slides[0].panel.offsetLeft
}
function go(index) {
  if (!slides[index]) return
  const from = track.scrollLeft
  const to = offset(index)
  navigating = Math.abs(from - to) > 1 && { from, to, tabs: tablist.scrollLeft }
  select(index)
  track.scrollTo({ left: to, behavior: behavior() })
}
function sync() {
  // Follow the actual scroll, including intermediate tabs on a long jump.
  const last = slides.length - 1
  const position = Math.max(0, Math.min(last, track.scrollLeft / offset(last) * last))
  const nearest = Math.round(position)
  const snapped = Math.abs(track.scrollLeft - offset(nearest)) <= 1
  followTabs(snapped ? nearest : position)
  movePersonaPill(snapped ? nearest : position)
  // Don't select every tab we pass during a programmatic jump.
  if (navigating && (!snapped || nearest !== selected)) return
  navigating = false
  if (slides[nearest] && nearest !== selected) select(nearest)
}
if (slides.length > 1) {
  for (const event of ["pointerdown", "wheel", "touchstart"]) {
    track.addEventListener(event, () => { navigating = false }, { passive: true })
  }
  // A smooth scroll can advance after its scroll event but before paint.
  track.addEventListener("scroll", () => requestAnimationFrame(sync), { passive: true })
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

const previews = {
  repo: ["schonert/bbq-skill", "Browse the source and setup instructions."],
  skill: ["mattpocock/skills", "Test a plan one question at a time."],
  setup: ["schonert/bbq-skill", "Install BBQ and connect your agent."],
  sessions: ["Session data", "Choose where BBQ saves interviews."],
  mit: ["MIT License", "Read the terms for Matt Pocock’s skills."],
  inter: ["Inter font", "Read the SIL Open Font License."],
  lucide: ["Lucide icons", "Read the Lucide and Feather licenses."],
  changelog: ["BBQ changelog", "See what changed in each version."],
  releases: ["BBQ releases", "Download a specific version of BBQ."]
}
const touch = matchMedia("(hover: none)")
let preview, closeTimer
function positionPreview() {
  if (!preview) return
  const { link, card } = preview
  const bounds = link.getBoundingClientRect()
  const edge = card.offsetWidth / 2 + 12
  // Keep the next row of links tappable when the license text or footer wraps.
  const last = touch.matches ? link.parentElement.querySelector(":scope > a:last-of-type") : link
  const bottom = last.getBoundingClientRect().bottom
  const below = root.clientHeight - bottom
  const above = below < card.offsetHeight + 12 && bounds.top > below
  card.classList.toggle("above", above)
  card.style.left = Math.max(edge, Math.min(bounds.left + bounds.width / 2, root.clientWidth - edge)) + "px"
  card.style.top = (above ? bounds.top - card.offsetHeight - 7 : bottom + 7) + "px"
}
function closePreview() {
  clearTimeout(closeTimer)
  if (!preview) return
  preview.link.setAttribute("aria-expanded", false)
  preview.card.hidePopover()
  preview = null
}
for (const [i, link] of document.querySelectorAll("a[data-preview]").entries()) {
  link.append(icon(ArrowUpRight, 14))
  if (!link.showPopover) continue

  // Keep the card next in the tab order. The top layer escapes the FAQ's clipping.
  const [title, description] = previews[link.dataset.preview]
  const card = document.createElement("span")
  card.popover = "manual"
  card.className = "hovercard"
  card.id = link.dataset.cardId || "preview-" + i
  const destination = document.createElement("a")
  destination.href = link.getAttribute("href")
  const heading = document.createElement("strong")
  heading.append(title, icon(ArrowUpRight, 14))
  destination.append(heading, description)
  card.append(destination)
  link.after(card)
  link.setAttribute("aria-controls", card.id)
  link.setAttribute("aria-expanded", false)

  const contains = target => link.contains(target) || card.contains(target)
  function show() {
    clearTimeout(closeTimer)
    if (preview?.link === link) return
    closePreview()
    preview = { link, card, contains }
    link.setAttribute("aria-expanded", true)
    card.showPopover()
    positionPreview()
  }
  for (const element of [link, card]) {
    element.onpointerenter = event => { if (event.pointerType === "mouse") show() }
    element.onpointerleave = () => {
      if (preview?.link === link && !contains(document.activeElement)) closeTimer = setTimeout(closePreview, 120)
    }
    element.addEventListener("focusin", show)
    element.addEventListener("focusout", event => {
      if (preview?.link === link && !contains(event.relatedTarget)) closePreview()
    })
  }
  link.onclick = event => {
    if (event.detail && !event.metaKey && !event.ctrlKey && touch.matches) {
      event.preventDefault()
      show()
    }
  }
}
document.addEventListener("pointerdown", event => {
  if (preview && !preview.contains(event.target)) closePreview()
})
document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !preview) return
  if (preview.card.contains(document.activeElement)) preview.link.focus({ preventScroll: true })
  closePreview()
})
window.addEventListener("resize", positionPreview)
window.addEventListener("scroll", positionPreview, { passive: true })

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

// Only the latest copy can show feedback, even if an earlier write finishes late.
let lastCopy
function clearCopy() {
  if (!lastCopy) return
  clearTimeout(lastCopy.timer)
  lastCopy.button.classList.remove("copied")
  lastCopy.status.textContent = ""
  lastCopy = null
}

for (const block of document.querySelectorAll("#install .command")) {
  const button = block.querySelector(".copy")
  const status = block.querySelector("[role=status]")
  button.onclick = async () => {
    clearCopy()
    const command = block.querySelector("code.active")
    const attempt = { button, status }
    lastCopy = attempt
    try {
      await navigator.clipboard.writeText(command.textContent)
      if (lastCopy !== attempt) return
      button.classList.add("copied")
      status.textContent = "Copied"
      attempt.timer = setTimeout(clearCopy, 2200)
    } catch {
      if (lastCopy !== attempt) return
      window.getSelection().selectAllChildren(command)
      status.textContent = "Couldn’t copy. Copy the selected command."
      attempt.timer = setTimeout(clearCopy, 5000)
    }
  }
}

const commands = document.querySelectorAll("#install code[data-client]")
const agents = document.querySelectorAll("[data-agent]")
const moveAgentPill = selectionPill($(".agents"), agents)
const prompts = {
  codex: ["Run either command in a terminal. Then type this in a new Codex thread in your project.", "$bbq-setup"],
  claude: ["Run either command in a terminal. Then type this in a new Claude\u00a0Code session in your project.", "/bbq-setup"],
  "": ["Run either command in a terminal. Connect your agent, then ask in your project chat.", "Use bbq-setup to capture our product decisions."]
}
for (const [index, button] of agents.entries()) {
  button.onclick = () => {
    for (const option of agents) option.setAttribute("aria-pressed", option === button)
    moveAgentPill(index, true)
    const { agent } = button.dataset
    clearCopy()
    for (const command of commands) command.classList.toggle("active", command.dataset.client === agent)
    const [prompt, prefix] = prompts[agent]
    $("#prompt").textContent = prompt
    $("#install blockquote span").textContent = prefix
  }
}
