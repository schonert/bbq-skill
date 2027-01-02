---
name: bbq
description: Stress-test an idea or decision in BBQ. Use bbq setup in chat to teach agents the project's principles, goals, terminology and rules, bbq review to see current guidance, or bbq update to update the package.
allowed-tools: mcp__bbq__*
---

# BBQ

Follow the [panel instructions](../../plugin/skills/interview/SKILL.md) with `skill` set to `bbq`. Resolve this folder’s symlink first if needed.

On start and resume, load BBQ’s private `grilling` skill and [check both `BBQ.md` locations](../../plugin/skills/interview/SKILL.md#custom-interview-instructions). **Follow the applicable instructions when choosing questions and recommending answers.**

A bare `setup` argument starts [product setup](../../plugin/skills/interview/product.md). A bare `review` argument opens its current guidance review. Follow the same workflow on resume when the session has `setup`. Never run the terminal installer for a product setup request.

Before drafting questions or calling `start_interview`, [read the glossary and research the topic](../../plugin/skills/interview/product.md#before-the-first-question). Run `project --context` even without `BBQ.md`. Refresh on resume. Use the team's terms and start with the first decision the evidence leaves open.

Never prompt for setup or carry out the plan. If the project has managed sources, pass `project` to `start_interview` and follow the product workflow to stage agreed changes to principles, goals, definitions and project rules after each round. Leave every other file untouched.

After confirmation, summarize the decisions, trade-offs and unresolved questions. Deliver any staged guidance with `save-lessons SESSION_ID` and report changed paths. If `interviewDiscarded` is true, end without saving or offering to resume. On `stopped`, save only when `saveLessonsOnStop` is true. Give the [resume command](../../plugin/skills/interview/SKILL.md#stop-and-resume) for `bbq` alone in a fenced code block.
