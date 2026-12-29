import { adapt, direction, findTopic, isQuestion, optionIndex, words } from "./replies.js"

// Checklist replies and notes share one answer. Keep each decision on one
// Markdown line, even when the visitor included several lines of their own.
function bullet(group, text, label) {
  if (text.startsWith("- ")) text = text.slice(2).replaceAll("\n- ", ", ").replace("\n\n", ". ")
  const prefix = label ? label + ". " : ""
  return "- **" + group + ".** " + prefix + text.replace(/[\r\n]+/g, " ")
}

function implementationPlan(plan, cards, answered, requests) {
  const confirmed = [], excluded = [], open = [], steps = []
  // Use implementation order even if someone asked about a later topic first.
  for (const card of cards) {
    const answer = answered(card)
    if (!answer) {
      if (card.open) open.push(card.open)
      continue
    }
    const { kind, branch, label = card.question, text } = answer
    if (kind === "skip" || (kind === "other" && isQuestion(text))) {
      open.push(kind === "skip" ? card.open || card.question : text)
      continue
    }
    if (card.exclusion && branch === "agree") {
      const rule = kind === "yes" ? [text.replace(/^No\. /, ""), card.why].filter(Boolean).join(" ") : text
      excluded.push(bullet("Ruled out", rule))
    } else {
      confirmed.push(bullet("Confirmed", text, kind === "other" && label))
    }
    let step
    if (branch === "agree" || (card.checklist && text.startsWith("- "))) step = card.step
    if (branch === "disagree") step = card.alternateStep
    if (step) steps.push("### " + (steps.length + 1) + ". " + label + "\n\n" + step)
  }
  open.push(...requests)
  if (!confirmed.length) confirmed.push(bullet("Confirmed", "No choices confirmed yet."))
  if (!open.length) open.push("No open questions.")
  if (!steps.length) steps.push("Agree on the checkout behavior and its tests before starting work.")
  const decisions = [...confirmed, ...excluded, ...open.map(text => bullet("Open", text))]
  return [plan.intro, "## Decisions", decisions.join("\n"), "## Implementation", ...steps,
    "## Verification and rollout", plan.rollout].join("\n\n")
}

// A question's unique wording identifies the same decision across edits, even
// when it changes position. Only the panel IDs change between revisions.
export function interview({ title, questions, more, detours = [], plan: proposal, nextChat }) {
  const state = {
    session: crypto.randomUUID(), language: "en", skill: proposal ? "bbq-a-plan-document" : "bbq", title,
    answers: [], revision: 0, feedback: [], done: false
  }
  const { answers } = state
  const topics = []
  const broughtForward = []
  const unused = card => !broughtForward.some(q => q.question === card.question)
  const remaining = () => more.filter(unused)
  const answered = card => answers.find(a => a.question === card.question)
  let discussion, suspended
  let reviewing = false

  function prompt(card, id = String(state.revision)) {
    state.summary = null
    delete state.planPath
    delete state.setup
    delete state.setupReview
    state.current = { ...card, id }
  }

  function review() {
    reviewing = true
    state.current = null
    if (proposal) {
      const cards = questions.flatMap(q => q.otherwise ? [q, q.otherwise] : [q])
      state.planPath = proposal.path
      state.summary = implementationPlan(proposal, [...cards, ...more, ...detours], answered, [...topics, ...state.feedback])
      return
    }
    const entries = []
    const findings = []
    const open = []
    for (const { kind, label, question, text, request, why } of answers) {
      if (kind === "skip") open.push(request || question)
      else if (kind === "other" && isQuestion(text)) open.push(text)
      else {
        const heading = kind === "other" ? question : label || question
        // A correction supersedes the earlier request, including its numbers.
        const original = kind === "yes" && request
        const title = original && isQuestion(request) ? request : heading
        const detail = original && !isQuestion(request) ? request + "\n" : ""
        entries.push("## " + title + "\n" + detail + text)
        if (nextChat) findings.push(kind === "yes" && why ? text + " " + why : text)
      }
    }
    open.push(...topics)
    if (open.length) entries.push("## Open questions\n" + open.join("\n"))
    if (state.feedback.length) entries.push("## Requested changes\n" + state.feedback.join("\n"))
    state.summary = entries.join("\n\n")
    if (nextChat) {
      // Use the panel's setup review. The example files exist only in this demo.
      state.setup = {}
      state.setupReview = {
        findings,
        managed: [
          { path: "PRINCIPLES.md", role: "principles" },
          { path: "GOALS.md", role: "goals" },
          { path: "GLOSSARY.md", role: "glossary", creating: true }
        ],
        references: [], excluded: [...open, ...state.feedback]
      }
    }
  }

  function plan(preview) {
    // Previews assume acceptance. Only committed changes can invalidate
    // existing decisions, so rejecting a new proposal leaves those intact.
    const replaced = new Set()
    for (const card of broughtForward) {
      const answer = answered(card)
      if (answer ? answer.branch === "agree" : preview) {
        for (const label of card.replaces ?? []) replaced.add(label)
      }
    }
    const path = broughtForward.filter(card => !replaced.has(card.label))
    for (const [i, card] of questions.entries()) {
      if (replaced.has(card.label) || !unused(card)) continue
      const previous = questions[i - 1]
      const answer = previous?.otherwise && !replaced.has(previous.label) && answered(previous)
      // Skipping a premise commits to neither of its dependent questions.
      if (answer?.branch === "open") continue
      path.push(answer?.branch === "disagree" ? previous.otherwise : card)
    }
    return path
  }

  function showNext() {
    discussion = null
    const valid = plan(false)
    for (let i = answers.length - 1; i >= 0; i--) {
      if (!valid.some(card => card.question === answers[i].question)) answers.splice(i, 1)
    }
    const [next, ...ahead] = plan(true).filter(card => !answered(card))
    state.upcoming = ahead.slice(0, 5).map(card => card.question)
    state.ready = state.upcoming.length
    if (!next && (reviewing || !remaining().length)) return review()
    if (!next) return prompt({ purpose: "closing" })
    if (next.choices) return prompt({ ...next, discussion: [] })
    // When a topic interrupts a question, pick up with the new constraint.
    const prior = answers.findLast(a => a.branch === "agree" && next.after?.[a.label])
    prompt(prior ? { ...next, context: next.after[prior.label] } : next)
  }

  function save(card, kind, text, branch = "open") {
    const index = answers.findIndex(a => a.question === card.question)
    const answer = { ...card, id: "answer-" + state.revision, kind, text, branch }
    if (index < 0) answers.push(answer)
    else answers[index] = answer
    showNext()
  }

  function topicFor(text, current) {
    const future = questions.filter(q => q.match && q.question !== current?.question && !answered(q))
    return findTopic(text, [...more, ...detours, ...future].filter(unused))
  }

  // A reply can settle the current decision and introduce a new constraint.
  // If it only raises a concern, return to the original question afterwards.
  function explore(topic, text, card) {
    const next = adapt(topic, text)
    if (card && text) {
      const clauses = text.split(/[,.;!]|\b(?:but|and)\b/i)
      const decision = clauses.find(part => !isQuestion(part.trim()) && direction(words(part), card))
      if (decision) {
        broughtForward.unshift(next)
        return save(card, "other", decision.trim(), direction(words(decision), card))
      }
    }
    broughtForward.unshift({ ...next, request: text })
    showNext()
  }

  function discuss(card, text) {
    const asking = isQuestion(text)
    const options = card.options || ["Use the suggestion"]
    const action = asking ? "Leave this open" : "Use my answer"
    const turn = { question: discussion ? state.current.question : card.question, reply: text }
    const turns = [...(discussion?.turns ?? []), turn]
    const question = asking ? card.tradeoff || card.why || card.recommendation : "Which answer should we keep?"
    const choices = asking ? [...options, action] : [action, ...options]
    discussion = { card, turns, text, action }
    state.upcoming = []
    state.ready = 0
    prompt({ question, choices, discussion: turns })
  }

  function choose(card, label) {
    if (!discussion) return save(card, "choice", label)
    if (label === discussion.action) return save(card, "other", discussion.text)
    if (label === card.options?.[1]) return save(card, "other", label, "disagree")
    save(card, "yes", card.recommendation, "agree")
  }

  function reply(card, text) {
    if (card.checklist && text.startsWith("- ")) return save(card, "other", text)
    const normalized = words(text)
    const options = discussion ? state.current.choices : card.choices
    const selected = options?.[optionIndex(normalized, options)]
    if (selected) return choose(card, selected)
    const topic = topicFor(text, card)
    if (topic) return explore(topic, text, card)
    if (card.choices) return save(card, "other", text)
    if (isQuestion(text)) return discuss(card, text)
    if (/^(skip|pass|later|skip this|leave this open)$/.test(normalized)) return save(card, "skip", "")
    // Typing "No" on a negative recommendation should match its No button.
    const yes = /^(yes|yep|yeah)$/.test(normalized)
    const no = /^(no|nope|nah|absolutely not)$/.test(normalized)
    if ((card.exclusion ? no : yes) || /^(sure|ok|okay|sounds good|i agree|lets do it|go ahead|do it|agreed|fine)$/.test(normalized)) {
      return save(card, "yes", card.recommendation, "agree")
    }
    if ((card.exclusion ? yes : no) || /^(i disagree|disagree|i dont think so|lets not|no thanks)$/.test(normalized)) {
      return save(card, "other", card.options?.[1] ?? text, "disagree")
    }
    const side = direction(normalized, card)
    if (side) return save(card, "other", text, side)
    if (adapt(card, text) !== card) return save(card, "other", text, proposal ? "agree" : "open")
    // A correction can arrive on the next card without a trip to History.
    const prior = answers.find(a => a.otherwise && direction(normalized, a))
    if (prior) return save(prior, "other", text, direction(normalized, prior))
    discuss(card, text)
  }

  function feedback(text) {
    const topic = topicFor(text)
    if (topic) return explore(topic, text)
    const previous = answers.find(a => direction(words(text), a)) || findTopic(text, answers)
    if (previous) return reply(previous, text)
    state.feedback.push(text)
    review()
  }

  showNext()
  return function respond({ kind, id, index, text }) {
    if (kind === "read" || state.done) return state
    const { current } = state
    // The scripted review can be ready before the panel finishes checking a reply.
    if (kind === "wrap_now" && !current) return state
    const editing = answers.find(answer => answer.id === id)
    if (id && !editing && current?.id !== id) return state
    state.revision++
    if (kind === "wrap_now") {
      suspended = { current, reviewing }
      state.canReturn = true
      state.returnQuestion = current.id
      review()
      return state
    }
    if (suspended) {
      const previous = suspended
      suspended = null
      delete state.canReturn
      delete state.returnQuestion
      if (kind === "back_to_interview") {
        reviewing = previous.reviewing
        prompt(previous.current, previous.current.id)
        return state
      }
    }
    if (kind === "confirm") {
      state.done = true
      if (nextChat) {
        // Model the next request with the final answer, including corrections.
        // Use the regular recap here so the sandbox stays open after confirmation.
        delete state.setup
        delete state.setupReview
        const branch = answered(questions[0])?.branch ?? "open"
        state.summary = "## Your next request\n" + nextChat.prompt +
          "\n\n## How your agent responds\n" + nextChat[branch]
      }
    }
    else if (kind === "feedback") feedback(text)
    else if (kind === "wrap_up") review()
    else if (kind === "continue") {
      prompt({
        purpose: "topic", discussion: [],
        question: "What would you like to explore?",
        choices: remaining().map(q => q.question)
      })
    } else if (kind === "back_to_closing") showNext()
    else if (!editing && current?.purpose === "topic") {
      const topic = kind === "choice" ? remaining()[index] : topicFor(text)
      if (topic) explore(topic, text)
      else {
        topics.push(text)
        review()
      }
    } else {
      const card = editing || discussion?.card || current
      if (kind === "other") reply(card, text)
      if (kind === "skip") save(card, "skip", "")
      if (kind === "yes") save(card, "yes", card.recommendation, "agree")
      if (kind === "choice") choose(card, (editing || current).choices[index])
    }
    return state
  }
}
