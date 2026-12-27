import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { setTimeout as sleep } from "node:timers/promises"
import { z } from "zod"
import { command } from "./host.js"
import { languages, locales } from "./locales.js"

const text = z.string().trim().min(1)
const question = z.object({
  question: text.max(1600).describe("One short, self-contained decision question. Put background in context."),
  context: text.max(1600).optional().describe("Brief scenario or constraints shown below the question, if needed."),
  recommendation: text.max(1600).describe(
    "Lead with the decision in the user's language. Prefer Yes, No or Depends when they fit. Use other wording when clearer. " +
    "State any condition up front. Give a short, standalone answer to this question alone. The button saves it verbatim. " +
    "Omit settled decisions and give each independent choice its own card."
  ),
  why: text.max(2400).optional().describe("Explain the main reason or trade-off for this answer without introducing another decision.")
}).strict()
const session = z.string().uuid()
const revision = z.number().int().nonnegative()
const skill = z.enum(["bbq", "bbq-with-docs"]).describe("The skill invoked by the user. Only bbq-with-docs includes documentation edits.")
const language = z.enum(languages).optional().describe(
  "Panel language. Choose the user's language when available. Omit to use the host or browser on start, or keep the saved choice on resume."
)
const branch = z.array(question).min(1).max(6).describe(
  "Ordered path. Each question must apply if the user accepts every earlier recommendation. Stop before any uncertain step."
)
const choices = minimum => z.array(text.max(100)).min(minimum).max(3)
  .refine(labels => new Set(labels.map(label => label.toLowerCase())).size === labels.length, "Use distinct choices")

export const start = z.object({
  skill: skill.optional(), language, title: text.max(160), questions: branch
}).strict()
export const plan = z.object({
  session, revision,
  questions: z.array(question).max(6).describe("Supply up to five follow-ups assuming the user accepts every earlier recommendation. If current is null, put the new current question first."),
  retain: z.array(z.string().uuid()).optional().describe("After a correction, IDs of later answers individually verified as still valid.")
}).strict()
export const discuss = z.object({
  session, revision,
  answerId: session.optional().describe("On the first turn only, move the latest exploratory Other answer into the conversation using its ID."),
  message: text.max(4000).optional().describe("One plain chat reply. Answer directly, then explain briefly. No title. Ask one follow-up only if the answer changes the decision."),
  question: text.max(1600).optional().describe("Legacy field. Use message for new replies."),
  context: text.max(2400).optional().describe("Legacy field for question only."),
  choices: choices(1).optional().describe("Offer one to three short actions as soon as the direction or alternatives are clear, recommended first. The user can keep typing.")
}).strict().refine(input => input.message ? !input.question && !input.context : Boolean(input.question),
  "Send a single chat message, or a legacy question with optional context")
export const agreement = z.object({
  session, revision,
  reply: text.max(8000).describe("Quote the entire latest user reply verbatim. It must explicitly settle one clear decision."),
  decision: text.max(600).refine(value => !/[?？؟]$/.test(value), "State the decision without asking a question")
    .describe("State only what the user agreed to in one or two short sentences. No question or request for approval.")
}).strict()
export const review = z.object({
  session, revision,
  summary: text.max(10000).describe("Summarize the outcomes briefly. For several topics, put each short heading on its own line starting with ## and follow it with one or two sentences. History already contains the questions and answers."),
  topics: choices(3).describe("Exactly three short, distinct follow-ups that all extend the current subject. Ground each in the latest substantive decision and the user's answers. Skip generic prompts, documentation approvals and unrelated subjects."),
  retain: z.array(z.string().uuid()).optional()
}).strict()
export const resume = z.object({ session, revision, skill: skill.optional(), language }).strict()
export const watch = z.object({ session, after: revision.optional() }).strict()
export const action = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("read") }),
  z.object({ kind: z.literal("stop") }).strict(),
  z.object({ kind: z.literal("yes"), id: session }),
  z.object({ kind: z.literal("other"), id: session, text: text.max(8000) }),
  // Saved discussions can still have a fourth choice. Check the index against the actual prompt on submission.
  z.object({ kind: z.literal("choice"), id: session, index: z.number().int().min(0).max(3) }).strict(),
  z.object({ kind: z.literal("skip"), id: session }),
  z.object({ kind: z.literal("confirm"), revision }),
  z.object({ kind: z.literal("wrap_up"), id: session }).strict(),
  z.object({ kind: z.literal("continue"), id: session, language }).strict(),
  z.object({ kind: z.literal("back_to_closing"), id: session }).strict(),
  z.object({ kind: z.literal("feedback"), revision, text: text.max(8000) })
])

function prepare(questions) {
  return questions.map(item => ({ ...item, id: randomUUID() }))
}

// The panel previews only titles. IDs and recommendations stay with the
// interviewer until a question becomes current.
export function panelState(state) {
  const { session, skill, title, revision, current, answers, summary, done, stopped, feedback, pendingFeedback } = state
  const view = { session, skill, title, revision, current, answers, summary, done, stopped, feedback, pendingFeedback, discussion: state.discussion, ready: state.ahead.length }
  if (state.host) view.host = state.host
  if (state.language) view.language = state.language
  if (state.nextTopic) view.nextTopic = state.nextTopic
  if (!stopped) view.upcoming = state.ahead.map(card => card.question)
  return view
}

// Between prompts the transcript lives on the session. A new ID for each
// prompt prevents another tab from accepting an option that was withdrawn.
function discussQuestion(state, { answerId, message, question, context, choices }) {
  if (state.current) throw new Error("Finish the displayed question before starting a discussion")
  const discussion = state.discussion ?? []
  if (answerId) {
    const last = state.answers.at(-1)
    if (state.discussion || state.pendingFeedback || state.nextTopic || last?.id !== answerId || last.kind !== "other") {
      throw new Error("Only the latest exploratory Other answer can start a discussion")
    }
    discussion.push(exchange(last, last.text))
    state.answers.pop()
  }
  // Saved questions and discussion turns share the same history and editing format.
  state.current = { id: randomUUID(), question: message ?? question, discussion }
  if (context) state.current.context = context
  if (choices) state.current.choices = choices
  delete state.discussion
}

function exchange({ question, context, choices, kind, text }, reply) {
  const turn = { question: kind === "agreed" ? text : question, reply }
  if (context) turn.context = context
  if (choices) turn.choices = choices
  return turn
}

// The agent interprets the reply in context. Bind its summary to the exact turn
// the user sent and keep the original conversation available for corrections.
function recordAgreement(state, { reply, decision }) {
  const { discussion } = state
  if (state.current || !discussion?.length) throw new Error("Wait for a discussion reply before recording an agreement")
  if (discussion.at(-1).reply !== reply) throw new Error("Quote the latest discussion reply exactly")
  state.answers.push({ id: randomUUID(), kind: "agreed", question: discussion[0].question, text: decision, discussion })
  delete state.discussion
}

function settle(state, retain = []) {
  const previous = state.reconsider || []
  if (retain.some(id => !previous.some(item => item.id === id))) throw new Error("Unknown answer to retain")
  state.answers.push(...previous.filter(item => retain.includes(item.id)))
  delete state.reconsider
  delete state.discarded
  delete state.pendingFeedback
}

// The agent knows when the interview is complete. An empty queue alone
// can also mean the agent is preparing the next round.
function closingCard() {
  return { id: randomUUID(), purpose: "closing" }
}

function topicPrompt(state, language) {
  const copy = locales[state.language ?? language] ?? locales.en
  return {
    question: copy.topicPrompt,
    choices: state.pendingReview.topics
  }
}

// Neither the closing card nor its topic picker is a decision. Keep the
// prepared summary private until Wrap up, and discard it for a new round.
function closeQuestions(state, input) {
  const { current } = state
  if (current.purpose === "closing") {
    if (input.kind === "continue") {
      state.current = { id: randomUUID(), purpose: "topic", discussion: [], ...topicPrompt(state, input.language) }
      return true
    }
    if (input.kind !== "wrap_up") return false
    state.summary = state.pendingReview.summary
  } else {
    if (input.kind === "back_to_closing") {
      state.current = closingCard()
      return true
    }
    if (input.kind === "choice" && current.choices[input.index]) state.nextTopic = current.choices[input.index]
    else if (input.kind === "other") state.nextTopic = input.text
    else return false
  }
  delete state.pendingReview
  state.current = null
  return true
}

function applyAnswer(state, input) {
  if (state.done || state.stopped) return false
  if (input.kind === "stop") {
    state.stopped = true
    return true
  }
  if (state.discussion || (state.current?.discussion && input.id !== state.current.id)) return false
  if (input.kind === "confirm" || input.kind === "feedback") {
    if (!state.summary || input.revision !== state.revision) return false
    if (input.kind === "confirm") state.done = true
    else {
      state.feedback.push(input.text)
      state.pendingFeedback = true
      state.revising = true
      state.summary = null
    }
    return true
  }
  const editing = state.answers.findIndex(answer => answer.id === input.id)
  const card = editing >= 0 ? state.answers[editing] : state.current
  if (!card || card.id !== input.id) return false
  if (card.purpose) return closeQuestions(state, input)
  if (["wrap_up", "continue", "back_to_closing"].includes(input.kind)) return false
  if (card.discussion && input.kind === "yes") return false
  if (input.kind === "choice" && !card.choices?.[input.index]) return false
  if (editing >= 0) {
    // A changed premise suspends later decisions. The agent can restore the ones
    // that still hold without asking the same questions a second time.
    state.reconsider = [...state.answers.splice(editing + 1), ...(state.reconsider || [])]
    state.answers.pop()
    if (state.summary) state.revising = true
    state.summary = null
    if (state.pendingReview) {
      delete state.pendingReview
      state.current = null
    }
    delete state.nextTopic
    // The edit is now the latest reply. Keep earlier review requests in feedback.
    delete state.pendingFeedback
  }
  // Sending a saved reply unchanged reopens the question for discussion.
  const resending = editing >= 0 && card.kind === "other" && input.text === card.text
  if (input.kind === "other" && (card.discussion || resending)) {
    state.discussion = [...(card.discussion ?? []), exchange(card, input.text)]
  } else {
    const text = input.kind === "choice" ? card.choices[input.index]
      : input.kind === "yes" ? card.recommendation : (input.text ?? "")
    state.answers.push({ ...card, id: randomUUID(), kind: input.kind, text })
  }
  if (editing < 0 && input.kind === "yes") {
    state.current = state.ahead.shift() ?? null
    return true
  }
  state.discarded = [...(editing >= 0 && state.current ? [state.current] : []), ...state.ahead, ...(state.discarded || [])]
  state.current = null
  state.ahead = []
  return true
}

export function sessionDirectory() {
  if (process.env.BBQ_DATA) return process.env.BBQ_DATA
  // Keep older installs on one database while existing interviews are live.
  if (process.env.GRILL_DATA) return process.env.GRILL_DATA
  const state = join(homedir(), ".local", "state")
  const current = join(state, "bbq")
  const previous = join(state, "grill")
  if (!existsSync(join(current, "sessions.sqlite")) && existsSync(join(previous, "sessions.sqlite"))) return previous
  return current
}

// One local store connects the agent's tools, the desktop panel and the optional
// browser tab. Each write compares the snapshot it used in a single SQL update.
export function openStore(directory = sessionDirectory()) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(directory, "sessions.sqlite"), { timeout: 5000 })
  db.exec(`CREATE TABLE IF NOT EXISTS interviews (
    id TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL, seen INTEGER, agent INTEGER
  );
  CREATE TABLE IF NOT EXISTS panels (scope TEXT PRIMARY KEY, id TEXT NOT NULL);`)

  // The host is the harness running the interview. See host.js.
  function create(input, host) {
    const [current, ...ahead] = prepare(input.questions)
    const state = { session: randomUUID(), skill: input.skill ?? "bbq", title: input.title, revision: 1, current, ahead,
      answers: [], feedback: [], summary: null, done: false, ...(host && { host }) }
    if (input.language) state.language = input.language
    db.prepare("INSERT INTO interviews(id, version, data, agent) VALUES(?,?,?,?)")
      .run(state.session, state.revision, JSON.stringify(state), Date.now())
    return state
  }

  function read(id) {
    const row = db.prepare("SELECT data FROM interviews WHERE id = ?").get(id)
    if (!row) throw new Error("Interview unavailable")
    // Sessions saved without a skill came from the original documentation workflow.
    const state = JSON.parse(row.data)
    state.skill ??= "bbq-with-docs"
    return state
  }

  function write(state) {
    const version = state.revision++
    return db.prepare("UPDATE interviews SET version = ?, data = ? WHERE id = ? AND version = ?")
      .run(state.revision, JSON.stringify(state), state.session, version).changes === 1
  }

  function publish(input) {
    const state = read(input.session)
    if (state.revision !== input.revision || state.done || state.stopped || state.summary || state.current?.purpose === "closing") return { ...state, conflict: true }
    if (input.decision) {
      recordAgreement(state, input)
    } else if (input.message || input.question) {
      discussQuestion(state, input)
    } else {
      if (state.discussion || state.current?.discussion) throw new Error("Finish the discussion before planning or reviewing")
      if (input.summary && state.current) throw new Error("The displayed question has no answer yet")
      if (input.summary && state.nextTopic) throw new Error("Ask about the requested topic before reviewing again")
      if (state.current && input.questions.length > 5) throw new Error("Up to five unseen questions fit behind the displayed one")
      if (!input.summary && !state.current && !input.questions.length) throw new Error("Ask the next question or send a review")
      settle(state, input.retain)
      if (input.summary && state.revising) {
        // Changes to a review the user already opened go straight back to it.
        delete state.revising
        state.summary = input.summary
      } else if (input.summary) {
        state.pendingReview = { summary: input.summary, topics: review.shape.topics.parse(input.topics) }
        state.current = closingCard()
      } else {
        const cards = prepare(input.questions)
        state.current ??= cards.shift()
        state.ahead = cards
      }
    }
    delete state.nextTopic
    if (!write(state)) return { ...read(input.session), conflict: true }
    markActive(input.session)
    return state
  }

  // Only an explicit resume can restart a stopped interview. Keep the question,
  // pending corrections and review intact, and invalidate pre-stop revisions.
  function resumeInterview({ session, revision, skill, language }, host) {
    const state = read(session)
    if (skill && state.skill !== skill) throw new Error("Resume this interview with " + command(state.skill, host))
    if (!state.stopped || state.revision !== revision) return { ...state, conflict: true }
    delete state.stopped
    if (language) {
      state.language = language
      if (state.current?.purpose === "topic") Object.assign(state.current, topicPrompt(state))
    }
    if (host) state.host = host
    else delete state.host
    if (!write(state)) return { ...read(session), conflict: true }
    markActive(session)
    return state
  }

  function markActive(id) {
    db.prepare("UPDATE interviews SET agent = ? WHERE id = ?").run(Date.now(), id)
  }

  function interact(id, input) {
    const now = Date.now()
    const row = db.prepare("SELECT seen, agent FROM interviews WHERE id = ?").get(id)
    if (!row) throw new Error("Interview unavailable")
    if (!row.seen || now - row.seen > 30000) db.prepare("UPDATE interviews SET seen = ? WHERE id = ?").run(now, id)
    const view = (state, conflict = false) => ({ ...panelState(state), conflict, idle: now - row.agent > 120000 })
    if (input.kind === "read") return view(read(id))
    // The agent may replace the prepared queue during a click. Retry against
    // that queue only if the question or decision being answered still exists.
    for (let attempt = 0; attempt < 3; attempt++) {
      const state = read(id)
      if (!applyAnswer(state, input)) return view(state, true)
      if (write(state)) return view(state)
    }
    return view(read(id), true)
  }

  async function wait({ session: id, after }, signal, timeout = 40000) {
    const state = read(id)
    if (state.stopped || state.done) return state
    markActive(id)
    if (after !== state.revision) return state
    const until = Date.now() + timeout
    let openedBy
    const check = db.prepare("SELECT version, seen FROM interviews WHERE id = ?")
    for (;;) {
      const row = check.get(id)
      if (!row) throw new Error("Interview unavailable")
      if (after !== row.version) return read(id)
      const now = Date.now()
      // Another panel may open partway through this wait and reset seen.
      if (row.seen) {
        openedBy = undefined
        if (now - row.seen > 300000) return { revision: after, disconnected: true }
      } else {
        openedBy ??= now + 4500
        if (now >= openedBy) return { revision: after, unopened: true }
      }
      if (now >= until) return { revision: after, unchanged: true }
      await sleep(120, undefined, { signal })
    }
  }

  // A thread tab is opened with empty arguments. Only bind it to a session
  // explicitly shown in that conversation, never the latest interview globally.
  function panel(scope, id) {
    const reopening = Boolean(id)
    if (!id && scope) id = db.prepare("SELECT id FROM panels WHERE scope = ?").get(scope)?.id
    if (!id) return { empty: true }
    const state = read(id)
    if (reopening) db.prepare("UPDATE interviews SET seen = NULL WHERE id = ?").run(id)
    if (scope) db.prepare("INSERT OR REPLACE INTO panels (scope, id) VALUES (?,?)").run(scope, id)
    const view = { session: state.session, title: state.title }
    if (state.language) view.language = state.language
    return view
  }

  return { create, read, publish, resume: resumeInterview, interact, wait, panel, close: () => db.close() }
}
