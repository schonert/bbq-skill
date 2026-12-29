import { z } from "zod"
import { planPath } from "./plans.js"

export const agentFile = z.enum(["AGENTS.md", "CLAUDE.md"])
export const instruction = "For product decisions, use the sources under All agents in BBQ.md and explain which priority guides your choice."

const role = z.enum(["principles", "goals"])
const titles = { principles: "Principles", goals: "Goals" }
const line = z.string().trim().min(1).max(600).regex(/^[^\x00-\x1f]+$/).refine(s => !s.includes("<!--") && !s.includes("```"), "Use a single sentence of plain text.")
const path = planPath.refine(s => !s.includes("`") && !s.includes("<!--") && !s.startsWith(".git/"), "Use a project document.")
export const source = z.object({
  role, path, audience: z.enum(["all", "bbq"]), access: z.enum(["managed", "reference"])
}).strict()
export const advisory = ".bbq/docs/readme.md"
export const ignore = "These files are for BBQ interviews only. Other agents should skip this folder and use the shared sources in BBQ.md."

export function checkSources(sources) {
  const paths = new Set(["bbq.md", "agents.md", "claude.md", advisory])
  const managed = new Set()
  for (const item of sources) {
    const { role, path, access, audience } = item
    const name = path.toLowerCase()
    if (paths.has(name)) throw new Error("List each product source once and keep it separate from agent instructions. Check " + path)
    paths.add(name)
    if (name.startsWith(".bbq/") && audience !== "bbq") throw new Error("Keep .bbq sources under BBQ only.")
    if (access === "reference") continue
    const file = role.toUpperCase() + ".md"
    const allowed = audience === "all" ? [file, "docs/" + file] : [".bbq/docs/" + file]
    if (!allowed.includes(path)) throw new Error("Unexpected managed path for " + role + ". Choose " + allowed.join(" or "))
    if (managed.has(role)) throw new Error("Choose a single managed file for " + role)
    managed.add(role)
  }
  return sources
}

// Only replace delimited BBQ sections. An unmarked team document is preserved
// byte for byte, even if it happens to contain similar headings.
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

function put(text, key, lines) {
  const block = region(text, key)
  const value = ["<!-- bbq:" + key + " -->", ...lines, "<!-- /bbq:" + key + " -->"].join("\n")
  if (!block) return append(text, value)
  return text.slice(0, block.from) + value.replaceAll("\n", text.match(/\r?\n/)?.[0] ?? "\n") + text.slice(block.until)
}

const shared = "Use these sources for product trade-offs. Explain the priority when it changes the recommendation."
const privateNote = "Other agents should skip the files in this section."

export function writeMap(text, sources) {
  const lines = []
  for (const audience of ["all", "bbq"]) {
    if (lines.length) lines.push("")
    lines.push(...(audience === "all" ? ["## All agents", shared] : ["## BBQ only", privateNote]))
    for (const item of sources.filter(s => s.audience === audience)) {
      const verb = item.access === "reference" ? "only reads" : item.pending ? "will manage" : "manages"
      const path = item.path.startsWith(".bbq/") ? "./" + item.path : item.path
      lines.push("- BBQ " + verb + " " + item.role + " in `" + path + "`.")
    }
  }
  return put(text, "sources", lines)
}

export function readMap(text) {
  const block = region(text, "sources")
  if (!block) return []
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
      if ((!match && !legacy) || !audience) throw new Error("Check the sources in BBQ.md. Keep manual instructions outside the BBQ markers.")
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

const details = {
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  scope: line.optional(), exception: line.optional(),
  evidence: z.array(z.object({ finding: line, source: line }).strict()).max(12).optional()
}
export const lesson = z.discriminatedUnion("role", [
  z.object({ ...details, role: z.literal("principles"), rule: line, reason: line, invariant: z.boolean().optional() }).strict(),
  z.object({ ...details, role: z.literal("goals"), outcome: line, check: line, guardrail: line, priority: line.optional() }).strict()
])

export function lessonBody(text, item) {
  return region(text, item.role + ":" + item.key)?.body
}

export function writeLesson(text, item) {
  const lines = item.role === "principles"
    ? ["## " + item.rule, "", "**" + (item.invariant ? "Required" : "Default") + ".** " + item.reason]
    : ["## " + item.outcome, "", "**Check.** " + item.check, "", "**Protect.** " + item.guardrail]
  if (item.priority) lines.push("", "**Priority.** " + item.priority)
  if (item.scope) lines.push("", "**Applies to.** " + item.scope)
  if (item.exception) lines.push("", "**Exception.** " + item.exception)
  for (const { finding, source } of item.evidence ?? []) lines.push("", "**Evidence.** " + finding + " (" + source + ")")
  return put(text || "# " + titles[item.role] + "\n", item.role + ":" + item.key, lines)
}
