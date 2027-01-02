import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createPatch } from "diff"

function projectFiles(run) {
  const project = join(run, "project")
  const files = Object.create(null)
  const directories = []
  for (const item of readdirSync(project, { recursive: true, withFileTypes: true })) {
    const path = join(item.parentPath, item.name).slice(project.length + 1)
    if (item.isDirectory()) directories.push(path)
    else if (item.isFile()) files[path] = readFileSync(join(project, path), "utf8")
    else throw new Error("Unexpected project entry " + item.name)
  }
  return { files, directories }
}

function changes(previous, files) {
  for (const path of new Set([...Object.keys(previous), ...Object.keys(files)])) {
    const before = Object.hasOwn(previous, path) ? previous[path] : undefined
    const after = Object.hasOwn(files, path) ? files[path] : undefined
    if (after !== before) {
      console.log(createPatch(path, before ?? "", after ?? "",
        Object.hasOwn(previous, path) ? "previous" : "absent", Object.hasOwn(files, path) ? "current" : "absent"))
    }
  }
}

function readSession(run, session) {
  return JSON.parse(execFileSync(join(run, "bbq"), ["wait_for_answer"], { input: JSON.stringify({ session }) }))
}

function sessionEvidence(state, files) {
  const { session, skill, revision, done, stopped, answers, savedLessons, planPath, summary, existingPlan } = state
  return {
    session, skill, revision, done, stopped, saveLessonsOnStop: state.saveLessonsOnStop,
    interviewDiscarded: state.interviewDiscarded, wrapRequested: state.wrapRequested,
    current: state.current, queued: state.ahead, discarded: state.discarded, reconsider: state.reconsider,
    answers: answers.map(({ id, question, kind, text, why }) => ({ id, question, kind, text, why: kind === "yes" ? why : undefined })),
    staged: state.lessons, savedLessons, planPath, summary, planEdits: state.planEdits,
    setupWelcome: state.setupWelcome, setupDeferred: state.setupDeferred, setupReview: state.setupReview, feedback: state.feedback,
    planMatchesReview: planPath && files[planPath] === (existingPlan ? summary : summary + "\n")
  }
}

// Keep full snapshots outside the project. Later steps can edit the same file
// or resume the same session, so the final workspace alone isn't evidence.
export function recorder(run, read = session => readSession(run, session)) {
  const directory = join(run, "evidence")
  mkdirSync(directory)
  let number = 0
  return async (step, event, session, details) => {
    const project = projectFiles(run)
    const state = session && sessionEvidence(await read(session), project.files)
    if (session && state.session !== session) throw new Error("The evidence belongs to another interview.")
    if (state && (event === "complete" || event === "handoff") && !state.done && !state.stopped) {
      throw new Error("The interview is still open.")
    }
    const name = String(++number).padStart(4, "0") + ".json"
    writeFileSync(join(directory, name), JSON.stringify({ step, event, state, ...details, ...project }, null, 2), { flag: "wx" })
    return state
  }
}

function report(run) {
  const directory = join(run, "evidence")
  let previous
  for (const name of readdirSync(directory).sort()) {
    const current = JSON.parse(readFileSync(join(directory, name), "utf8"))
    const { step, event, state, action, files, directories } = current
    console.log(JSON.stringify({ name, step, event, action: action?.kind, session: state?.session,
      revision: state?.revision, done: state?.done, stopped: state?.stopped, directories }))
    if (previous) changes(previous, files)
    previous = files
  }
}

function inspect(run, option) {
  if (option === "--report") return report(run)
  const baseline = join(run, "data/previous.json")
  const advance = option === "--checkpoint"
  if ((option && !advance) || (!advance && !existsSync(baseline))) throw new Error("Start with inspect.mjs RUN --checkpoint")
  const { files, directories } = projectFiles(run)
  if (existsSync(baseline)) changes(JSON.parse(readFileSync(baseline, "utf8")), files)
  const guidance = Object.keys(files).filter(path => /(^|\/)(PRINCIPLES|GOALS|GLOSSARY)\.md$/.test(path))
    .map(path => ({ path, text: files[path] }))
  console.log(JSON.stringify({ files: Object.keys(files), directories, guidance }))
  const panel = join(run, "panel.session")
  if (existsSync(panel)) console.log(JSON.stringify(sessionEvidence(readSession(run, readFileSync(panel, "utf8").trim()), files)))
  if (advance) writeFileSync(baseline, JSON.stringify(files))
}

if (import.meta.main) inspect(...process.argv.slice(2))
