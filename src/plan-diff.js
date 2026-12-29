import { diffArrays } from "diff"

// Edits can include neighboring decisions to identify a passage uniquely.
// Split at unchanged lines, including any between two changes in one edit.
export function changedLines({ before, after }) {
  const oldLines = before.split(/\r?\n/)
  const newLines = after ? after.split(/\r?\n/) : []
  if (!after && oldLines.at(-1) === "") oldLines.pop()

  // Bound the comparison for large rewrites. Always show the full replacement
  // when the edit is too large for a detailed comparison.
  const changes = diffArrays(oldLines, newLines, { maxEditLength: 512 })
  if (!changes) return [{ removed: oldLines, added: newLines }]
  const groups = []
  let group
  for (const { added, removed, value } of changes) {
    if (!added && !removed) {
      group = null
      continue
    }
    if (!group) {
      group = { removed: [], added: [] }
      groups.push(group)
    }
    group[added ? "added" : "removed"] = value
  }
  return groups
}

// Keep punctuation, spacing and compound characters intact in both copies.
const segmenter = Intl.Segmenter && new Intl.Segmenter(undefined, { granularity: "word" })
export function changedWords(before, after) {
  if (!segmenter || !before || !after) return
  const words = text => Array.from(segmenter.segment(text), part => part.segment)
  const parts = diffArrays(words(before), words(after), { maxEditLength: 128 })
  // A shared bullet or punctuation alone doesn't make two sentences alike.
  if (!parts?.some(part => !part.added && !part.removed && part.value.some(word => /[\p{L}\p{N}]/u.test(word)))) return

  // Treat adjacent replacements separated by spaces as one phrase.
  const runs = []
  let change
  for (const { added, removed, value } of parts) {
    const text = value.join("")
    if (!added && !removed && text.trim()) {
      change = null
      runs.push(text)
      continue
    }
    if (!change) {
      change = { removed: "", added: "" }
      runs.push(change)
    }
    if (!added) change.removed += text
    if (!removed) change.added += text
  }
  return runs
}
