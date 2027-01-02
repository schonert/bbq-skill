---
name: bbq-with-docs
description: Run Matt Pocock’s grilling and domain-modeling skills in the BBQ panel. Use when the user wants a glossary and approved decision records or resumes a BBQ with Docs session.
allowed-tools: mcp__bbq__*
---

# BBQ with Docs

Follow the [panel instructions](../../plugin/skills/interview/SKILL.md) with `skill` set to `bbq-with-docs`. Resolve this folder’s symlink first if needed.

On start and resume, load BBQ’s private `grilling` and `domain-modeling` skills and [check both `BBQ.md` locations](../../plugin/skills/interview/SKILL.md#custom-interview-instructions). **Follow the applicable instructions when choosing questions and recommending answers.**

Before drafting questions or calling `start_interview`, follow the [product workflow](../../plugin/skills/interview/product.md) for the setup offer and [read the glossary and research the topic](../../plugin/skills/interview/product.md#before-the-first-question). Run `project --context` even without `BBQ.md`. Refresh on resume. Stage agreed changes to managed principles, goals, glossary entries and project rules after each round and deliver them after confirmation.

Use `domain-modeling` for terminology, glossary entries and decision records. For a managed glossary, capture settled terms immediately with `stage-lessons` and write them only with `save-lessons`. Never edit a read-only glossary. When no glossary is mapped, follow the user's documentation conventions and update an authorized glossary as terms settle. If the destination is unclear, establish it through the panel before writing. Keep the next question available while documenting settled decisions.

- Get explicit approval through the panel before writing, replacing or deleting each decision record. Ask as the decision settles, before the closing review. Neither **Wrap up** nor choosing a topic approves a record.
- Pause documentation during a discussion. Leave tentative messages, unselected choices and skipped decisions out of the docs. Reconcile affected definitions and records after corrections. Preserve unrelated work.
- Include documentation changes in the final review. After confirmation, report the changed files and unresolved decisions. Do not carry out the plan.

On Stop, halt edits immediately and leave changes already made in place. If `interviewDiscarded` is true, end without saving or offering to resume. Only if `saveLessonsOnStop` is true, deliver the staged product lessons. Give the [resume command](../../plugin/skills/interview/SKILL.md#stop-and-resume) for `bbq-with-docs` alone in a fenced code block.
