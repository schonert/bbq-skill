---
name: bbq-review
description: Review the project's existing BBQ principles, goals, glossary, project rules, evidence and file choices. Use when the user wants to see what guides their agents or correct saved product guidance.
allowed-tools: mcp__bbq__*
---

# BBQ Review

Follow **Review current guidance** in the [product workflow](../../plugin/skills/interview/product.md). Run `project --context` and read the glossary and supporting evidence before preparing the review. No topic or proposed change is needed. Show the review even when the files are unchanged.

Resolve this folder's symlink first. Follow the [panel instructions](../../plugin/skills/interview/SKILL.md) with `skill: "bbq"`, including the release check, private grilling instructions and both `BBQ.md` locations. Start with a read-only review. Only propose edits the user requests and save them after confirmation. On **Continue later**, give the [resume command](../../plugin/skills/interview/SKILL.md#stop-and-resume) for `bbq` alone in a fenced code block. If `interviewDiscarded` is true, end without saving or offering to resume.
