import { createHash } from "node:crypto"
import { lstatSync, realpathSync } from "node:fs"
import { dirname, join } from "node:path"
import { z } from "zod"
import { readMarkdown, writeMarkdown } from "./markdown-files.js"
import { advisory, append, checkSources, ignore, instruction, lesson, lessonBody, readMap, source, writeLesson, writeMap } from "./guidance.js"
import { planPath } from "./plans.js"

const map = "BBQ.md"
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
  const { open, finish } = draft(directory)
  const file = open(map)
  const sources = readMap(file.text ?? "")
  const versions = [file.before]
  for (const item of sources) {
    const current = open(item.path)
    item.status = current.text !== undefined ? "present" : item.pending ? "planned" : "missing"
    if (item.access === "managed") versions.push(current.before)
  }
  const project = { directory, cwd: realpathSync(process.cwd()), version: digest(JSON.stringify(versions)) }
  return { root, project, hasLocalMap: file.text !== undefined, sources, open, finish }
}

export function project() {
  const { root, project, hasLocalMap, sources } = workspace()
  return { root, project, hasLocalMap, sources }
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
  excluded: z.array(planPath).max(32).default([]), lessons: z.array(lesson).max(32).default([]),
  linkAnswer: session.optional(), retain: z.array(session).optional()
}).strict()
// A review of the current guidance cannot propose files, links or lessons.
export const setupDraft = z.union([proposal, z.object({ ...stamp, findings, current: z.literal(true) }).strict()])
export const lessonDraft = z.object({
  ...stamp, lessons: z.array(z.object({ answerIds: z.array(session).min(1), entry: lesson }).strict()).max(32)
}).strict()

// Keep only file versions and the proposed changes in the private session.
// The panel gets the findings and source choices, never the source documents.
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
  return { open, finish }
}

function applyLessons(open, sources, entries) {
  const keys = new Set()
  const originals = []
  for (const entry of entries) {
    const key = entry.role + ":" + entry.key
    if (keys.has(key)) throw new Error("Supply one current version of " + key)
    keys.add(key)
    const target = sources.find(item => item.role === entry.role && item.access === "managed")
    if (!target) throw new Error("No managed destination for " + entry.role)
    const file = open(target.path)
    if (file.text === undefined && !target.pending) throw new Error("Restore the missing source " + target.path + " before writing.")
    originals.push(digest(lessonBody(file.text ?? "", entry)))
    file.text = writeLesson(file.text ?? "", entry)
    delete target.pending
  }
  return originals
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

function prepareSetup(state, input, context) {
  if (input.current) {
    if (!context.hasLocalMap) throw new Error("No local BBQ.md to review. Use bbq-setup to set up this project.")
    return {
      current: true, findings: input.findings,
      managed: context.sources.filter(item => item.access === "managed"),
      references: context.sources.filter(item => item.access === "reference"),
      excluded: []
    }
  }
  const { open } = context
  const { findings, excluded, linkAnswer, lessons } = input
  const sources = checkSources(input.sources)
  const previous = context.sources
  const review = { managed: [], references: [], excluded: [...excluded] }
  const ignored = new Set(excluded.map(path => path.toLowerCase()))
  if (ignored.has(map.toLowerCase()) || ignored.has(advisory)) throw new Error("The source map and advisory are reserved for setup.")
  for (const item of sources) {
    if (ignored.has(item.path.toLowerCase())) throw new Error("Excluded source " + item.path)
    const file = open(item.path)
    if (file.text === undefined) {
      if (item.access === "reference" || previous.some(old => old.path === item.path && !old.pending)) {
        throw new Error("Missing source " + item.path + ". Check it before continuing setup.")
      }
      item.pending = true
    }
  }
  applyLessons(open, sources, lessons)
  review.advisory = addAdvisory(open, sources)
  for (const item of sources) {
    const file = open(item.path)
    if (previous.some(old => sameSource(old, item) && old.pending === item.pending) && digest(file.text) === file.before) continue
    review[item.access === "managed" ? "managed" : "references"].push(item)
  }
  for (const old of previous) {
    if (!sources.some(item => item.path === old.path) && !excluded.includes(old.path)) review.excluded.push(old.path)
  }
  if (linkAnswer) {
    const answers = [...state.answers, ...(state.reconsider ?? []).filter(a => input.retain?.includes(a.id))]
    const approved = answers.filter(a => a.agentFile).at(-1)
    if (approved?.id !== linkAnswer || approved.kind !== "yes") throw new Error("Accept the separate agent instruction before adding it.")
    if (ignored.has(approved.agentFile.toLowerCase())) throw new Error("The approved instruction targets an excluded file.")
    const file = open(approved.agentFile)
    if (!file.text?.includes(instruction)) {
      file.text = append(file.text ?? "", instruction)
      review.instruction = { path: file.path, sentence: instruction }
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
  const originals = applyLessons(open, sources, items.map(item => item.entry))
  if (previous && originals.some((value, i) => value !== previous.originals[i] &&
    value !== digest(lessonBody(writeLesson("", items[i].entry), items[i].entry)))) {
    throw new Error("A teammate changed the same lesson. Reconcile the rule before saving it.")
  }
  if (pending.some(item => !item.pending)) main.text = writeMap(main.text, sources)
  if (pending.some(item => !item.pending && item.audience === "bbq")) addAdvisory(open, sources)
  const files = finish()
  return files && { files, items, originals }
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
    const setupReview = prepareSetup(state, input, context)
    return store.publish({ ...stamp, setupReview, setupBatch: context.finish(), retain: input.retain,
      summary: input.findings.join("\n") || "BBQ.md" })
  }
  for (const { answerIds } of input.lessons) {
    if (answerIds.some(id => !state.answers.some(a => a.id === id && a.kind !== "skip"))) {
      throw new Error("Use settled, current answer IDs for each lesson.")
    }
  }
  const stagedLessons = input.lessons.length ? prepareLessons(context, input.lessons) : null
  return store.publish({ ...stamp, stagedLessons })
}

function checkFile(directory, file) {
  const current = readMarkdown(directory, file.path)
  const version = digest(current?.markdown)
  if (version === file.after) return
  if (file.before !== version) throw new Error(file.path + " changed. Preserve the edit and recheck the unsaved guidance.")
  return current
}

export function saveGuidance(state, setup, recheckedVersion) {
  const { directory } = locate()
  assertWorkspace(state, directory)
  if (!setup && state.stopped && state.savedLessons && !state.lessons) return { saved: [] }
  const authorized = setup ? state.setup && state.done
    : ["bbq-a-plan-document", "bbq-with-docs"].includes(state.skill) && (state.done || (state.stopped && state.saveLessonsOnStop))
  if (!authorized) throw new Error("Guidance save has not been approved.")
  if (!setup && recheckedVersion && state.lessons) {
    const context = workspace()
    if (context.project.version !== recheckedVersion) throw new Error("Check the latest guidance before retrying.")
    const updated = prepareLessons(context, state.lessons.items, state.lessons)
    state.lessons.files = updated?.files ?? []
  }
  const files = setup ? state.setupBatch : state.lessons?.files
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
  state.project = project().project
  if (setup) {
    delete state.setupBatch
    const pending = state.setup.pending
    delete state.setup.pending
    return { saved, pending }
  }
  const byKey = new Map()
  for (const item of [...(state.savedLessons ?? []), ...state.lessons.items]) {
    byKey.set(item.entry.role + ":" + item.entry.key, item)
  }
  state.savedLessons = [...byKey.values()]
  delete state.lessons
  delete state.saveLessonsOnStop
  return { saved }
}
