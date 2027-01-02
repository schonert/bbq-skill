import { z } from "zod"
import { existingPlan, maxPlanLength, planEdits, planPath, preparePlanReview } from "./plans.js"
import { resumeCommand } from "./host.js"
import { opening } from "./copy.js"
import { languages, locales } from "./locales.js"
import { agentFile, agentLinks, instruction } from "./guidance.js"
import { approveGuidance, restoreGuidance, retireGuidance, reviewSources, selectGuidance, visibleChanges } from "./guidance-selection.js"

const text = z.string().trim().min(1)
const examples = "Use Markdown for inline code, fenced examples, lists or comparison tables when helpful. Tag code fences by language. Prefer a first-line comment naming the real file or a clearly illustrative filename when the format allows."
const distinct = labels => new Set(labels.map(label => label.toLowerCase())).size === labels.length
const option = text.max(100).regex(/^[^\n\r]+$/)
const question = z.object({
  agentFile: agentFile.optional().describe("Only for the separate setup opt-in. BBQ shows the exact filename and text for BBQ.md and GLOSSARY.md."),
  agentLink: z.enum(Object.keys(agentLinks)).optional().describe("With agentFile, offer just the missing reference. Omit to offer both."),
  question: text.max(1600).describe("One short, self-contained decision question. Put background in context."),
  context: text.max(4000).optional().describe("Brief scenario or constraints shown below the question, if needed. " + examples),
  yesNo: z.boolean().optional().describe("Use rarely, only for a clear yes/no permission where Yes is recommended. Begin the recommendation with Yes. Adds a separate No button beside Other and Yes. Never combine with a checklist."),
  checklist: z.array(option).min(2).max(8).refine(distinct, "Use distinct options").optional()
    .describe("For one decision with several compatible answers, offer short labels the user may combine with a note. Selections return as a list in an Other answer."),
  checklistAdd: z.object({
    label: option.describe("Short action in the user's language, such as Add a task."),
    placeholder: option.optional().describe("Hint inside each new row, such as Task name.")
  }).strict().optional().describe("Only with checklist. Include when the user may add their own options. Omit for a fixed list."),
  recommendation: text.max(1600).describe(
    "Lead with the decision in the user's language. Prefer Yes, No or Depends when they fit. Use other wording when clearer. " +
    "State any condition up front. Give a short, standalone answer to this question alone. The button saves it verbatim. " +
    "Omit settled decisions and give each independent choice its own card."
  ),
  why: text.max(2400).optional().describe("Explain the main reason or trade-off for this answer without introducing another decision. " + examples)
}).strict().refine(item => !item.checklistAdd || item.checklist, "Use checklistAdd only with a checklist.")
  .refine(item => !item.agentLink || item.agentFile, "Use agentLink only with agentFile.")
const session = z.string().uuid()
const revision = z.number().int().nonnegative()
export const agentIdleMs = 120000
const skill = z.enum(["bbq", "bbq-a-plan-document", "bbq-with-docs"]).describe(
  "Use bbq with setup for bbq-setup and bbq-review. All three interview modes can update managed principles, goals, glossary entries and project rules."
)
const language = z.enum(languages).optional().describe(
  "Panel language. Choose the user's language when available. Omit to use the host or browser on start, or keep the saved choice on resume."
)
const branch = z.array(question).max(6).describe(
  "Ordered path. Each question must apply if the user accepts every earlier recommendation. Stop before any uncertain step."
)
const choices = minimum => z.array(text.max(100)).min(minimum).max(3).refine(distinct, "Use distinct choices")

export const start = z.object({
  skill: skill.optional(), language, questions: branch, existingPlan: existingPlan.optional(),
  title: text.max(160).describe("One short title in the user's language, without decorative symbols or separators. Use Product setup for setup or Product guidance for review."),
  project: z.object({ directory: text, cwd: text.optional(), version: text }).strict().optional()
    .describe("For setup, review or any interview with managed files, copy only the project object from local project --context. Keep source text local."),
  setup: z.object({
    pending: z.object({ skill: z.enum(["bbq-a-plan-document", "bbq-with-docs"]), request: text.max(8000), planPath: planPath.optional() }).strict().optional()
  }).strict().optional().describe("Product setup and guidance review under bbq only. The panel welcomes users before setup. Start the questions with the first real decision. Include pending for a request paused by the setup offer.")
}).strict().refine(input => input.questions.length || input.setup, "Start with a question")
  .refine(input => !input.setup || (input.project && (input.skill ?? "bbq") === "bbq"), "Setup requires bbq and a local project")
export const setupOffer = z.object({
  root: text.max(4096), skill: z.enum(["bbq-a-plan-document", "bbq-with-docs"]),
  dismiss: z.enum(["repository", "everywhere"]).optional().describe("Only after the user chose that lasting dismissal.")
}).strict()
export const workingStatus = z.object({
  session, revision,
  status: text.max(36).regex(/^[^\r\n\t\u2028\u2029]+$/).refine(value => /[\p{L}\p{N}]/u.test(value), "Name the work in progress.")
    .describe("Two to five words in the user's language, such as Checking refund rules. Plain text, no trailing dots. The panel adds animated dots.")
}).strict()
export const plan = z.object({
  session, revision,
  questions: z.array(question).max(6).describe("Supply up to five follow-ups assuming the user accepts every earlier recommendation. If current is null, put the new current question first."),
  retain: z.array(z.string().uuid()).optional().describe("After a correction, IDs of later answers individually verified as still valid.")
}).strict()
export const discuss = z.object({
  session, revision,
  answerId: session.optional().describe("On the first turn only, move the latest exploratory Other answer into the conversation using its ID."),
  message: text.max(4000).optional().describe("One chat reply. Answer directly, then explain briefly. Ask one follow-up only if the answer changes the decision. " + examples),
  question: text.max(1600).optional().describe("Legacy field. Use message for new replies."),
  context: text.max(2400).optional().describe("Legacy field for question only."),
  choices: choices(1).optional().describe("Offer one to three short actions that directly answer the question, recommended first. Name the object of each action. The user can keep typing.")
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
  summary: text.max(maxPlanLength).optional().describe("For a new plan, provide the complete Markdown document with one single-line bullet per choice, exclusion or open question under ## Decisions. Include steps, examples and verification. For an existing plan omit summary and use planEdits. Otherwise summarize outcomes briefly under short ## headings."),
  planPath: planPath.optional().describe("Required only for bbq-a-plan-document. Use the existing plan's exact path for revisions or an unused relative .md path for a new plan."),
  planEdits: planEdits.optional(),
  topics: choices(3).describe("Exactly three short, distinct follow-ups that all extend the current subject. Ground each in the latest substantive decision and the user's answers. Skip generic prompts, documentation approvals and unrelated subjects."),
  retain: z.array(z.string().uuid()).optional()
}).strict()
  .refine(input => input.planEdits ? input.planPath && !input.summary : input.summary, "Provide summary or, for updates, planPath and planEdits")
  .refine(input => input.planPath || !input.summary || input.summary.length <= 10000, "Keep decision summaries within 10000 characters")
export const resume = z.object({ session, revision, skill: skill.optional(), language }).strict()
export const watch = z.object({ session, after: revision.optional() }).strict()
export const action = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("read") }),
  z.object({ kind: z.literal("start_setup"), revision }).strict(),
  z.object({ kind: z.literal("setup_later"), revision }).strict(),
  z.object({ kind: z.literal("stop") }).strict(),
  z.object({ kind: z.literal("discard"), revision }).strict(),
  z.object({ kind: z.literal("resume"), revision }).strict(),
  z.object({ kind: z.literal("wrap_now"), revision }).strict(),
  z.object({ kind: z.literal("back_to_interview"), revision }).strict(),
  z.object({ kind: z.literal("save_and_stop"), revision }).strict(),
  z.object({ kind: z.literal("select_guidance"), revision, selected: z.array(session).max(32) }).strict(),
  z.object({ kind: z.literal("yes"), id: session }),
  z.object({ kind: z.literal("no"), id: session, language }).strict(),
  // Keep the answer as Markdown. Only the trailing user-created rows need a
  // count so the editor can distinguish them from a list typed in the notes.
  z.object({ kind: z.literal("other"), id: session, text: text.max(8000), customCount: z.number().int().positive().optional() }),
  // Saved discussions can still have a fourth choice. Check the index against the actual prompt on submission.
  z.object({ kind: z.literal("choice"), id: session, index: z.number().int().min(0).max(3) }).strict(),
  z.object({ kind: z.literal("skip"), id: session }),
  z.object({ kind: z.literal("confirm"), revision }),
  z.object({ kind: z.literal("wrap_up"), id: session }).strict(),
  z.object({ kind: z.literal("continue"), id: session, language }).strict(),
  z.object({ kind: z.literal("back_to_closing"), id: session }).strict(),
  z.object({ kind: z.literal("feedback"), revision, text: text.max(8000) })
])

function prepare(questions, setup, language) {
  return questions.map(item => {
    const card = { ...item, id: crypto.randomUUID() }
    if (item.agentFile) {
      if (!setup || item.checklist) throw new Error("Offer an agent instruction separately during setup.")
      card.yesNo = true
      const addition = item.agentLink ? agentLinks[item.agentLink] : instruction
      card.recommendation = (locales[language] ?? locales.en).addInstruction.replace("{path}", item.agentFile) + "\n\n" + addition
    } else if (item.yesNo && (item.checklist || opening(item.recommendation) !== "yes")) {
      throw new Error("Use yesNo only with an affirmative Yes recommendation and no checklist.")
    }
    return card
  })
}

// Older interviews sometimes joined title fragments with decorative separators.
// Leave the stored session, user answers and technical notation intact.
export function panelTitle(title) {
  return title.replace(/\s+[\u00b7\u2022\u22c5\u2013\u2014]\s+/g, " ")
}

// The panel previews only titles. IDs and recommendations stay with the
// interviewer until a question becomes current.
export function panelState(state) {
  const { session, skill, title, revision, current, answers, summary, done, stopped, feedback, pendingFeedback } = state
  const view = { session, skill, title: panelTitle(title), revision, current, answers, summary, done, stopped, feedback, pendingFeedback, discussion: state.discussion, ready: state.ahead.length }
  if (state.host) view.host = state.host
  if (state.language) view.language = state.language
  if (state.setup) view.setup = true
  if (state.setupDeferred) view.setupDeferred = true
  // Keep the first question, its previews and any prepared review private until Start setup.
  if (state.setupWelcome) {
    return { ...view, setupWelcome: true, current: null, summary: null, ready: 0, upcoming: [] }
  }
  if (state.workingStatus?.expires > Date.now()) view.status = state.workingStatus.text
  if (state.saveLessonsOnStop) view.savingGuidance = true
  if (state.reviewRevision) view.reviewRevision = state.reviewRevision
  if (state.interviewDiscarded) view.interviewDiscarded = true
  if (state.wrapRequested) view.wrapRequested = true
  if (state.wrapReturn) {
    view.canReturn = true
    if (state.wrapReturn.current) view.returnQuestion = state.wrapReturn.current.id
  }
  if (state.planPath) view.planPath = state.planPath
  if (state.planEdits) view.planEdits = state.planEdits
  const { changes: setupChanges, ...setupReview } = state.setupReview ?? {}
  if (state.setupReview && !done) view.setupReview = state.guidance?.setup ? reviewSources(state, setupReview) : setupReview
  if (done && state.setupReview && !setupReview.current && !state.unchangedSetup) view.setupConfirmed = true
  if (!done && !stopped) {
    // Older batches with keyed lessons lack exact passages. Keep the approved
    // file drafts private and show only edits with known wording.
    const changes = state.guidance ? visibleChanges(state.guidance.cards) : setupChanges ?? state.lessons?.items
      ?.filter(({ entry }) => typeof entry?.after === "string" && entry.after !== entry.before)
      .map(({ entry, answerIds }) => ({ ...entry, answerIds }))
    if (changes?.length) {
      view.editCount = changes.filter(change => !change.saved).length
      if (summary) view.guidanceChanges = changes
    }
  }
  if (state.setup && done && state.continueAfterSetup) view.continueAfterSetup = true
  if (state.lessons && !done && !stopped &&
      (summary || !state.guidance?.cards.length || state.guidance.cards.some(card => !card.saved && card.selected))) {
    view.canSaveLessons = true
  }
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
    delete state.lessons
    retireGuidance(state)
  }
  // Saved questions and discussion turns share the same history and editing format.
  state.current = { id: crypto.randomUUID(), question: message ?? question, discussion }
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
  state.answers.push({ id: crypto.randomUUID(), kind: "agreed", question: discussion[0].question, text: decision, discussion })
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
  return { id: crypto.randomUUID(), purpose: "closing" }
}

function showReview(state, { summary, planPath, planEdits }) {
  restoreGuidance(state)
  state.summary = summary
  if (planPath) state.planPath = planPath
  if (planEdits) state.planEdits = planEdits
  delete state.revising
  delete state.planDraft
}

function reviseReview(state) {
  retireGuidance(state)
  delete state.reviewRevision
  delete state.lessons
  delete state.setupReview
  delete state.setupBatch
  if (!state.summary) return
  // A new interviewer may resume between feedback and the revised plan. Keep
  // the old draft available to the agent only, never as a confirmable review.
  if (state.planPath) {
    state.planDraft = { summary: state.summary, planPath: state.planPath }
    if (state.planEdits) state.planDraft.planEdits = state.planEdits
  }
  state.revising = true
  state.summary = null
  delete state.planPath
  delete state.planEdits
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
      state.current = { id: crypto.randomUUID(), purpose: "topic", discussion: [], ...topicPrompt(state, input.language) }
      return true
    }
    if (input.kind !== "wrap_up") return false
    showReview(state, state.pendingReview)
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

// An early review suspends the exact question, including an unfinished
// discussion. Only the interviewer can prepare a new review or plan.
function wrapNow(state) {
  if (state.summary || state.wrapReturn || (!state.answers.length && !state.pendingReview)) return false
  const { current, ahead, discussion, pendingReview, nextTopic } = state
  state.wrapReturn = { current, ahead, discussion, pendingReview, nextTopic }
  state.current = null
  state.ahead = []
  delete state.discussion
  delete state.nextTopic
  delete state.pendingReview
  if (pendingReview) showReview(state, pendingReview)
  else state.wrapRequested = true
  return true
}

function applyAnswer(state, input) {
  if (input.kind === "resume") {
    if (!state.stopped || state.interviewDiscarded || state.saveLessonsOnStop || state.revision !== input.revision) return false
    restoreGuidance(state)
    delete state.stopped
    return true
  }
  if (state.done || state.stopped) return false
  if (state.setupWelcome) {
    if (input.revision !== state.revision || !["start_setup", "setup_later"].includes(input.kind)) return false
    delete state.setupWelcome
    if (input.kind === "setup_later") {
      // End setup without approving a proposal. Only the original request can be handed back.
      state.current = state.summary = null
      state.ahead = []
      delete state.setupReview
      delete state.setupBatch
      delete state.guidance
      if (state.setup.pending) state.continueAfterSetup = true
      state.setupDeferred = state.done = true
    }
    return true
  }
  if (input.kind === "discard") {
    if (state.revision !== input.revision) return false
    // Keep a terminal response for open tabs and the agent's outstanding wait.
    // No interview content, file snapshots or pending deliveries survive.
    const { session, revision, skill, language } = state
    for (const key of Object.keys(state)) delete state[key]
    Object.assign(state, { session, revision, skill, language, title: "BBQ", current: null,
      ahead: [], answers: [], feedback: [], summary: null, done: false, stopped: true, interviewDiscarded: true })
    return true
  }
  if (input.kind === "wrap_now") return input.revision === state.revision && wrapNow(state)
  if (input.kind === "back_to_interview") {
    if (input.revision !== state.revision || !state.wrapReturn) return false
    Object.assign(state, state.wrapReturn)
    state.summary = null
    if (state.setup) retireGuidance(state)
    for (const key of ["wrapReturn", "wrapRequested", "reviewRevision", "planPath", "planEdits", "setupReview", "setupBatch", "continueAfterSetup"]) delete state[key]
    return true
  }
  if (input.kind === "select_guidance") {
    return state.revision === input.revision && selectGuidance(state, input.selected)
  }
  if (input.kind === "stop" || input.kind === "save_and_stop") {
    if (input.kind === "save_and_stop") {
      if (!state.lessons || input.revision !== state.revision || !approveGuidance(state, true)) return false
      state.saveLessonsOnStop = true
    }
    // Changing pause state does not create a new review feedback draft.
    if (state.summary) state.reviewRevision ??= state.revision
    state.stopped = true
    return true
  }
  if (state.discussion || (state.current?.discussion && input.id !== state.current.id)) return false
  if (input.kind === "confirm" || input.kind === "feedback") {
    if (!state.summary || input.revision !== state.revision) return false
    delete state.wrapReturn
    if (input.kind === "confirm") {
      approveGuidance(state)
      state.done = true
    }
    else {
      state.feedback.push(input.text)
      state.pendingFeedback = true
      reviseReview(state)
    }
    return true
  }
  if (state.wrapRequested) return false
  const editing = state.answers.findIndex(answer => answer.id === input.id)
  const card = editing >= 0 ? state.answers[editing] : state.current
  if (!card || card.id !== input.id) return false
  if (card.purpose) return closeQuestions(state, input)
  if (["wrap_up", "continue", "back_to_closing"].includes(input.kind)) return false
  if (card.discussion && input.kind === "yes") return false
  if (input.customCount) {
    if (!card.checklistAdd || input.kind !== "other") return false
    const lines = input.text.split("\n\n", 1)[0].split("\n")
    if (input.customCount > lines.length || !lines.every(line => /^- .{1,100}$/.test(line))) return false
  }
  if (input.kind === "no" && !card.yesNo) return false
  if (input.kind === "choice" && !card.choices?.[input.index]) return false
  if (editing >= 0) {
    delete state.wrapReturn
    // A changed premise suspends later decisions. The agent can restore the ones
    // that still hold without asking the same questions a second time.
    state.reconsider = [...state.answers.splice(editing + 1), ...(state.reconsider || [])]
    state.answers.pop()
    reviseReview(state)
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
      : input.kind === "yes" ? card.recommendation
      : input.kind === "no" ? (locales[state.language ?? input.language] ?? locales.en).no : (input.text ?? "")
    const answer = { ...card, id: crypto.randomUUID(), kind: input.kind, text }
    if (input.customCount) answer.customCount = input.customCount
    else delete answer.customCount
    state.answers.push(answer)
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

// Each read returns an independent snapshot. A failed operation must never
// leak its edits into the next read. Replace commits only the expected revision.
export function createEngine({ insert, read, replace, markActive = () => {} }) {
  // The host is the harness running the interview. See host.js.
  function create(input, host) {
    const [current = null, ...ahead] = prepare(input.questions, input.setup, input.language)
    const state = { session: crypto.randomUUID(), skill: input.skill ?? "bbq", title: input.title, revision: 1, current, ahead,
      answers: [], feedback: [], summary: null, done: false, ...(host && { host }) }
    if (input.language) state.language = input.language
    if (input.project) state.project = input.project
    if (input.setup) {
      state.setup = input.setup
      state.setupWelcome = true
    }
    if (input.existingPlan) {
      if (state.skill !== "bbq-a-plan-document") throw new Error("Use existingPlan only for bbq-a-plan-document.")
      state.existingPlan = input.existingPlan
    }
    insert(state)
    return state
  }

  function write(state) {
    delete state.workingStatus
    const expected = state.revision++
    return replace(state, expected)
  }

  function publish(input) {
    const state = read(input.session)
    if (state.revision !== input.revision || state.done || state.stopped || state.summary || state.current?.purpose === "closing") return { ...state, conflict: true }
    // Replace only the label for this wait. Advancing the revision would wake
    // wait_for_answer and invalidate the agent's pending reply or a Stop action.
    if (input.status) {
      if (state.current || state.setupWelcome) return { ...state, conflict: true }
      state.workingStatus = { text: input.status.replace(/[.…]+$/, "").trimEnd(), expires: Date.now() + agentIdleMs }
      if (!replace(state, input.revision)) return { ...read(input.session), conflict: true }
      markActive(input.session)
      return { session: input.session, revision: input.revision }
    }
    if (state.wrapRequested && !(input.summary || input.planEdits || input.setupReview || input.stagedLessons !== undefined)) {
      return { ...state, conflict: true }
    }
    if (input.projectVersion) state.project.version = input.projectVersion
    if (input.stagedLessons !== undefined) {
      if (!state.project || state.setup) throw new Error("Stage lessons only in a project interview. Use review-setup during setup.")
      if (state.current?.purpose || state.current?.discussion || state.discussion) throw new Error("Settle discussion before saving lessons.")
      if (input.retain) settle(state, input.retain)
      if (input.guidance) state.guidance = input.guidance
      else retireGuidance(state)
      if (input.stagedLessons) state.lessons = input.stagedLessons
      else delete state.lessons
    } else if (input.setupReview) {
      if (!state.setup || state.current || state.discussion) throw new Error("Finish the setup questions before reviewing.")
      settle(state, input.retain)
      state.setupReview = input.setupReview
      state.setupBatch = input.setupBatch
      if (input.guidance) state.guidance = input.guidance
      else retireGuidance(state)
      // The local save consumes the pending request before a panel may see completion.
      if (state.setup.pending) state.continueAfterSetup = true
      showReview(state, { summary: input.summary })
      delete state.wrapRequested
      if (!input.setupBatch && !input.setupReview.current && !state.wrapReturn) state.unchangedSetup = state.done = true
      if (input.setupReview.current || state.done) delete state.setupWelcome
    } else if (input.decision) {
      recordAgreement(state, input)
    } else if (input.message || input.question) {
      discussQuestion(state, input)
    } else {
      if (state.discussion || state.current?.discussion) throw new Error("Finish the discussion before planning or reviewing")
      if (input.summary || input.planEdits) {
        if (state.setup) throw new Error("Use the local review-setup command for product setup.")
        if (state.current) throw new Error("The displayed question has no answer yet")
        if (state.nextTopic) throw new Error("Ask about the requested topic before reviewing again")
        if (Boolean(input.planPath) !== (state.skill === "bbq-a-plan-document")) {
          throw new Error("Supply planPath only for bbq-a-plan-document and include it on every plan review")
        }
        const draft = input.planPath ? preparePlanReview(state.existingPlan, input) : { summary: input.summary }
        settle(state, input.retain)
        // Changes to a review the user already opened go straight back to it.
        if (state.revising || state.wrapRequested) {
          showReview(state, draft)
          delete state.wrapRequested
        } else {
          state.pendingReview = { ...draft, topics: review.shape.topics.parse(input.topics) }
          state.current = closingCard()
        }
      } else {
        if (state.current && input.questions.length > 5) throw new Error("Up to five unseen questions fit behind the displayed one")
        if (!state.current && !input.questions.length) throw new Error("Ask the next question or send a review")
        settle(state, input.retain)
        const cards = prepare(input.questions, state.setup, state.language)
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
    if (state.interviewDiscarded || state.saveLessonsOnStop || !state.stopped || state.revision !== revision) return { ...state, conflict: true }
    if (skill && state.skill !== skill) {
      throw new Error("Resume this interview with its original skill.\n\n```text\n" + resumeCommand(state, host) + "\n```")
    }
    restoreGuidance(state)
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

  function interact(id, input) {
    const view = (state, conflict = false) => ({ ...panelState(state), conflict })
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

  return { create, read, publish, resume: resumeInterview, interact }
}
