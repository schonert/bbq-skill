import { start, resume, plan, discuss, agreement, review } from "./engine.js"

// The same six interviewer commands run in the local process or in the open view.
// Opening the panel and notifying the agent depend on the host.
export function interviewTools(getStore, startDescription, opened = state => state) {
  return {
    start_interview: {
      description: startDescription,
      schema: start, run: (data, host) => opened(getStore().create(data, host))
    },
    resume_interview: {
      description: "Resume a stopped interview only when the user asks to continue it. Supply the invoked skill and saved revision. Reopen the same session.",
      schema: resume, run: (data, host) => opened(getStore().resume(data, host))
    },
    plan_questions: {
      description: "Replace prepared follow-ups after checking that each still applies if the user accepts the preceding recommendations. If current is null, include the next question first. On conflict, re-evaluate the returned state.",
      schema: plan, run: data => getStore().publish(data)
    },
    discuss_question: {
      description: "When current is null, send a plain chat message. Answer first. Offer short choices as soon as you can recommend a direction or explain alternatives, even on the first turn. Wait for the reply. For explicit agreement use record_agreement instead.",
      schema: discuss, run: data => getStore().publish(data)
    },
    record_agreement: {
      description: "After an unambiguous typed decision in a discussion, record it once and continue with plan_questions or review_interview. If the reply is tentative, qualified or asks a question, keep discussing. Never approve the final review here.",
      schema: agreement, run: data => getStore().publish(data)
    },
    review_interview: {
      description: "Prepare the summary and exactly three follow-ups, each extending the same topic the user just explored. The panel first asks whether to wrap up or keep going. Wrap up opens the review. Keep going opens the topic discussion. Revised summaries open directly.",
      schema: review, run: data => getStore().publish(data)
    }
  }
}
