---
name: bbq-with-docs
description: Stress-test a plan or design one question at a time in the BBQ panel while updating the project glossary and approved decision records. Use when the user wants documentation or resumes a BBQ with Docs session.
allowed-tools: mcp__bbq__*
---

# BBQ with Docs

Read and follow the [shared interview workflow](../../plugin/skills/interview/SKILL.md) with `skill` set to `bbq-with-docs`. If that path doesn't resolve, follow this skill folder's symlink first. Use the same value when resuming. Use plain chat messages in `discuss_question`. Offer choices as soon as the directions are clear. For an explicit typed decision, use `record_agreement` and continue without asking again.

Read the project's documentation conventions and the domain-modeling skill if installed. Keep the next question available while documenting settled decisions.

- Update the existing glossary as terminology settles. If the project has no convention, use `GLOSSARY.md` and create it only when a term needs a definition.
- Offer an architecture decision record through the panel for a consequential trade-off. Write one only if the user accepts. Follow nearby records or use a numbered Markdown file in `docs/adr/` with the context, decision and consequences.
- Pause documentation during a discussion. Leave tentative messages, unselected choices and skipped decisions out of the docs. Reconcile affected definitions and records after corrections. Preserve unrelated work.
- Include documentation changes in the final review. After confirmation, report the changed files and unresolved decisions. Do not implement the design.

On Stop, halt edits immediately and leave changes already made in place. Give the user `bbq-with-docs resume SESSION_ID` with the saved ID and the host’s skill syntax. Use the plain skill name if the syntax is unknown.
