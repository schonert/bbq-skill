import { start, resume, plan, discuss, agreement, review, setupOffer, workingStatus } from "./engine.js"

export function interviewTools(getStore, startDescription, opened) {
  return {
    setup_offer: {
      description: "For a new plan or docs request without a local BBQ.md, supply the canonical project root and skill. Ask in the host using the returned choices. Pass dismiss only for an explicit lasting choice. Never use for plain bbq, explicit setup or resume.",
      schema: setupOffer, run: data => getStore().offer(data)
    },
    start_interview: {
      description: startDescription,
      schema: start, run: (data, host) => opened(getStore().create(data, host))
    },
    resume_interview: {
      description: "Resume a stopped interview only when the user asks to continue it. Supply the invoked skill and saved revision. Refresh the glossary, project rules and topic research in the original project and recheck follow-ups. Preserve the current card and answers.",
      schema: resume, run: (data, host) => opened(getStore().resume(data, host))
    },
    update_status: {
      description: "While the panel is waiting for your reply, briefly name work that takes time. Update only when the task changes or you have real progress. Skip quick replies. Reuse the same revision for the next update or reply. On conflict, follow the returned interview state.",
      schema: workingStatus, run: data => getStore().publish(data)
    },
    plan_questions: {
      description: "Check the glossary and evidence for new topics. Replace prepared follow-ups after checking that each still applies if the user accepts the preceding recommendations. If current is null, include the next question first. On conflict, re-evaluate the returned state.",
      schema: plan, run: data => getStore().publish(data)
    },
    discuss_question: {
      description: "When current is null, send a chat message. Answer first. Offer short choices as soon as you can recommend a direction or explain alternatives, even on the first turn. Wait for the reply. For explicit agreement use record_agreement instead.",
      schema: discuss, run: data => getStore().publish(data)
    },
    record_agreement: {
      description: "After an unambiguous typed decision in a discussion, record it once and continue with plan_questions or review_interview. If the reply is tentative, qualified or asks a question, keep discussing. Never approve the final review here.",
      schema: agreement, run: data => getStore().publish(data)
    },
    review_interview: {
      description: "Prepare the review and exactly three follow-ups on the same topic. Include planPath for plans. Send a new plan in summary, or planEdits against the original for an existing plan. Use one bullet per decision under ## Decisions, including exclusions. Wrap up opens the review. Keep going opens the topic discussion. Revised reviews and reviews requested through wrapRequested open directly.",
      schema: review, run: data => getStore().publish(data)
    }
  }
}
