import { resolve } from "node:path"
import { createInterface } from "node:readline"
import { z } from "zod"
import { scenario } from "./scenario.mjs"
import { connect } from "./session.mjs"

// Accept choices, never a caller-supplied session, card ID, revision or tool name.
const submission = z.object({
  kind: z.string(), text: z.string().trim().min(1).optional(), index: z.int().nonnegative().optional(),
  selected: z.array(z.int().positive()).max(32).optional(),
  answer: z.int().positive().optional(), wait: z.boolean().default(true)
}).strict()

function actions(card) {
  if (!card) return []
  if (card.purpose === "closing") return ["wrap_up", "continue"]
  if (card.purpose === "topic") return ["choice", "other", "back_to_closing"]
  const kinds = card.discussion ? (card.choices ? ["choice"] : []) : (card.yesNo ? ["yes", "no"] : ["yes"])
  return [...kinds, "other", "skip"]
}

function controls(panel) {
  if (panel.done || panel.stopped) return []
  if (panel.setupWelcome) return ["start_setup", "setup_later"]
  const kinds = panel.summary ? ["confirm", "feedback"] : actions(panel.current)
  const pending = panel.guidanceChanges?.filter(change => change.id && !change.saved)
  if (pending?.length) kinds.push("select_guidance")
  if (panel.canSaveLessons && (!pending?.length || pending.some(change => change.selected))) kinds.push("save_and_stop")
  return [...kinds, "stop"]
}

function history(panel) {
  if (!panel) throw new Error("Read the panel before opening history.")
  return panel.answers.map(({ id, ...card }, index) => ({ answer: index + 1, ...card }))
}

// Only return user-facing panel content. The full queue and staged lessons
// belong to the recorder, even when the runner waits for a new revision.
function view(panel) {
  const { title, current, setupReview, summary, planPath, planEdits, conflict, done, stopped } = panel
  if (panel.interviewDiscarded) return { stopped, interviewDiscarded: true }
  if (stopped) return { stopped, resume: (panel.host?.sign ?? "") + panel.skill + " resume " + panel.session }
  if (done) return { done, continueAfterSetup: panel.continueAfterSetup, setupDeferred: panel.setupDeferred }
  if (panel.setupWelcome) return { title, setupWelcome: true, actions: controls(panel) }
  const { id, ...card } = current ?? {}
  const guidanceChanges = panel.guidanceChanges?.map(({ id, answerIds, ...change }, index) =>
    ({ number: index + 1, ...change }))
  return {
    title, history: panel.answers.length, current: current && card, setupReview, summary, planPath, planEdits, guidanceChanges,
    waiting: (!current && !summary) || undefined, conflict: conflict || undefined, actions: controls(panel)
  }
}

function actionFor(panel, { kind, answer, index, text, selected }) {
  const editing = answer !== undefined
  const card = editing ? panel.answers[answer - 1] : panel.current
  const available = editing ? actions(card) : controls(panel)
  if (panel.done || panel.stopped || !available.includes(kind) ||
      (editing && (kind === "skip" || panel.discussion || panel.current?.discussion))) {
    throw new Error("Action unavailable. Read the panel or history again.")
  }
  if ((kind === "other" || kind === "feedback") !== (text !== undefined)) throw new Error("Check the reply text.")
  if ((kind === "select_guidance") !== (selected !== undefined)) throw new Error("Choose the guidance changes to save.")
  if (selected) {
    const changes = selected.map(number => panel.guidanceChanges[number - 1])
    if (new Set(selected).size !== selected.length || changes.some(change => !change?.id || change.saved)) {
      throw new Error("Choose each pending guidance change once by its number.")
    }
    return { kind, revision: panel.revision, selected: changes.map(change => change.id) }
  }
  if ((kind === "choice") !== (index !== undefined) || (kind === "choice" && !card.choices[index])) {
    throw new Error("Choose a listed option by its zero-based index.")
  }
  if (kind === "stop") return { kind }
  if (["start_setup", "setup_later", "confirm", "feedback", "save_and_stop"].includes(kind)) {
    return { kind, revision: panel.revision, ...(text && { text }) }
  }
  if (editing && kind === card.kind && kind !== "other" && (kind !== "choice" || card.choices[index] === card.text)) {
    throw new Error("This answer is unchanged.")
  }
  const action = { kind, id: card.id }
  if (kind === "choice") action.index = index
  if (kind === "other") action.text = text
  if (kind === "no" || kind === "continue") action.language = panel.language ?? "en"
  return action
}

export async function panelRun(run) {
  const { call, close } = await connect(run)
  let session, panel, before

  function update(result) {
    if (result.session !== session) throw new Error("The panel belongs to another interview.")
    panel = result
    return view(panel)
  }

  async function read() {
    if (!session) throw new Error("Open a panel first.")
    return update(await call("read_panel", { session }))
  }

  async function show(id, capture) {
    const shown = await call("show_interview", { session: id })
    if (shown.session !== id) throw new Error("Could not open the requested interview.")
    session = id
    before = capture
    return read()
  }

  function hide() {
    session = panel = before = undefined
  }

  // A prepared card comes back in the submission itself. Otherwise wait in
  // BBQ and read the panel again without forwarding the interviewer's state.
  async function wait() {
    while (!panel.setupWelcome && !panel.current && !panel.summary && !panel.stopped && !panel.done && !panel.conflict) {
      const result = await call("wait_for_answer", { session, after: panel.revision })
      await read()
      if (result.unchanged || result.disconnected || result.unopened) break
    }
    return view(panel)
  }

  async function act(input) {
    if (!panel) throw new Error("Read the panel before submitting an answer.")
    const request = submission.parse(input)
    const action = actionFor(panel, request)
    const visible = view(panel)
    if (request.answer) visible.editing = history(panel)[request.answer - 1]
    await before(action, visible)
    // An interrupted tool call might already have applied. Require a read
    // before another action and never retry a submission on a new card.
    panel = undefined
    const result = update(await call("interview_panel", { session, action }))
    return request.wait ? wait() : result
  }

  try {
    const steps = scenario(run, { show, hide, read: session => call("wait_for_answer", { session }) })
    return {
      ...steps, read, act, close, history: () => history(panel),
      async wait() {
        await read()
        return wait()
      }
    }
  } catch (error) {
    await close()
    throw error
  }
}

if (import.meta.main) {
  const runner = await panelRun(resolve(process.argv[2]))
  const lines = createInterface({ input: process.stdin, terminal: false })
  try {
    console.log(JSON.stringify(await runner.next()))
    for await (const line of lines) {
      const command = line.trim()
      if (!command) continue
      if (command === ".exit") break
      try {
        const result = ["next", "open", "read", "history", "wait"].includes(command)
          ? await runner[command]()
          : await runner.act(command.startsWith("{") ? JSON.parse(command) : { kind: command })
        console.log(JSON.stringify(result))
        if (result === "Run complete") break
      } catch (error) {
        console.log(JSON.stringify({ error: error.message }))
      }
    }
  } finally {
    lines.close()
    await runner.close()
  }
}
