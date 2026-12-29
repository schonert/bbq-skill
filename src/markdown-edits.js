// Resolve every passage against the same snapshot. Text added by one edit
// must never become the target of another edit in the batch.
export function editMarkdown(original, edits) {
  const newline = original.match(/\r?\n/)?.[0] ?? "\n"
  const consistent = text => text.replace(/\r?\n/g, newline)
  const changes = edits.map(({ before, after }) => {
    if (!original.includes(before)) before = consistent(before)
    const start = original.indexOf(before)
    if (!before.trim() || start < 0 || original.indexOf(before, start + 1) >= 0) {
      throw new Error("Each before must match once in the original file. Include enough adjacent text to identify the change.")
    }
    return { start, before, after: consistent(after) }
  }).sort((a, b) => a.start - b.start)

  let offset = 0
  const parts = []
  for (const { start, before, after } of changes) {
    if (start < offset) throw new Error("Edits overlap. Use separate passages from the original file.")
    parts.push(original.slice(offset, start), after)
    offset = start + before.length
  }
  parts.push(original.slice(offset))
  return { text: parts.join(""), edits: changes.map(({ before, after }) => ({ before, after })) }
}
