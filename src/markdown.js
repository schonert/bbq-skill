import { Lexer } from "marked"
import { parse } from "sugar-high/core"
import { lang, languages } from "sugar-high/lang"

// Use the lexer only. Neither participant's Markdown can create arbitrary DOM,
// navigate the panel or request a remote image. Preserve unsupported syntax.
function node(tag, className) {
  const el = document.createElement(tag)
  if (className) el.className = className
  return el
}

function scrollArea(tag, label) {
  const area = node(tag, "markdown-scroll")
  area.setAttribute("role", "region")
  area.setAttribute("aria-label", label)
  area.tabIndex = 0
  return area
}

// Only known fence labels opt into tokenization. Build spans from the tokens
// directly so even an HTML example stays inert and can be copied verbatim.
const colored = new Set(["keyword", "entity", "string", "property", "class", "comment"])
function highlight(code, label, text) {
  const name = lang(label)
  if (!name || name === "plaintext") return
  const { config } = languages.find(language => language.id === name)
  const fragment = document.createDocumentFragment()
  function token(type, value) {
    const span = node("span", "syntax-" + type)
    span.textContent = value
    fragment.append(span)
  }
  try {
    for (const line of parse(text, config).lines) {
      if (line.index) fragment.append("\n")
      if (line.annotations.length) token(line.annotations[0], line.value)
      else for (const { type, value } of line.tokens) {
        if (colored.has(type)) token(type, value)
        else fragment.append(value)
      }
    }
    if (fragment.textContent === text) code.replaceChildren(fragment)
  } catch {
    // Keep the original text if a snippet cannot be tokenized.
  }
}

export function codeBlock({ lang, text }, t) {
  const language = lang?.split(/\s/)[0]
  const pre = scrollArea("pre", language ? t.codeBlock + " " + language : t.codeBlock)
  pre.classList.add("code-block")
  const code = node("code")
  code.textContent = text
  highlight(code, language, text)
  pre.append(code)
  return pre
}

function table({ header, rows }, t) {
  const area = scrollArea("div", t.table)
  const grid = node("table")
  for (const [index, cells] of [header, ...rows].entries()) {
    const row = node("tr")
    for (const cell of cells) {
      const col = node(index ? "td" : "th")
      if (!index) col.scope = "col"
      render(col, cell.tokens, t)
      row.append(col)
    }
    grid.append(row)
  }
  area.append(grid)
  return area
}

function render(parent, tokens, t) {
  for (const token of tokens) {
    let child
    switch (token.type) {
      case "space": continue
      case "code": parent.append(codeBlock(token, t)); continue
      case "table": parent.append(table(token, t)); continue
      case "heading": child = node("h" + Math.max(2, token.depth)); break
      case "paragraph": child = node("p"); break
      case "list":
        child = node(token.ordered ? "ol" : "ul")
        if (token.ordered) child.start = token.start
        render(child, token.items, t)
        break
      case "list_item": child = node("li"); break
      case "codespan":
        child = node("code")
        child.textContent = token.text
        break
      case "br": case "hr": case "blockquote": case "em": case "strong": case "del":
        child = node(token.type)
        break
      case "html":
        if (!token.block) parent.append(token.raw)
        else {
          child = node("p")
          child.textContent = token.raw
          parent.append(child)
        }
        continue
      case "text":
        if (token.tokens) render(parent, token.tokens, t)
        else parent.append(token.text)
        continue
      case "escape": parent.append(token.text); continue
      default: parent.append(token.raw); continue
    }
    if (token.tokens) render(child, token.tokens, t)
    parent.append(child)
  }
}

export function markdown(text, t, className = "") {
  const content = node("div", "markdown " + className)
  content.dir = "auto"
  try {
    const tokens = Lexer.lex(text)
    // Keep a document's heading hierarchy underneath the panel's own title.
    if (tokens[0]?.type === "heading" && tokens[0].depth === 1) {
      for (const token of tokens) if (token.type === "heading" && token.depth < 6) token.depth++
      content.classList.add("document")
    }
    render(content, tokens, t)
  } catch {
    // Deeply nested or malformed input must still leave the interview usable.
    const paragraph = node("p")
    paragraph.textContent = text
    content.replaceChildren(paragraph)
  }
  return content
}

export function inline(text) {
  const content = document.createDocumentFragment()
  try {
    render(content, Lexer.lexInline(text))
  } catch {
    content.replaceChildren(text)
  }
  return content
}

// Enter adds a line inside a code block. The send button remains available.
export function insideFence(input) {
  let open
  for (const line of input.value.slice(0, input.selectionStart).split("\n")) {
    const fence = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (!fence) continue
    if (!open) open = fence[1]
    else if (fence[1].startsWith(open) && !fence[2].trim()) open = undefined
  }
  return Boolean(open)
}
