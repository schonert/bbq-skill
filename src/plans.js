import { Lexer } from "marked"
import { z } from "zod"
import { locales } from "./locales.js"
import { editMarkdown } from "./markdown-edits.js"

export const markdownPath = z.string().trim().min(1).max(512).regex(/\.mdc?$/i)
  .refine(path => !/[\\:\x00-\x1f]/.test(path) && path.split("/").every(part => part && part !== "." && part !== ".."),
    "Use a relative Markdown file path with forward slashes inside the working directory")
export const planPath = markdownPath.regex(/\.md$/i)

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

function editPlan(original, edits) {
  const { text, edits: planEdits } = editMarkdown(original, edits)
  for (const { before, after } of planEdits) {
    if (before.trim() === original.trim()) throw new Error("Send focused edits instead of replacing the entire plan.")
    if (before === after) throw new Error("Omit unchanged text from planEdits.")
  }
  if (text.length > maxPlanLength) throw new Error("The edited plan is too long.")
  const summary = markdown.parse(text)
  if (summary === original) throw new Error("The plan has no changes.")
  return { summary, planEdits }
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
