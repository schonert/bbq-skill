import { Bookmark, Check, FileText, Square, createElement } from "lucide"
import "./stop.css"

function label(tag, text, id) {
  const node = document.createElement(tag)
  if (id) node.id = id
  node.textContent = text
  return node
}

function control(action, text, click, shape) {
  const node = label("button", text)
  node.type = "button"
  node.dataset.action = action
  if (shape) node.prepend(createElement(shape, { width: 17, height: 17, "aria-hidden": true }))
  node.onclick = click
  return node
}

function counts(t, answers, edits, draft = false) {
  const items = []
  if (answers) items.push(answers === 1 ? t.oneAnswer : t.answers.replace("{count}", answers))
  if (edits) items.push(edits === 1 ? t.oneEdit : t.edits.replace("{count}", edits))
  if (draft) items.push(t.draft)
  return new Intl.ListFormat(document.documentElement.lang).format(items)
}

export function stopMenu(trigger, submit) {
  const menu = document.getElementById("stop-options")
  let stop, cancel, edge
  const isOpen = () => menu.matches(":popover-open")
  const close = () => menu.hidePopover()

  // Above or below the header, a second press in the same spot opens
  // the confirmation. It can never commit a discard.
  function position() {
    if (!isOpen()) return
    const rect = trigger.getBoundingClientRect()
    const { clientWidth: width, clientHeight: height } = document.documentElement
    const inset = menu.clientTop + parseFloat(getComputedStyle(menu).paddingBlockStart)
    const end = document.dir === "rtl" ? rect.left : width - rect.right
    menu.style.insetInlineEnd = Math.max(4, end - inset) + "px"
    const center = rect.top + rect.height / 2
    if (!cancel) edge = inset + stop.offsetHeight / 2
    const above = center + edge - menu.offsetHeight
    const below = above < 4 && center < height / 2
    if (!cancel && below !== (menu.firstElementChild === stop)) {
      const focused = document.activeElement === stop
      if (below) menu.prepend(stop)
      else menu.append(stop)
      if (focused) stop.focus({ preventScroll: true })
    }
    const top = Math.max(4, Math.min(below ? center - edge : above, height - menu.offsetHeight - 4))
    menu.style.top = top + "px"
    menu.style.transformOrigin = (document.dir === "rtl" ? "left " : "right ") + (center - top) + "px"
  }

  function open(state, t, hasDraft, keyboard) {
    const { revision, editCount } = state
    const total = state.answers.length
    function send(kind) {
      close()
      submit(kind === "stop" ? { kind } : { kind, revision })
    }
    function choices() {
      cancel = null
      menu.style.width = ""
      menu.setAttribute("aria-label", t.stopOptions)
      menu.setAttribute("aria-describedby", "save-status")
      const items = counts(t, total, editCount)
      const status = label("p", items ? t.autosaved.replace("{items}", items) : t.progressSaved, "save-status")
      status.prepend(createElement(Check, { width: 17, height: 15, "aria-hidden": true }))
      menu.replaceChildren(status)
      if (!state.summary && (total || state.current?.purpose)) {
        menu.append(control("wrap", t.wrapUp, () => send("wrap_now"), FileText))
      }
      stop = control("stop", t.stopDiscard, confirm, Square)
      menu.append(control("save", t.continueLater, () => send("stop"), Bookmark), stop)
      if (isOpen()) {
        position()
        stop.focus({ preventScroll: true })
      }
    }
    function confirm() {
      const items = counts(t, total, editCount, hasDraft)
      menu.style.width = menu.offsetWidth + "px"
      menu.setAttribute("aria-label", t.discardTitle)
      menu.setAttribute("aria-describedby", "discard-detail")
      const title = label("h2", t.discardTitle)
      const detail = label("p", items ? t.discardDetail.replace("{items}", items) : t.discardEmpty, "discard-detail")
      const actions = document.createElement("div")
      cancel = control("cancel", t.cancel, choices)
      actions.append(control("discard", t.discard, () => send("discard")), cancel)
      menu.replaceChildren(title, detail, actions)
      position()
      cancel.focus({ preventScroll: true })
    }
    choices()
    menu.toggleAttribute("data-keyboard", keyboard)
    menu.showPopover({ source: trigger })
    position()
    stop.focus({ preventScroll: true })
  }

  function keydown(event) {
    if (event.key === "Escape") {
      event.preventDefault()
      if (cancel) cancel.click()
      else {
        close()
        trigger.focus({ preventScroll: true })
      }
    } else if (event.repeat && ["Enter", " "].includes(event.key)) event.preventDefault()
    else if (["ArrowDown", "ArrowUp"].includes(event.key) || (cancel && ["ArrowRight", "ArrowLeft"].includes(event.key))) {
      event.preventDefault()
      const buttons = [...menu.querySelectorAll("button")]
      const step = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : -1
      buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length].focus()
    }
  }

  menu.onbeforetoggle = event => trigger.setAttribute("aria-expanded", String(event.newState === "open"))
  menu.addEventListener("focusout", event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) close()
  })
  const size = new ResizeObserver(position)
  size.observe(menu)
  size.observe(trigger)
  window.addEventListener("resize", position)
  window.addEventListener("scroll", position, { passive: true })
  return { open, close, isOpen, keydown }
}
