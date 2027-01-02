import { destination } from "./guidance.js"

// A decision may support several independent changes, even in one file.
// Each managed rule file has its own choice. Never use the display position,
// wording of the supporting answer, or the anchor as a selection key.
export function previousChanges(guidance) {
  return guidance ? [...guidance.cards, ...guidance.previous].filter(card => !card.saved) : []
}

export function retireGuidance(state) {
  const previous = previousChanges(state.guidance)
  if (previous.length) state.guidance = { cards: [], previous }
  else delete state.guidance
}

export function stageChanges(previous, items, sources, answers) {
  const prior = previousChanges(previous)
  const used = new Set()
  const cards = items.map(({ entry, answerIds }) => {
    const { role, before, after, previousId } = entry
    const path = destination(sources, entry)?.path
    const candidates = prior.filter(card => card.path === path && card.role === role && card.before === before)
    const match = candidates.find(card => card.after === after) ??
      (before !== undefined && candidates.length === 1 ? candidates[0] : undefined)
    const existing = previousId ? candidates.find(card => card.id === previousId) : match
    const unrelated = previousId && existing?.answerIds?.some(id => answers.some(answer => answer.id === id)) &&
      !existing.answerIds.some(id => answerIds.includes(id))
    if (previousId && (!existing || (match && match !== existing) || unrelated)) {
      throw new Error("Use the previousId of the same pending guidance change in this interview.")
    }
    if (existing && used.has(existing.id)) throw new Error("Use each previous guidance change only once.")
    if (existing) used.add(existing.id)
    delete entry.previousId
    return {
      ...entry, path, ...(answerIds && { answerIds }), id: existing?.id ?? crypto.randomUUID(),
      selected: existing?.selected ?? true, saved: false, needsMatch: !existing && previousId === undefined
    }
  })
  // Resolve exact matches first, regardless of the ordering of a replacement
  // batch. A reworded addition has no original passage to identify it.
  const remaining = prior.filter(card => !used.has(card.id) && !card.selected)
  for (const card of cards) {
    if (card.needsMatch && card.before === undefined && remaining.some(old =>
      old.before === undefined && old.role === card.role && old.path === card.path)) {
      throw new Error("An unchecked addition may have been reworded. Supply its previousId or use previousId: null for a genuinely new addition.")
    }
    delete card.needsMatch
  }
  return { cards, previous: remaining }
}

// Earlier interviews recorded changed passages and whole-file drafts, but
// no selection IDs. Upgrade only unapproved, unambiguous managed drafts.
// Setup also needs the original access choices, which older drafts lack.
export function restoreGuidance(state) {
  const { lessons } = state
  if (state.guidance || state.setup || state.done || state.saveLessonsOnStop || !lessons?.items.length ||
      lessons.originals || !lessons.files?.some(file => file.path === "BBQ.md")) return
  const sources = []
  for (const { entry } of lessons.items) {
    if (typeof entry?.after !== "string" || entry.before === entry.after) return
    const name = entry.role.toUpperCase() + ".md"
    const targets = lessons.files.filter(file => file.text !== undefined &&
      [name, "docs/" + name, ".bbq/docs/" + name].includes(file.path))
    if (targets.length !== 1) return
    sources.push({ role: entry.role, access: "managed", path: targets[0].path })
  }
  state.guidance = stageChanges(null, lessons.items, sources, state.answers)
}

// Missing principles, goals and rules stay planned until a selected entry creates
// the file. The approved glossary and the source permissions are independent.
export function reviewSources(state, review) {
  const { setup, cards } = state.guidance
  const pending = item => item.role !== "glossary" && item.path !== review.instruction?.path &&
    state.setupBatch.some(file => file.path === item.path && file.before === null) &&
    !cards.some(card => card.path === item.path && card.selected)
  review.managed = review.managed.map(item => {
    if (!pending(item)) return item
    const { creating, ...planned } = item
    return { ...planned, pending: true }
  })
  if (review.advisory && !setup.sources.some(item =>
    item.audience === "bbq" && item.path.startsWith(".bbq/docs/") && !pending(item))) delete review.advisory
  return review
}

export function visibleChanges(cards) {
  return cards.map(({ path, ...change }) => change.role === "rules" ? { ...change, path } : change)
}

export function lessonFor({ id, selected, saved, path, answerIds, ...entry }) {
  if (entry.role === "rules") entry.path = path
  return { answerIds, entry }
}

export function selectGuidance(state, selected) {
  const pending = state.guidance?.cards.filter(card => !card.saved)
  if (!state.summary || !pending?.length || !Array.isArray(selected)) return false
  const ids = new Set(selected)
  if (ids.size !== selected.length || selected.some(id => !pending.some(card => card.id === id))) return false
  state.reviewRevision ??= state.revision
  for (const card of pending) card.selected = ids.has(card.id)
  return true
}

// Freeze the approved entries in the same revision as Confirm or Save and
// stop. Drop any draft containing excluded text before the CLI can use it.
export function approveGuidance(state, stop = false) {
  const pending = state.guidance?.cards.filter(card => !card.saved)
  if (!pending?.length) return !stop || Boolean(state.lessons)
  const selected = pending.filter(card => card.selected)
  if (stop && !selected.length) return false
  state.guidance.approved = selected.map(card => card.id)
  if (!state.setup) state.lessons.items = selected.map(lessonFor)
  if (selected.length !== pending.length) {
    const files = state.setup ? state.setupBatch : state.lessons.files
    const versions = files.map(({ path, before }) => ({ path, before }))
    if (state.setup) state.setupBatch = versions
    else state.lessons.files = versions
    state.guidance.rebuild = true
  }
  return true
}
