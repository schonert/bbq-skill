---
name: bbq-a-plan-document
description: Interview the user in BBQ to create or revise a Markdown plan. Use for discovery, feature, technical design, implementation, rollout or non-software plans and resuming a BBQ plan interview.
allowed-tools: mcp__bbq__*
---

# BBQ a Plan Document

Follow the [panel instructions](../../plugin/skills/interview/SKILL.md) with `skill` set to `bbq-a-plan-document`. Resolve this folder’s symlink first if needed. On start and resume, load BBQ’s private `grilling` skill and [check both BBQ.md locations](../../plugin/skills/interview/SKILL.md#custom-interview-instructions). Apply them to questions and recommendations.

Before drafting questions or calling `start_interview`, follow the [product workflow](../../plugin/skills/interview/product.md) for the setup offer and [read the glossary and research the topic](../../plugin/skills/interview/product.md#before-the-first-question). Run `project --context` even without `BBQ.md`. Refresh on resume.

Stage agreed changes to managed principles, goals, glossary entries and project rules after each round. The primary deliverable is **one Markdown plan** that someone can follow without the interview. Leave project files untouched until confirmation except for explicitly requested lesson delivery on Stop. Do not implement it, create tickets or write separate decision records.

Before choosing questions, [choose the planning mode](../../plugin/skills/interview/SKILL.md#choose-the-planning-mode) and read the matching guide. Use the preceding conversation and the intended reader’s next step to set the depth. For a feature about technical planning, stay with the experience. For technical design and implementation, work through naming, namespaces and consequential code on the cards. Revisit the guide as the purpose changes.

## Start from the right file

When the user names an existing plan to work on, including a path alone or a path followed by a change request, **revise that file in place**. For example, `$bbq-a-plan-document docs/plans/gateway.md Add mobile checkout to the pilot` starts a change interview. A file supplied only as reference stays untouched. Resolve an ambiguous target before starting. If the requested existing file is missing, locate it or clarify the path. Do not silently start a new plan.

Read the plan and the relevant project evidence first. Follow the [existing plan startup instructions](../../plugin/skills/interview/SKILL.md#open-once) to capture the original. Treat its settled decisions, exclusions and wording as the baseline. If the user gave only a file, start by asking what they want to change, using a specific part of the plan to orient them. Otherwise start with the first unresolved consequence of the requested change. Ask only about changed requirements, conflicts, affected dependencies, exclusions, checks and newly opened questions. Do not ask the user to reconfirm unrelated decisions.

On resume, use the saved `existingPlan` and latest answers. Compare the current file with the snapshot. If it changed outside the interview, reconcile the changes against a fresh snapshot and review again before writing. Never apply the old confirmation to a different file or version.

## Find the decisions that change the work

Start with the user's goal and available evidence. Inspect relevant project rules, existing plans and source materials. For technical work, trace a nearby example through the affected modules, data, integrations and tests. Look up facts as branches open. State important assumptions when evidence is unavailable. Use settled conventions directly and ask about choices the evidence leaves open.

Work through the following areas as they become relevant. Skip areas that don't apply. Ask one decision per card, with a specific recommendation and its most important consequence. Use a short code example, list or comparison table in `context` when it makes a decision easier to answer. Use synthetic data and keep credentials out of the panel and file.

In the interview and the saved plan, tag code fences with the language. Prefer a first-line filename comment inside the snippet, using a verified project path or an illustrative filename such as `// example-checkout.ts`. If the format forbids comments, name the file just before the block. Preserve verbatim excerpts and existing snippets outside the requested change.

- Establish who needs the change, how they will use it and what success looks like. Ask what must stay unchanged, which actions are forbidden and which features are deferred when those boundaries affect the work.
- Explore the normal path, exceptions and constraints. Check dependencies, ownership, resources, timing and handoffs where they affect the sequence.
- For software, follow the change across interfaces, state transitions, persistence, compatibility, permissions and privacy. Probe failures, retries, concurrent actions, migration and recovery where applicable. Decide how to verify the result, introduce it safely, observe it and reverse it.
- Test the proposed approach against concrete cases. For a payment gateway, first establish which checkouts should use it. If an attempt times out, could switching providers charge twice? If a callback arrives twice or after a refund, what may change? Follow the answers into the relevant tests and rollout rules. These are separate decisions.

Track exclusions as you ask. After each answer and on resume, read the saved replies, including accepted “No” recommendations, checklist notes and discussion qualifiers. Carry explicit restrictions into subsequent questions and remove follow-ups that would violate them. If a boundary is ambiguous, ask a concrete question such as “May checkout switch providers after a timeout?” Clarify exceptions or duration when they matter. “Leave mobile out of this pilot” applies only to the pilot. An unchecked option, skip or discarded suggestion establishes no prohibition.

Before review, read the plan as someone who missed the interview. Can they take the intended next step, explain what changed and see what is still open? Walk the steps in order against the applicable guides. Check the evidence, answers, corrections and feedback before asking about a consequential gap. Respect skips and identify the affected step and how to unblock it. A feature review can leave engineering choices open.

## Write the Decisions section

Every new plan must include `## Decisions` before the steps. Use **one independent decision per single-line Markdown bullet** starting with `- `. Preserve unchanged decisions byte for byte, including order, punctuation, whitespace and formatting. Edit a changed decision in place and append new ones to their group. Only remove a decision when the user's change retires it. Use short labels or `###` subheadings to distinguish these groups.

- **Confirmed.** Capture each consequential choice from the user's instructions and current answers, including its scope, exceptions and reason when known. Keep project facts and proposed implementation details distinct from user decisions.
- **Ruled out.** Give each explicit exclusion its own bullet. Name the prohibited action directly so the heading cannot reverse a negative sentence. Include the conditions and reason when known. Preserve temporary limits and exceptions. Include a check that would catch a violation in the relevant implementation step. Omit this group if the user ruled nothing out.
- **Open.** State each unresolved or skipped question, what it blocks and how to resolve it. A recommendation, discarded answer or silence cannot settle it. If nothing is confirmed or nothing is open, say so in the corresponding group.

For example, a payment plan might include these lines when the answers support them.

```md
## Decisions

- **Confirmed.** Keep the payment pending until the gateway confirms its status.
- **Ruled out.** Switching providers after a timeout. The first charge may have succeeded.
- **Open.** Ask when to alert support before setting the escalation timer.
```

In the plan introduction, instruct the implementing agent to honor the confirmed choices and exclusions. If a material choice is missing, open or conflicts with the project, pause the affected work, verify the facts and ask the user for any remaining decision. Continue independent work. Never silently choose a default or override a decision.

## Prepare the file for review

For a **new plan**, use the user's destination or the project's plan convention. Otherwise choose `docs/plans/<topic>.md` in a project or `<topic>-plan.md` in the working directory. Use a short descriptive slug and an unused name. Set `planPath` to that relative path and supply the **complete Markdown file** in `summary`.

For an **existing plan**, use the original `planPath` and send `planEdits` instead of `summary`. Each edit has an exact, unique `before` passage from the original and the replacement `after`. Include only the affected bullet or passage. To insert, keep a unique anchor in the replacement and add the new text alongside it. To delete, use an empty replacement. Send all edits against the same original on every review, including after feedback. Keep unrelated text, examples and formatting untouched. Check every removed or changed decision against the user's answers. Preserve older plan conventions and add a Decisions section for new decisions if missing.

Call `review_interview` with those fields and the three follow-up `topics`. BBQ builds the full preview. For new plans, start with a title and the intended outcome. Include the following material at a depth appropriate to the task. For revisions, update only the affected parts.

1. Explain the current situation, scope, non-goals and constraints that shape the approach.
2. Give ordered, independently verifiable steps. For each, identify prerequisites, the concrete change, an example where helpful and an observable check. Prefer a small working path through the system first. Make dependencies between steps explicit.
3. Match the examples and checks to the requested depth. For a feature review, give observable behavior and exceptions. For technical design, show consequential contracts and guarantees. For implementation, name real paths, symbols and tests. Mark new ones as proposed. Include focused, language-tagged fenced snippets for consequential logic, payloads, interfaces or tests. Match the project's conventions, label pseudocode and distinguish verified APIs from proposals. Give relevant commands from the project and expected results, including failure cases. Never claim planned checks ran.
4. For other work, use the relevant materials, people, examples, milestones and completion criteria. Include rollout, fallback and remaining risks or blockers when they matter.

Check every consequential answer against Decisions and every step, snippet and test against that section. For example, test that the second gateway receives zero calls after a timeout if fallback was ruled out. Remove superseded restrictions and any implicit answers to open questions. Make sure each acceptance criterion has a way to verify it. On edits or another round, revise Decisions and all affected parts before submitting the next review. If you resume with `planDraft`, reconcile that earlier draft with the latest answers and feedback. It is still unconfirmed.

## Deliver the confirmed plan

Only `done: true` authorizes writing the plan. **Wrap up** opens the preview. If `interviewDiscarded` is true, end without saving or offering to resume. On `stopped`, deliver only the staged lessons if `saveLessonsOnStop` is true and give the [resume command](../../plugin/skills/interview/SKILL.md#stop-and-resume) for `bbq-a-plan-document` alone in a fenced code block.

After confirmation, verify the workspace and reviewed path. Run `"$BBQ_CLI" save-plan SESSION_ID` from the original working directory using the [CLI conventions](../../plugin/skills/interview/SKILL.md#local-fallback). Only if the CLI is unavailable, use the host's file tools. Create a new file at an unused path, or apply the confirmed edits to the exact original after verifying it still matches. Never bypass a refused save. If blocked, report why and preserve the reviewed changes for recovery. Verify the saved file against the preview, then deliver any staged product lessons. Check the diff for unrelated edits. Link the plan and flag open blockers or unsaved lessons. Stop there.
