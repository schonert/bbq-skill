---
name: bbq
description: Stress-test an idea, plan or decision one question at a time in the BBQ panel. Start or resume an interview on any topic, from a personal choice or an essay to a business or technical decision. Use bbq update to update the installed package. No repository required.
allowed-tools: mcp__bbq__*
---

# BBQ

Read and follow the [shared interview workflow](../../plugin/skills/interview/SKILL.md) with `skill` set to `bbq`. If that path doesn't resolve, follow this skill folder's symlink first. Use the same value when resuming. Use plain chat messages in `discuss_question`. Offer choices as soon as the directions are clear. For an explicit typed decision, use `record_agreement` and continue without asking again.

Start from what the user tells you. A single sentence is enough. Use relevant notes, drafts, data or code when available. Leave the user's files untouched throughout the interview, corrections and review. Do not offer to write documentation or carry out the plan. The panel saves session state separately so the user can stop and resume.

After confirmation, summarize the decisions, trade-offs and unresolved questions. If the user stops, give them `bbq resume SESSION_ID` with the saved ID and the host’s skill syntax. Use the plain skill name if the syntax is unknown.
