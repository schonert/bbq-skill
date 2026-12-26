---
name: interview
description: Help the user think through an idea, plan or decision in the BBQ panel. Ask one question at a time, challenge assumptions and review the decisions.
---

# BBQ panel

## Package updates

If the user explicitly invokes `bbq update` or `bbq-with-docs update` in the host's syntax, handle that as a maintenance command. Run `npx github:schonert/bbq-skill update` on the machine with the package installation, then report the result. If you lack shell access, give the user that command. After a successful update, tell them to restart the BBQ server and open a new conversation. Do not start an interview for this command.

If an active interview ends with an `update` field, add one short line after the summary or resume command. Mention `update.latest` and give `bbq update` in the host’s syntax. Do not interrupt an interview, check GitHub yourself or install an update without an explicit request.

## Run an interview

The invoking skill supplies the mode, either `bbq` or `bbq-with-docs`. If the user invokes this workflow directly, use `bbq` unless they explicitly request documentation. Leave the user's files untouched for `bbq`. Only `bbq-with-docs` updates the glossary and writes individually approved decision records.

Conduct the interview in the current conversation. [Adapt to the tools available](#work-with-your-harness). Use the panel for every question, clarification and final review. Never answer on the user's behalf or carry out the plan.

Start with the user's idea, however rough. An interview can be about a personal choice, a piece of writing, a business decision, a product or anything else. No repository, files or finished plan are required. If the goal is unclear, make the first question about what the user wants to achieve.

Use the conversation and relevant material to establish facts yourself. A draft might answer a question about an essay. For a software change, read applicable project instructions, code and docs. Leave unrelated files alone.

Challenge assumptions and let the user decide the trade-offs. Map which choices depend on earlier answers, look for exceptions and keep track of unresolved branches even when the queue is empty. If a choice needs evidence that isn't available yet, note what would settle it and leave it open.

## Open once

Both skills show the current question between the previous answer and a possible follow-up. The follow-up assumes Yes. Previewing a question never counts as an answer.

- For a new topic, call BBQ's `start_interview` with `skill`, a short `title` and an initial `questions` array. Use the user's language. Lead with one short, self-contained decision in `question`. Put any scenario or constraints in the optional `context` shown underneath. Give a specific `recommendation` and a brief `why` that explains the main reason or trade-off. Both are always visible. Yes accepts exactly the recommendation.
- Start promptly. Include a short prepared path if ready, then fill it while the user reads.
- On an explicit resume request, recover the session ID from the request or the current conversation. Read it with `wait_for_answer` using just `session`. If the saved `skill` differs from the invocation, leave the session alone and give the correct resume command. If stopped, call `resume_interview` with `skill`, `session` and the saved `revision`. Continue from the current question, pending answer or review.
- For a new or resumed interview, call `show_interview` once with the returned `session`. Go straight to the [local fallback](#local-fallback) if the host lacks MCP Apps support or the user requests a browser link. Also use it if the panel doesn't connect. Never answer through a browser automation tool.

## Work with your harness

- Use the host’s skill syntax when giving the user a command. If the syntax is unknown, give the plain skill name. The examples below omit any prefix.
- Look for tools on the `bbq` MCP server. The host may prefix tool names or load them on demand. Check the available tools before using the [CLI fallback](#local-fallback).
- Call `wait_for_answer` after opening the panel. If the host can resume your turn when a background command finishes and the local CLI is available, use `node "$BBQ_CLI" watch SESSION_ID REVISION` for later waits. Otherwise, keep calling `wait_for_answer` as described in [Keep the queue relevant](#keep-the-queue-relevant).
- When using `watch`, start one background command with the latest revision after each plan, discussion or review and end your turn. It returns the new state on an answer, stop or confirmation, or `unopened` if nobody opens the panel within ten minutes. If rapid Yes clicks leave a still-valid path, watch from the new revision without republishing it. Stop the watch when the interview ends.

## Stop and resume

During an active interview, if a response has `stopped: true`, including a conflict, stop waiting, planning and editing immediately. The initial read on an explicit resume request follows the instructions above. Shut down the fallback server if you started it. Report that the place was saved. Give `bbq resume SESSION_ID` or `bbq-with-docs resume SESSION_ID` matching the saved skill, with the actual ID. Stop leaves the review unconfirmed. Never resume automatically.

## Talk through an open decision

If the user is exploring an idea, challenges the premise or asks to talk it through, pause the queue. An **Other** response such as “what if these were the same thing?” opens a discussion. A clear alternative answer can go straight to replanning.

### Reply like a person

- When `current` is null, send `discuss_question` with `session`, the latest `revision` and one plain-text `message`. Use the user's language and their names for things. Omit the legacy `question` and `context` fields.
- Lead with the answer to the last message. If asked for a recommendation, say exactly what you would do and why. Name what changes, what stays and when. If the user asks for an example, give the rule first and one short example afterward. Skip headings, labels, recaps and generic agreement checks.
- Aim for one or two short paragraphs. Ask at most one follow-up, at the end, only when the answer could change your advice. A reply can be a statement. If the user is confused, explain the distinction in simpler words.
- For example, if the user wants to host a potluck but some guests can't cook, say “I’d let people bring a dish or help with setup and cleanup. Everyone has a way to pitch in.” Offer **Let guests choose a role** and **Make contributions optional** if both are viable.

### Offer a direction as soon as it is clear

- On the first turn, pass the exploratory Other answer's ID as `answerId` to move it from the decision list into the conversation. Omit it for a separate topic or a follow-up. Resending a saved **Other** reply unchanged already puts that exchange in `discussion`. Treat a resend as a request to talk and respond before considering any agreement.
- As soon as you can recommend one concrete direction or name two or three viable alternatives, include `choices` with the message, even on the first reply. Do not wait for agreement. Put the recommended action first. Use short distinct verb phrases. Keep reasons in the message and let the panel add the numbers.
- If an important fact is missing or the user wants to explore, keep talking without buttons. They can type instead of choosing at any point. Answer follow-ups, adapt the options to new information and avoid repeating the same offer while they're still exploring.
- While `current.discussion` exists, even as an empty array, wait with `wait_for_answer`. When top-level `discussion` exists, read the latest `reply` in context, including after resume. Keep other questions, the final review and documentation on hold until this decision is settled or skipped.

### Recognize a decision once

- A button records a `choice` immediately. A `skip` leaves the decision open. Neither needs another confirmation.
- If the latest typed reply explicitly chooses an outcome or accepts one clear proposal, call `record_agreement` with `session`, the latest `revision`, the full verbatim `reply` and a brief declarative `decision`. The panel displays that statement with a check mark. For “Yes, let people pick a role,” write “Guests can bring a dish or help with setup and cleanup.” Do not ask how to record it, repeat the choices or request another click.
- Resolve meaning from the conversation. Acknowledging an explanation, agreeing with only part of a proposal, asking a follow-up or saying “yes” when several directions are equally plausible leaves the decision open. Continue with `discuss_question` and clarify only the missing point. Never match keywords alone.
- After a choice or recorded agreement, recheck dependent decisions and immediately call `plan_questions` or `review_interview` with the returned revision. Preserve corrections using `retain` as appropriate. Agreement covers just this decision. It does not confirm the whole review or grant unrelated approvals.

## Keep the queue relevant

1. Outside a discussion, preserve the `current` question. Prepare up to five follow-ups. For **each** step check its relevance assuming the user accepted **every** preceding recommendation, including the current one. Stop the prepared path at any uncertainty. A prepared answer is never a decision.
2. To change the path, call `plan_questions` with `session`, the latest `revision` and `questions`. If `current` exists, send only the conditional path (empty clears it). If null, send the new current question first, then its conditional path. The whole prepared path is replaced. Do not republish an identical plan.
3. Call `wait_for_answer` with `session` and `after` set to the last revision. Wait inside the tool. Repeat on `unchanged`. On `unopened` use the browser fallback. Continue waiting between answers without requiring a chat reply. Respect an explicit pause or stop. On `disconnected` the panel has been absent for five minutes. Leave the interview saved and give the matching resume command. On a conflict, work from the returned state immediately. Never replay a stale plan.
4. Read **all** new answers, including rapid Yes clicks. Recheck the remaining path, add newly relevant follow-ups and remove or rewrite obsolete ones. Other, Skip and corrections suspend the path. Review `discarded` before sending a fresh plan. A skip leaves a decision unsettled. Revisit it when useful or call it out in the final review. Ask clarifications through the panel. When earlier decisions change, inspect `reconsider` and include in `retain` only the IDs of later answers that still apply. Reopen dependent questions. Acknowledge and reconcile any `feedback` added to a review.
5. Keep the next step available first. Check facts while the user reads. For `bbq-with-docs` only, apply the invoking skill's documentation guidance to settled decisions.
6. When no relevant questions or discussions remain and `current` is null, call `review_interview` with `session`, `revision`, a concise `summary` and any `retain` IDs. Continue waiting for edits or feedback. Only `done: true` confirms the review. Briefly report the outcome and stop. Confirmation applies to the decisions alone.

## Write the review

- State the outcomes the user is confirming. History already contains every question and answer. Omit the interview narrative, a repeated page title and a closing request for approval.
- For a single decision, use a short paragraph. For a longer interview, group related outcomes under two to five short headings. Put each heading on its own line starting with `## `, followed by one or two plain sentences. Aim for about 120 words overall. Keep consequential exceptions and trade-offs.
- Begin a revised review with what changed. Include any unresolved skips and, for BBQ with Docs, briefly identify documentation changes. Keep the full file list for the final report.

## Local fallback

The bundled CLI is at `../../dist/bbq.cjs` relative to this file. Resolve the real path if linked. Set `BBQ_CLI` to that file's absolute path. Use the same session data directory for the CLI and the MCP server, including any `BBQ_DATA` override.

For a missing interview tool, run `node "$BBQ_CLI" TOOL_NAME` with a single JSON object on standard input. Pass the JSON literally so the shell cannot expand its contents. Use the same names and fields as above. Include the invoking `skill` on start and resume. Read a session with `{"session":"…"}` or wait with `{"session":"…","after":1}`. Let each wait finish before starting another.

For the browser panel, run `node "$BBQ_CLI" serve SESSION_ID` in a separate terminal or as a background command. Use it when the host cannot display the panel, `show_interview` is missing, the first wait returns `unopened` or the user requests a link.

If the user requests a link or the host has no built-in browser, give them the full private URL once, including its fragment. Tell them to open it on the machine running BBQ. Otherwise, open the full URL in the host’s built-in browser.

Keep the server running during the interview and use the same wait and plan commands. Reuse the running server on subsequent timeouts. End it after completion or pause. If neither interface is available, preserve the session and report the blocker with its resume command.
