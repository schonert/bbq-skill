---
name: bbq
description: Stress-test a plan, idea or design one question at a time in the BBQ panel. Use for a read-only interview and a final summary, including when resuming a BBQ session.
allowed-tools: mcp__bbq__*
---

# BBQ

Read and follow the [shared interview workflow](../../plugin/skills/interview/SKILL.md) with `skill` set to `bbq`. If that path doesn't resolve, follow this skill folder's symlink first. Use the same value when resuming. Use plain chat messages in `discuss_question`. Offer choices as soon as the directions are clear. For an explicit typed decision, use `record_agreement` and continue without asking again.

Keep the project read-only throughout the interview, corrections and review. Consult code and existing documents for facts. Do not edit files, maintain a glossary, propose writing an ADR, or start implementation. The panel saves session state separately so the user can stop and resume.

Give the user a concise summary of confirmed decisions, trade-offs and unresolved questions after they confirm the review. If they stop, give the saved `bbq resume SESSION_ID` command, written the way this harness invokes skills instead.
