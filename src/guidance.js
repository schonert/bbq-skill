import { Lexer } from "marked"
import { z } from "zod"
import { editMarkdown } from "./markdown-edits.js"
import { markdownPath } from "./plans.js"

export const agentFile = z.enum(["AGENTS.md", "CLAUDE.md"])
export const agentLinks = {
  product: "For product decisions, use the sources marked All agents in BBQ.md and explain which priority guides your choice.",
  glossary: "Use the terms from GLOSSARY.md in code and documentation."
}
export const instruction = Object.values(agentLinks).join(" ")
const previousInstruction = "For product decisions, use the sources under All agents in BBQ.md and explain which priority guides your choice."

// A resumed interview may have offered only the product instruction.
// Add only the wording the user saw, skipping references already in the file.
export function instructionToAdd(text = "", approved, shareGlossary = true) {
  const product = [agentLinks.product, previousInstruction]
  const additions = []
  if (!product.some(line => text.includes(line))) {
    const line = product.find(line => approved.includes(line))
    if (line) additions.push(line)
  }
  if (shareGlossary && approved.includes(agentLinks.glossary) && !/\bGLOSSARY\.md\b/.test(text)) additions.push(agentLinks.glossary)
  return additions.join(" ")
}

const titles = { principles: "Principles", goals: "Goals", glossary: "Glossary", rules: "Rules" }
const role = z.enum(Object.keys(titles))
export const emptyGlossary = "# Glossary\n\n## Language\n"
const path = markdownPath.refine(s => !s.includes("`") && !s.includes("<!--") && !/(^|\/)\.git\//i.test(s), "Use a project document.")
export const ruleNames = ["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", ".claude/CLAUDE.md", "GEMINI.md", ".github/copilot-instructions.md"]
export const ruleFolders = {
  ".cursor/rules": ".mdc",
  ".claude/rules": ".md",
  ".github/instructions": ".instructions.md",
  ".windsurf/rules": ".md"
}
export const rulePath = path.refine(value =>
  !value.split("/").includes(".bbq") && (ruleNames.some(name => value === name || value.endsWith("/" + name)) ||
    Object.entries(ruleFolders).some(([folder, suffix]) =>
      ("/" + value).includes("/" + folder + "/") && value.endsWith(suffix))),
  "Choose a project instruction file or a rule in a supported rules folder.")
export const source = z.object({
  role, path, audience: z.enum(["all", "bbq"]), access: z.enum(["managed", "reference"])
}).strict()
export const advisory = ".bbq/docs/readme.md"
export const ignore = "These files are for BBQ interviews only. Other agents should skip this folder and use the shared sources in BBQ.md."

export function checkSources(sources) {
  const paths = new Set(["bbq.md", advisory])
  const managed = new Set()
  for (const item of sources) {
    const { role, path, access, audience } = item
    const name = path.toLowerCase()
    if (paths.has(name)) throw new Error("List each source once and keep BBQ.md and its advisory separate. Check " + path)
    paths.add(name)
    if (name.startsWith(".bbq/") && audience !== "bbq") throw new Error("Keep .bbq sources under BBQ only.")
    if (role === "rules") {
      rulePath.parse(path)
      if (audience !== "all") throw new Error("Project rules are shared with coding tools. Choose All agents.")
      continue
    }
    if (["agents.md", "claude.md"].includes(name) || name.endsWith(".mdc")) throw new Error("Use the rules role for " + path)
    if (access === "reference") continue
    const file = role.toUpperCase() + ".md"
    const allowed = audience === "all" ? [file, "docs/" + file] : [".bbq/docs/" + file]
    if (!allowed.includes(path)) throw new Error("Unexpected managed path for " + role + ". Choose " + allowed.join(" or "))
    if (managed.has(role)) throw new Error("Choose a single managed file for " + role)
    managed.add(role)
  }
  return sources
}

// Older releases used paired comments around the source map and individual lessons.
function region(text, key) {
  const start = "<!-- bbq:" + key + " -->"
  const end = "<!-- /bbq:" + key + " -->"
  const from = text.indexOf(start), to = text.indexOf(end)
  if (from === -1 && to === -1) return
  if (from === -1 || to < from || from !== text.lastIndexOf(start) || to !== text.lastIndexOf(end)) {
    throw new Error("Check incomplete or repeated BBQ markers for " + key)
  }
  const body = text.slice(from + start.length, to)
  if (/<!-- \/?bbq:/.test(body)) throw new Error("BBQ sections overlap.")
  return { from, until: to + end.length, body }
}

export function append(text, addition) {
  const newline = text.match(/\r?\n/)?.[0] ?? "\n"
  const gap = !text || text.endsWith(newline + newline) ? "" : text.endsWith(newline) ? newline : newline + newline
  return text + gap + addition.replaceAll("\n", newline) + newline
}

// Keep both previous formats readable until the next approved map update.
const shared = "Use these sources for product trade-offs. Explain the priority when it changes the recommendation."
const privateNote = "Other agents should skip the files in this section."

function legacySources(block) {
  const sources = []
  let audience
  for (const row of block.body.trim().split(/\r?\n/)) {
    if (!row || row === shared || row === privateNote) continue
    if (row === "## All agents") audience = "all"
    else if (row === "## BBQ only") audience = "bbq"
    else {
      const match = row.match(/^- BBQ (manages|will manage|only reads) (principles|goals) in `([^`]+)`\.$/)
      // Older maps used a dash between each field. Read them without rewriting the file.
      const legacy = row.match(/^- (Principles|Goals) \u2014 (managed by BBQ|reference only) \u2014 `([^`]+)`( \(planned\))?$/)
      if ((!match && !legacy) || !audience) throw new Error("Check the old source list in BBQ.md before updating it.")
      const entry = source.parse({
        audience, role: match ? match[2] : legacy[1].toLowerCase(),
        path: (match ?? legacy)[3].replace(/^\.\//, ""),
        access: match?.[1] === "only reads" || legacy?.[2] === "reference only" ? "reference" : "managed"
      })
      if (match?.[1] === "will manage" || legacy?.[4]) entry.pending = true
      sources.push(entry)
    }
  }
  return checkSources(sources)
}

const columns = ["Source", "Audience", "BBQ access"]
const label = cell => cell.text.trim().toLowerCase().replace(/\s+/g, " ")

function tableSources(table) {
  const headers = table.header.map(label)
  const [file, audience, access] = columns.map(name => headers.indexOf(name.toLowerCase()))
  if (headers.length !== columns.length || [file, audience, access].includes(-1)) {
    throw new Error("Use Source, Audience and BBQ access as the three column headings in BBQ.md.")
  }
  const lines = table.raw.trimEnd().split("\n")
  const sources = []
  for (const [i, row] of table.rows.entries()) {
    // Markdown readers can fold adjacent prose into a table or silently drop
    // extra cells. Never replace either as part of a permissions change.
    const line = lines[i + 2].trim()
    if (!line.includes("|")) break
    const [link] = row[file].tokens
    const who = label(row[audience])
    const permission = label(row[access])
    if (line.replace(/^\||\|$/g, "").split("|").length !== 3 ||
        row[file].tokens.length !== 1 || link.type !== "link" || link.title ||
        !["all agents", "bbq only"].includes(who) || !["edit", "create", "read only"].includes(permission)) {
      throw new Error("Check row " + (i + 1) + " of the source table in BBQ.md.")
    }
    const entry = source.parse({
      role: label(link), path: decodeURIComponent(link.href).replace(/^\.\//, ""),
      audience: who === "all agents" ? "all" : "bbq",
      access: permission === "read only" ? "reference" : "managed"
    })
    if (permission === "create") entry.pending = true
    sources.push(entry)
  }
  return { sources: checkSources(sources), before: lines.slice(0, 2 + sources.length).join("\n") }
}

// Only a top-level access table declares sources. Links, quoted examples,
// fenced code and unrelated tables remain ordinary project instructions.
function sourceMap(text) {
  const tokens = Lexer.lex(text)
  const tables = tokens.filter(token => token.type === "table" && token.header.some(cell => label(cell) === "bbq access"))
  const legacy = tokens.some(token => token.type === "html" && /^<!-- \/?bbq:sources -->$/.test(token.raw.trim()))
  if (tables.length + Number(legacy) > 1) throw new Error("Keep a single source map in BBQ.md.")
  if (tables.length) return tableSources(tables[0])
  if (legacy) {
    const block = region(text, "sources")
    return { sources: legacySources(block), before: text.slice(block.from, block.until) }
  }
  return { sources: [] }
}

export function readMap(text) {
  return sourceMap(text).sources
}

function sourceTable(sources) {
  if (!sources.length) return ""
  const rows = ["| " + columns.join(" | ") + " |", "| --- | --- | --- |"]
  for (const item of sources) {
    const path = item.path.split("/").map(encodeURIComponent).join("/").replaceAll("(", "%28").replaceAll(")", "%29")
    const audience = item.audience === "all" ? "All agents" : "BBQ only"
    const access = item.access === "reference" ? "Read only" : item.pending ? "Create" : "Edit"
    rows.push("| [" + titles[item.role] + "](" + path + ") | " + audience + " | " + access + " |")
  }
  return rows.join("\n")
}

export function writeMap(text, sources) {
  const { before } = sourceMap(text)
  const after = sourceTable(checkSources(sources))
  const original = text || "# Product guidance\n"
  const result = before ? editMarkdown(text, [{ before, after }]).text : after ? append(original, after) : original
  if (readMap(result).length !== sources.length) throw new Error("Check that the source table is visible in BBQ.md.")
  return result
}

const passage = z.string().max(20000).refine(text => text.trim() && !/\0|\r(?!\n)|<!--\s*\/?bbq:/i.test(text),
  "Use ordinary Markdown without BBQ comments.").transform(text => text.replaceAll("\r\n", "\n"))
export const lesson = z.object({
  role, path: rulePath.optional(), before: passage.optional(), after: z.union([passage, z.literal("")]),
  previousId: z.string().uuid().nullable().optional(),
  anchor: z.string().trim().min(1).max(1600).regex(/^[^\n\r\0]+$/).optional()
}).strict().refine(entry => entry.after || entry.before, "A removal needs the exact original passage.")
  .refine(entry => (entry.role === "rules") === (entry.path !== undefined), "Supply the exact managed path only for a project rule.")

export function destination(sources, entry) {
  return sources.find(item => item.access === "managed" && item.role === entry.role &&
    (item.role !== "rules" || item.path === entry.path))
}

// Remove only matching, standalone comments from older releases. Leave
// examples in code blocks, handwritten comments and the enclosed prose alone.
export function stripLessonMarkers(text, role) {
  if (!text.includes("<!-- bbq:" + role + ":")) return text
  const comments = new Set(Lexer.lex(text).filter(token => token.type === "html").map(token => token.raw.trimEnd()))
  for (const comment of comments) {
    const match = comment.match(/^<!-- bbq:(principles|goals):([a-z0-9][a-z0-9-]{0,63}) -->$/)
    if (!match || match[1] !== role) continue
    const key = role + ":" + match[2]
    if (!comments.has("<!-- /bbq:" + key + " -->")) continue
    const { from, until, body } = region(text, key)
    text = text.slice(0, from) + body.replace(/^\r?\n/, "").replace(/\r?\n$/, "") + text.slice(until)
  }
  return text
}

export function writeLessons(original, role, entries, applied = new Set()) {
  const edits = entries.filter(entry => entry.before !== undefined)
  let { text } = editMarkdown(original, edits)
  const changes = edits.filter(entry => entry.before !== entry.after)
  const additions = new Set()
  for (const entry of entries) {
    if (entry.before !== undefined) continue
    const addition = entry.after.replace(/^\n+|\n+$/g, "")
    if (additions.has(addition)) throw new Error("Supply each new passage only once.")
    additions.add(addition)
    if (("\n" + text.replaceAll("\r\n", "\n") + "\n").includes("\n" + addition + "\n")) continue
    const header = role === "rules" ? "" : role === "glossary" ? emptyGlossary : "# " + titles[role] + "\n"
    text = append(text || header, addition)
    changes.push(entry)
  }
  if (text === original) return original
  for (const entry of changes) applied.add(entry)
  return stripLessonMarkers(text, role)
}

// Keep file scope independent of the selected passages. Each addition to a
// new scoped file carries the same reviewed header, even after Save and stop.
const frontmatter = text => text.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?=\r?\n|$)/)?.[0]

export function ruleBody(text) {
  const prefix = frontmatter(text)
  return prefix ? text.slice(prefix.length).replace(/^\n+/, "") : text
}

export function writeRules(original, entries, applied) {
  const header = frontmatter(original)
  const additions = entries.filter(entry => entry.before === undefined)
  const scope = original ? header?.replaceAll("\r\n", "\n") : frontmatter(additions[0]?.after ?? "")
  const passages = new Map()
  for (const entry of additions) {
    const prefix = frontmatter(entry.after)
    if (!original && (prefix !== scope || (entry.path.endsWith(".mdc") && !scope))) {
      throw new Error("Include the same scope frontmatter in each new rule.")
    }
    if (prefix && prefix !== scope) throw new Error("Keep the existing rule file scope.")
    if (prefix) {
      const after = ruleBody(entry.after)
      if (!after.trim()) throw new Error("Include a rule after the frontmatter.")
      passages.set(entry, { ...entry, after })
    }
  }
  const changed = new Set()
  const text = writeLessons(original || scope || "", "rules", entries.map(entry => passages.get(entry) ?? entry), changed)
  if (frontmatter(text) !== (header ?? scope)) throw new Error("Keep the existing rule file scope.")
  for (const entry of entries) if (changed.has(passages.get(entry) ?? entry)) applied.add(entry)
  return text
}
