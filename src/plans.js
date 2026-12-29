import { Lexer } from "marked"
import { z } from "zod"
import { locales } from "./locales.js"

export const planPath = z.string().trim().min(1).max(512).regex(/\.md$/i)
  .refine(path => !/[\\:\x00-\x1f]/.test(path) && path.split("/").every(part => part && part !== "." && part !== ".."),
    "Use a relative Markdown file path with forward slashes inside the working directory")

// Match the headings the panel actually renders. A sample plan inside a code
// fence or a quote must not satisfy the requirement for the document itself.
const decisionHeadings = new Set(Object.values(locales).map(copy => copy.planDecisions.toLowerCase()))
function hasDecisionBullets(summary) {
  let inside = false
  let found = false
  for (const token of Lexer.lex(summary)) {
    if (token.type === "heading" && token.depth <= 2) {
      const title = token.text.trim().toLowerCase()
      inside = token.depth === 2 && (decisionHeadings.has(title) || title.endsWith(" (decisions)"))
    }
    if (!inside || token.type === "heading" || token.type === "space") continue
    if (token.type !== "list" || token.ordered) return false
    for (const item of token.items) {
      // Marked includes trailing blank lines in raw when bullets are spaced apart.
      if (!item.text.trim() || item.raw.trimEnd().includes("\n")) return false
      if (!item.tokens.some(part => part.type === "text" || part.type === "paragraph")) return false
      found = true
    }
  }
  return found
}

export const maxPlanLength = 50000
const markdown = z.string().max(maxPlanLength).refine(value => value.trim() && !value.includes("\0"), "Expected a non-empty Markdown document")
export const existingPlan = z.object({ path: planPath, markdown }).strict()
  .describe("Only when revising an existing plan. Give its relative path and exact original text including whitespace. The local start_interview --plan PATH command captures both directly.")
export const planEdits = z.array(z.object({
  before: z.string().min(1).max(maxPlanLength).describe("Exact text occurring once in the original file. Include just enough context to identify it."),
  after: z.string().max(maxPlanLength).describe("Replacement text. Keep the anchor to insert alongside it, or use an empty string to remove it.")
}).strict()).min(1).describe("For an existing plan only, supply the complete set of focused, non-overlapping edits against the original on every review. Leave unchanged decisions out.")

// All locations refer to the same snapshot. Replacement text from one edit
// can never become the target of another edit.
function editPlan(original, edits) {
  const newline = original.match(/\r?\n/)?.[0] ?? "\n"
  const consistent = text => text.replace(/\r?\n/g, newline)
  const changes = edits.map(({ before, after }) => {
    if (!original.includes(before)) before = consistent(before)
    const start = original.indexOf(before)
    if (!before.trim() || start < 0 || original.indexOf(before, start + 1) >= 0) {
      throw new Error("Each before must match once in the original plan. Include enough adjacent text to identify the change.")
    }
    if (before.trim() === original.trim()) throw new Error("Send focused edits instead of replacing the entire plan.")
    after = consistent(after)
    if (before === after) throw new Error("Omit unchanged text from planEdits.")
    return { start, before, after }
  }).sort((a, b) => a.start - b.start)

  let offset = 0
  let summary = ""
  for (const { start, before, after } of changes) {
    if (start < offset) throw new Error("Plan edits overlap. Use separate, non-overlapping passages from the original plan.")
    summary += original.slice(offset, start) + after
    if (summary.length > maxPlanLength) throw new Error("The edited plan is too long.")
    offset = start + before.length
  }
  summary = markdown.parse(summary + original.slice(offset))
  if (summary === original) throw new Error("The plan has no changes.")
  return { summary, planEdits: changes.map(({ before, after }) => ({ before, after })) }
}

export function preparePlanReview(existing, { planPath, summary, planEdits }) {
  let draft = { summary }
  if (existing) {
    if (planPath !== existing.path) throw new Error("Review the original plan path " + existing.path)
    if (summary !== undefined || !planEdits?.length) throw new Error("For an existing plan send planEdits against the original file and omit summary.")
    draft = editPlan(existing.markdown, planEdits)
  } else if (planEdits) {
    throw new Error("Use planEdits only for an interview started with an existing plan.")
  }
  // An older plan may use prose or its own headings. Updating one passage
  // should not force the interviewer to reformat unrelated decisions.
  if (!hasDecisionBullets(draft.summary) && (!existing || hasDecisionBullets(existing.markdown))) {
    throw new Error("Under ## Decisions use only single-line Markdown bullets and optional subheadings. Give each confirmed choice, explicit exclusion and open question its own '- ' bullet. For other languages use a translated panel heading or append (Decisions) to the heading.")
  }
  return { planPath, ...draft }
}
