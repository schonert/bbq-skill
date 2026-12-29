---
name: bbq
description: Stress-test an idea or decision in BBQ. Use bbq setup in chat to teach agents the project's product principles and goals, bbq update to update the package, or ordinary bbq for a read-only interview.
allowed-tools: mcp__bbq__*
---

# BBQ

Follow the [panel instructions](../../plugin/skills/interview/SKILL.md) with `skill` set to `bbq`. Resolve this folder’s symlink first if needed.

On start and resume, load BBQ’s private `grilling` skill and [check both `BBQ.md` locations](../../plugin/skills/interview/SKILL.md#custom-interview-instructions). **Follow the applicable instructions when choosing questions and recommending answers.**

Only a bare `setup` argument starts [product setup](../../plugin/skills/interview/product.md). Follow that workflow through discovery, the plain-language setup review and confirmed local delivery. On resume use it when the session has `setup`. Never run the terminal installer for a product setup request.

For every ordinary interview leave the user's files untouched throughout the interview, corrections and review. Do not prompt for setup, offer to write documentation or carry out the plan.

After confirmation, summarize the decisions, trade-offs and unresolved questions. If the user stops, give them `bbq resume SESSION_ID` with the saved ID and the host’s skill syntax. Use the plain skill name if the syntax is unknown.
