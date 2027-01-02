import { createHash } from "node:crypto"
import { lstatSync, readdirSync, realpathSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { z } from "zod"
import { readMarkdown, writeMarkdown } from "./markdown-files.js"
import { advisory, append, checkSources, destination, emptyGlossary, ignore, instructionToAdd, lesson, readMap,
  ruleBody, ruleFolders, ruleNames, rulePath, source, stripLessonMarkers, writeLessons, writeMap, writeRules } from "./guidance.js"
import { markdownPath } from "./plans.js"
import { lessonFor, stageChanges } from "./guidance-selection.js"

const map = "BBQ.md"
const glossary = { role: "glossary", path: "GLOSSARY.md", audience: "all", access: "managed" }
const glossaryPaths = ["GLOSSARY-MAP.md", glossary.path, "docs/GLOSSARY.md"]
const digest = value => value === undefined ? null : createHash("sha256").update(value).digest("hex")
const present = path => lstatSync(path, { throwIfNoEntry: false })

function isCheckout(path) {
  const git = join(path, ".git")
  const entry = present(git)
  return entry?.isFile() || (entry?.isDirectory() && present(join(git, "HEAD"))?.isFile())
}

// Walk from the actual host directory. An enclosing BBQ.md outside a checkout
// or a nearer map never grants access to the rest of the machine.
function locate() {
  const cwd = realpathSync(process.cwd())
  let root = cwd
  while (!isCheckout(root)) {
    if (dirname(root) === root) return { root: cwd, directory: cwd }
    root = dirname(root)
  }
  let directory = cwd
  while (directory !== root && !present(join(directory, map))) directory = dirname(directory)
  return { root, directory }
}

// Interpret the same bytes we will use for drafting. A mapping change between
// discovery and staging must not redirect a write to a different source.
function workspace() {
  const { root, directory } = locate()
  const { open, finish, versions } = draft(directory)
  const file = open(map)
  const sources = readMap(file.text ?? "")
  const managed = [file.before]
  for (const item of sources) {
    const current = open(item.path)
    item.status = current.text !== undefined ? "present" : item.pending ? "planned" : "missing"
    if (item.access === "managed") managed.push(current.before)
  }
  const project = { directory, cwd: realpathSync(process.cwd()), version: digest(JSON.stringify(managed)) }
  return { root, project, hasLocalMap: file.text !== undefined, sources, open, finish, versions }
}

// Look up from the user's directory, stopping at the nearest BBQ.md or the
// checkout root. Keep paths relative to the same directory as declared sources.
function* glossaryCandidates({ cwd, directory }) {
  for (let folder = cwd; ; folder = dirname(folder)) {
    for (const name of glossaryPaths) yield relative(directory, join(folder, name)).replaceAll(sep, "/")
    if (folder === directory) return
  }
}

// Discover only project instructions on the working directory's ancestor
// chain and files inside their rule folders. Discovery grants no access.
function discoverRules({ project: { cwd, directory }, sources }) {
  const known = new Set(sources.map(item => item.path))
  const found = new Set()
  function collect(file) {
    const path = relative(directory, file).replaceAll(sep, "/")
    if (!known.has(path) && rulePath.safeParse(path).success) found.add(path)
  }
  function children(folder, suffix) {
    const items = readdirSync(folder, { withFileTypes: true })
    for (const item of items) {
      if (item.name.startsWith(".")) continue
      const file = join(folder, item.name)
      if (item.isDirectory()) children(file, suffix)
      else if (item.isFile() && item.name.endsWith(suffix)) collect(file)
    }
  }
  for (let folder = cwd; ; folder = dirname(folder)) {
    for (const name of [...ruleNames, ...Object.keys(ruleFolders)]) {
      try {
        const file = join(folder, name)
        if (dirname(file) !== folder && !present(dirname(file))?.isDirectory()) continue
        const entry = present(file)
        if (ruleFolders[name]) {
          if (entry?.isDirectory()) children(file, ruleFolders[name])
        } else if (entry?.isFile()) collect(file)
      } catch {
        // An unreadable optional folder must not block an interview.
      }
    }
    if (folder === directory) break
  }
  return [...found].sort()
}

// Keep the reading material local and separate from the project token and
// source permissions. Use the same snapshot as the version check.
function interviewContext(info) {
  const { project, sources, open } = info
  // Leave room for topic research. Never present a partial definition as complete.
  const context = []
  let remaining = 24000
  function include(path, metadata = {}) {
    const { text } = open(path)
    if (text === undefined) return false
    if (text.length > remaining) context.push({ path, ...metadata, readSeparately: true })
    else {
      context.push({ path, ...metadata, markdown: text })
      remaining -= text.length
    }
    return true
  }

  include(map)
  const glossaries = sources.filter(item => item.role === "glossary")
  for (const item of glossaries) include(item.path)
  if (!glossaries.length) {
    // Let the interviewer follow the relevant entries in a glossary map.
    // A linked or unreadable optional file must not block project discovery.
    for (const path of glossaryCandidates(project)) {
      try {
        if (include(path)) break
      } catch {
        context.push({ path, unavailable: true })
        break
      }
    }
  }
  for (const item of sources) if (item.role !== "glossary") include(item.path)
  for (const path of discoverRules(info)) {
    try {
      // Avoid reading every large, unmapped file into memory after the
      // context budget is spent. A UTF-8 character takes at most four bytes.
      if (present(join(project.directory, path))?.size > remaining * 4) context.push({ path, role: "rules", readSeparately: true })
      else include(path, { role: "rules" })
    } catch {
      context.push({ path, role: "rules", unavailable: true })
    }
  }
  return context
}

export function project(includeContext = false) {
  const info = workspace()
  const { root, project, hasLocalMap, sources } = info
  const result = { root, project, hasLocalMap, sources }
  if (includeContext) result.context = interviewContext(info)
  return result
}

function assertWorkspace(state, directory) {
  if (state.project?.directory !== directory || (state.project.cwd && state.project.cwd !== realpathSync(process.cwd()))) {
    throw new Error("Run from the original project and working directory.")
  }
}

const session = z.string().uuid()
const stamp = { session, revision: z.number().int().nonnegative(), recheckedVersion: z.string().optional() }
const finding = z.string().trim().min(1).max(500).regex(/^(?!#{1,6}\s|[-*] |<!--)[^\n\r`]+$/, "Summarize in plain language.")
const findings = z.array(finding).max(16)
const proposal = z.object({
  ...stamp, findings, sources: z.array(source).max(32),
  excluded: z.array(markdownPath).max(32).default([]), lessons: z.array(lesson).max(32).default([]),
  linkAnswer: session.optional(), retain: z.array(session).optional()
}).strict()
// A review of the current guidance cannot propose files, links or lessons.
export const setupDraft = z.union([proposal, z.object({ ...stamp, findings, current: z.literal(true) }).strict()])
export const lessonDraft = z.object({
  ...stamp, retain: z.array(session).optional(),
  lessons: z.array(z.object({ answerIds: z.array(session).min(1), entry: lesson }).strict()).max(32)
}).strict()

// Keep only file versions and the proposed changes in the private session.
// The panel gets findings, source choices and changed passages, never the file drafts.
function draft(directory) {
  const files = new Map()
  function open(path) {
    if (!files.has(path)) {
      const current = readMarkdown(directory, path)
      files.set(path, { path, before: digest(current?.markdown), text: current?.markdown })
    }
    return files.get(path)
  }
  function finish() {
    const changes = []
    for (const { path, before, text } of files.values()) {
      const after = digest(text)
      changes.push({ path, before, after, ...(before !== after && { text }) })
    }
    return changes.some(file => file.before !== file.after) ? changes : null
  }
  const versions = () => [...files.values()].map(({ path, before }) => ({ path, before }))
  return { open, finish, versions }
}

function applyLessons(open, sources, entries, previous) {
  // Only preview and replay passages that actually changed a file. A proposal
  // can include an addition that the destination already contains.
  const applied = new Set()
  for (const [target, changes] of Map.groupBy(entries, entry => destination(sources, entry))) {
    if (!target) throw new Error("No managed destination for " + (changes[0].path ?? changes[0].role))
    const file = open(target.path)
    if (file.text === undefined && !target.pending) throw new Error("Restore the missing source " + target.path + " before writing.")
    // A previous attempt may already have written this file. Otherwise the
    // exact original passages must still match, even on a rechecked retry.
    const saved = previous?.files.find(item => item.path === target.path)
    if (saved?.after !== file.before) {
      try {
        file.text = target.role === "rules" ? writeRules(file.text ?? "", changes, applied)
          : writeLessons(file.text ?? "", target.role, changes, applied)
      } catch (error) {
        throw new Error(target.path + " " + error.message, { cause: error })
      }
    }
    delete target.pending
  }
  return applied
}

function addAdvisory(open, sources) {
  if (!sources.some(item => item.audience === "bbq" && item.path.startsWith(".bbq/docs/") && open(item.path).text)) return
  const readme = open(advisory)
  if (readme.text?.includes(ignore)) return
  readme.text = append(readme.text ?? "", ignore)
  return advisory
}

function sameSource(a, b) {
  return ["path", "role", "access", "audience"].every(key => a[key] === b[key])
}

// Handwritten instructions in BBQ.md can predate the first setup. Existing
// sources and glossaries need an explicit choice of owner and path.
function setupSources(sources, context, ignored) {
  const { directory } = context.project
  const specified = sources.some(item => item.role === "glossary" || item.path.toLowerCase() === "glossary.md")
  if (!specified && !ignored.has("glossary.md")) {
    const shared = context.sources.some(item => sameSource(item, glossary))
    const fresh = !context.sources.length && !glossaryPaths.some(path => present(join(directory, path)))
    if (shared || fresh) sources = [...sources, { ...glossary }]
  }
  return checkSources(sources)
}

// The engine settles these same answers when it publishes the draft. A
// rejected edit must leave the interview and its pending corrections intact.
function draftAnswers(state, retain) {
  return [...state.answers, ...(state.reconsider ?? []).filter(answer => retain?.includes(answer.id))]
}

function prepareSetup(state, input, context) {
  if (input.current) {
    if (!context.hasLocalMap) throw new Error("No local BBQ.md to review. Use bbq-setup to set up this project.")
    const discoveredRules = discoverRules(context)
    return {
      current: true, findings: input.findings,
      ...(discoveredRules.length && { discoveredRules }),
      managed: context.sources.filter(item => item.access === "managed"),
      references: context.sources.filter(item => item.access === "reference"),
      excluded: []
    }
  }
  const { open } = context
  const { findings, excluded, linkAnswer, lessons } = input
  const previous = context.sources
  const review = { managed: [], references: [], excluded: [...excluded] }
  const ignored = new Set(excluded.map(path => path.toLowerCase()))
  if (ignored.has(map.toLowerCase()) || ignored.has(advisory)) throw new Error("The source map and advisory are reserved for setup.")
  const sources = structuredClone(input.sources)
  for (const item of sources) {
    if (ignored.has(item.path.toLowerCase())) throw new Error("Excluded source " + item.path)
    const file = open(item.path)
    if (file.text === undefined) {
      if (item.access === "reference" || previous.some(old => old.path === item.path && !old.pending)) {
        throw new Error("Missing source " + item.path + ". Check it before continuing setup.")
      }
      if (item.role === "glossary") file.text = emptyGlossary
      else item.pending = true
    }
  }
  for (const old of previous) {
    if (!sources.some(item => item.path === old.path) && !excluded.includes(old.path)) review.excluded.push(old.path)
  }
  // An optional instruction can now share a file with rule proposals.
  // Derive it from the original so unchecking a rule cannot change the text.
  if (linkAnswer) {
    const approved = draftAnswers(state, input.retain).filter(a => a.agentFile).at(-1)
    if (approved?.id !== linkAnswer || approved.kind !== "yes") throw new Error("Accept the separate agent instruction before adding it.")
    if (review.excluded.some(path => path.toLowerCase() === approved.agentFile.toLowerCase())) throw new Error("The approved instruction targets an excluded file.")
    const rules = sources.find(item => item.path === approved.agentFile)
    if (rules?.access === "reference") throw new Error("Leave the read-only rule file " + approved.agentFile + " unchanged.")
    const file = open(approved.agentFile)
    const shareGlossary = sources.some(item => item.role === "glossary" && item.path === glossary.path && item.audience === "all")
    const sentence = instructionToAdd(file.text, approved.text, shareGlossary)
    if (sentence) review.instruction = { path: file.path, sentence }
  }
  const applied = applyLessons(open, sources, lessons)
  if (applied.size) review.changes = lessons.filter(entry => applied.has(entry))
  review.advisory = addAdvisory(open, sources)
  if (review.instruction) {
    const { path, sentence } = review.instruction
    const file = open(path)
    file.text = append(file.text ?? "", sentence)
    const rules = sources.find(item => item.path === path)
    if (rules) delete rules.pending
  }
  for (const item of sources) {
    const file = open(item.path)
    if (previous.some(old => sameSource(old, item) && old.pending === item.pending) && digest(file.text) === file.before) continue
    if (item.access === "reference") review.references.push(item)
    else {
      const creating = file.before === null && !item.pending && ["glossary", "rules"].includes(item.role)
      review.managed.push(creating ? { ...item, creating: true } : item)
    }
  }
  const main = open(map)
  // A different order in the agent's answer is not a change to the map.
  const same = previous.length === sources.length && previous.every(old =>
    sources.some(item => sameSource(old, item) && old.pending === item.pending))
  if (!same || !context.hasLocalMap) main.text = writeMap(main.text ?? "", sources)
  return { ...review, findings }
}

function prepareLessons(context, items, previous) {
  const { open, finish } = context
  const main = open(map)
  if (previous && previous.files.find(file => file.path === map).before !== main.before) {
    throw new Error("The source map changed. Reconcile ownership before saving lessons.")
  }
  const sources = context.sources
  const pending = sources.filter(item => item.pending)
  const applied = applyLessons(open, sources, items.map(item => item.entry), previous)
  if (pending.some(item => !item.pending)) main.text = writeMap(main.text, sources)
  if (pending.some(item => !item.pending && item.audience === "bbq")) addAdvisory(open, sources)
  const files = finish()
  return files && { files, items: items.filter(item => applied.has(item.entry)) }
}

// Both operations are local. Only settled answers can back an automatic
// lesson. Replace the entire pending batch so a correction cannot linger.
export function prepareGuidance(store, input, setup) {
  const { session, revision } = input
  const state = store.read(session)
  if (state.revision !== revision || state.done || state.stopped) return { ...state, conflict: true }
  if (Boolean(state.setup) !== setup || !state.project) throw new Error("Use the original project and interview mode.")
  const context = workspace()
  const { directory, version } = context.project
  assertWorkspace(state, directory)
  if ((input.recheckedVersion ?? state.project.version) !== version) throw new Error("Project guidance changed. Read the latest sources before preparing changes.")
  const stamp = { session, revision, projectVersion:version }
  if (setup) {
    const sources = input.current ? [] : setupSources(input.sources, context, new Set(input.excluded.map(path => path.toLowerCase())))
    const setupReview = prepareSetup(state, { ...input, sources }, context)
    const guidance = stageChanges(state.guidance, (setupReview.changes ?? []).map(entry => ({ entry })), sources)
    if (guidance.cards.length) {
      // These approvals are independent of each individual change. Retain the
      // resolved source choices, including an automatically offered glossary.
      guidance.setup = { sources, excluded: input.excluded, linkAnswer: input.linkAnswer }
    }
    return store.publish({ ...stamp, setupReview, guidance, setupBatch: context.finish(), retain: input.retain,
      summary: input.findings.join("\n") || "BBQ.md" })
  }
  const answers = draftAnswers(state, input.retain)
  for (const { answerIds } of input.lessons) {
    if (answerIds.some(id => !answers.some(a => a.id === id && a.kind !== "skip"))) {
      throw new Error("Use settled, current answer IDs for each lesson.")
    }
  }
  const stagedLessons = input.lessons.length ? prepareLessons(context, input.lessons) : null
  const guidance = stageChanges(state.guidance, stagedLessons?.items ?? [], context.sources, answers)
  return store.publish({ ...stamp, stagedLessons, guidance, retain: input.retain })
}

// A session may have staged the complete file with an older build. Apply the
// same cleanup to that approved draft without touching unchanged references.
function plainDraft(file) {
  if (!file.text) return file
  const match = file.path.match(/^(?:(?:\.bbq\/)?docs\/)?(PRINCIPLES|GOALS)\.md$/)
  let text = file.text
  if (file.path === map && text.includes("<!-- bbq:sources -->")) text = writeMap(text, readMap(text))
  else if (match) text = stripLessonMarkers(text, match[1].toLowerCase())
  if (text === file.text) return file
  return { ...file, text, after: digest(text), legacyAfter: file.after }
}

function checkFile(directory, file) {
  const current = readMarkdown(directory, file.path)
  const version = digest(current?.markdown)
  if (version === file.after || version === file.legacyAfter) return
  if (file.before !== version) throw new Error(file.path + " changed. Preserve the edit and recheck the unsaved guidance.")
  return current
}

function assertApproval(state, setup) {
  const { directory } = locate()
  assertWorkspace(state, directory)
  const authorized = setup ? state.setup && state.done
    : !state.setup && state.project && (state.done || (state.stopped && state.saveLessonsOnStop))
  if (!authorized) throw new Error("Guidance save has not been approved.")
  return directory
}

// Persist the exact approved file versions before delivery. A retry can then
// distinguish a completed write from a different edit to the same file.
export function prepareDelivery(state, setup, recheckedVersion) {
  const guidance = state.guidance
  const recheck = !setup && recheckedVersion && state.lessons && !state.lessons.originals
  if (!guidance?.rebuild && !recheck) return false
  if (state.stopped && !state.saveLessonsOnStop && state.savedLessons) return false
  assertApproval(state, setup)
  if (guidance?.rebuild && !guidance.approved) throw new Error("Review guidance before saving.")
  if (!setup && !state.lessons.items.length) {
    state.lessons.files = []
  } else {
    const context = workspace()
    assertWorkspace(state, context.project.directory)
    if (recheck) {
      if (context.project.version !== recheckedVersion) throw new Error("Check the latest guidance before retrying.")
    } else {
      const versions = setup ? state.setupBatch : state.lessons.files
      for (const { path, before } of versions) {
        if (context.open(path).before !== before) throw new Error(path + " changed. Preserve the edit and recheck the unsaved guidance.")
      }
    }
    if (setup) {
      const lessons = guidance.cards.filter(card => guidance.approved.includes(card.id)).map(card => lessonFor(card).entry)
      prepareSetup(state, { ...guidance.setup, lessons }, context)
      state.setupBatch = context.finish() ?? []
    } else {
      const updated = prepareLessons(context, state.lessons.items, state.lessons)
      // A retry can find every selected passage already on disk. Keep the
      // verified snapshot for preflight and any remaining changes on resume.
      state.lessons.files = updated?.files ?? context.versions().map(file => ({ ...file, after: file.before }))
    }
  }
  if (guidance) delete guidance.rebuild
  return true
}

export function saveGuidance(state, setup) {
  if (!setup && state.stopped && !state.saveLessonsOnStop && state.savedLessons) return { saved: [] }
  const directory = assertApproval(state, setup)
  if (state.guidance?.rebuild) throw new Error("Prepare the approved guidance before delivery.")
  const files = (setup ? state.setupBatch : state.lessons?.files)?.map(plainDraft)
  if (!files) {
    if (!setup || !state.setup.pending) return { saved: [] }
    const pending = state.setup.pending
    delete state.setup.pending
    return { saved: [], pending }
  }
  // Check every file before changing any. Publish the map last, after its
  // destinations exist. A retry skips files matching their intended version.
  for (const file of files) checkFile(directory, file)
  const saved = []
  try {
    for (const file of files.toSorted((a, b) => Number(a.path === map) - Number(b.path === map))) {
      const current = checkFile(directory, file)
      if (current === undefined) continue
      writeMarkdown(directory, file.path, current, file.text, file.path + " changed during save.")
      saved.push(file.path)
    }
  } catch (error) {
    if (saved.length) throw new Error("Saved " + saved.join(", ") + ". " + error.message)
    throw error
  }
  const guidance = state.guidance
  const skipped = guidance?.cards.filter(card => !card.saved && !card.selected).length
  const result = { saved, ...(skipped && { skipped }) }
  if (guidance?.approved) {
    for (const card of guidance.cards) if (guidance.approved.includes(card.id)) card.saved = true
    delete guidance.approved
  }
  const current = files.length ? workspace() : null
  if (current) state.project = current.project
  if (setup) {
    delete state.setupBatch
    delete state.guidance
    const pending = state.setup.pending
    delete state.setup.pending
    return { ...result, pending }
  }
  if (!state.lessons.items.length) {
    delete state.lessons
    return result
  }
  // On resume keep receipts for earlier, still-current decisions. A corrected
  // answer or a replaced passage must not survive as a second saved rule.
  const latest = state.lessons.items
  const prior = (state.savedLessons ?? []).filter(({ entry, answerIds }) => {
    if (!answerIds.every(id => state.answers.some(answer => answer.id === id))) return false
    const target = current && destination(current.sources, entry)
    if (!target || !entry.after) return false
    const text = current.open(target.path).text?.replaceAll("\r\n", "\n")
    return text?.includes(entry.after) && !latest.some(({ entry: change }) =>
      change.role === entry.role && change.path === entry.path && (change.before?.includes(entry.after) || change.after === entry.after))
  })
  const retained = latest.filter(({ entry }) => entry.after !== "")
    .map(({ answerIds, entry: { before, anchor, ...entry } }) => {
      // The scope belongs to the file. Track the passage independently so
      // later saves in the same file can still identify this decision.
      if (entry.role === "rules" && before === undefined) entry.after = ruleBody(entry.after)
      return { answerIds, entry }
    })
  state.savedLessons = [...prior, ...retained]
  if (state.stopped && skipped) {
    state.lessons = { items: guidance.cards.filter(card => !card.saved).map(lessonFor), files: current.versions() }
    guidance.rebuild = true
  } else delete state.lessons
  delete state.saveLessonsOnStop
  return result
}
