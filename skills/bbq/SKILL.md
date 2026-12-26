---
name: bbq
description: Stress-test an idea, plan or decision with Matt Pocock’s grilling skill in the BBQ panel. Start or resume an interview on any topic without editing files. Use bbq update to update the installed package.
allowed-tools: mcp__bbq__*
---

# BBQ

Follow the [panel instructions](../../plugin/skills/interview/SKILL.md) with `skill` set to `bbq`. They load BBQ’s private `grilling` dependency for both new and resumed interviews. Resolve this folder’s symlink first if needed.

Leave the user's files untouched throughout the interview, corrections and review. Do not offer to write documentation or carry out the plan.

After confirmation, summarize the decisions, trade-offs and unresolved questions. If the user stops, give them `bbq resume SESSION_ID` with the saved ID and the host’s skill syntax. Use the plain skill name if the syntax is unknown.
