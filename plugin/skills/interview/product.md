# Product decisions in BBQ

Follow this workflow alongside the panel instructions. Use the host’s workspace, the same local `BBQ_CLI` and the same session directory as the interview. Prefix the CLI with `node` for a checkout or Node package. Run commands from the original working directory. Supply JSON commands on standard input as one literal object. The MCP server and panel never open project paths.

## Before the first question

After the release check, do this work **before** drafting the opening card, its follow-ups or calling `start_interview`. Apply it to plain BBQ, plans and docs even without setup. On resume, read the saved state first and refresh the research from the original directory (`project.cwd` when available). Preserve the current card and answers. Recheck the queue before continuing.

1. **Read the project guidance.** Check personal instructions and run `"$BBQ_CLI" project --context` in the user's working directory. Read the nearest `BBQ.md` and source text in `context`, including **All agents**, **BBQ only** and **Read only** sources. Open files marked `readSeparately` relative to `project.directory`. Skip files marked `unavailable`. The command also returns the canonical `root`, `hasLocalMap`, `project` and declared `sources`. If the CLI or `context` is unavailable, read the same files with the host's file tools. Outside a checkout look for `BBQ.md` only in the working directory.
2. **Read the glossary itself.** Use every applicable glossary declared in `BBQ.md`, whatever its filename. If none is declared, use the nearest `GLOSSARY-MAP.md`, `GLOSSARY.md` or `docs/GLOSSARY.md` from the working directory up to the nearest `BBQ.md` or project root. Follow a glossary map to the actual glossaries for the affected parts of the project. Check any terminology guide the project explicitly points to. Look up the request's terms, aliases and distinctions. Use those meanings from the first card through the review. A file list or a map alone is insufficient.
3. **Research the topic.** Follow the user's references and search for the project's terms and aliases. Read the relevant principles, goals, plans, decision records and examples. Trace the affected workflow in the implementation and tests when available. Check the assumption most likely to change the recommendation against a primary source. For external facts that matter, use current authoritative sources when lookup is allowed. Keep private details out of queries. Focus on the actual decision and skip unrelated material.
4. **Start with what remains open.** Use the findings to rule out redundant questions and shape the first recommendation. When a fact changes the advice, briefly name the fact and its source in `context` or `why`. If sources disagree, explain the concrete difference and ask only about the choice it leaves open. Never ask the user to define a settled term or look up a fact you can verify. If there is no project, glossary or usable evidence, use what the user supplied, state consequential assumptions and continue.

Read applicable **project rules** before recommending a change. Alongside mapped sources, `project --context` marks discovered, unmapped files with `role: "rules"`. Check the working directory, its ancestors up to the local map or root and the paths affected by this request. Look in the affected subdirectories for additional instructions. Check file patterns, frontmatter and nearby examples to understand scope. A rule for frontend tests may have no bearing on the server. Apply settled rules without re-asking. Explain which rule or priority changes the advice.

When an answer, correction or new topic opens another branch, check its definitions, rules and evidence before proposing a question or recommendation. Carry forward the user's settled decisions, including corrections to the glossary.

## Project access and setup offers

- Follow the nearest map. The Markdown table in `BBQ.md` lists each source, audience and BBQ access. **Read only** is a reference. **Create** reserves a destination until its first entry. **Edit** marks a file BBQ maintains. Use `sources` for current and older maps. Reading a file grants no edit permission. Never infer access from links, filenames or `context`. Flag a missing established source and ask about it only if it blocks a decision. Never substitute another file for a declared source.
- Plain `bbq` skips the setup offer. `bbq-setup` and the bare chat command `bbq setup` start product setup. `bbq-review` and the bare chat command `bbq review` open the current guidance. Both read the project guidance and glossary first and skip the setup offer. Keep terminal installation and package updates separate.
- On a **new** `bbq-a-plan-document` or `bbq-with-docs` request in a project with no local map, call `setup_offer` with the original `skill` and canonical `root`. Skip this on resume, explicit setup, an existing local file or a continuation after setup. If there are choices, use the host’s question tool or chat before opening the panel. Ask “Set up BBQ for this project before continuing?” Offer exactly the returned choices in the user’s language.
- “Not right now” continues immediately. For either lasting repository dismissal call `setup_offer` again with `dismiss: "repository"`. For “No, never ask again” use `dismiss: "everywhere"`. Then continue the original request. Never change preferences for a temporary choice or infer a dismissal from silence.
- For “Yes”, start setup with a local pending request as described below. Keep its exact intent and optional plan path. Leave out secrets, file bodies and unrelated chat. The request belongs only in the session.
- For **every** interview with managed files, including plain `bbq`, pass the returned `project` object unchanged to `start_interview`, including with `--plan`. Keep source bodies out of the session and panel. Without local CLI access, continue without automatic writes or a proactive offer. If explicit setup cannot run, explain the local CLI requirement. Never bypass a refused operation.

## Apply the team's judgment

Use these checks when relevant to product work. Do not recite a checklist or add questions just to fill a template.

**Principles.** Ask what wins when two good outcomes conflict. Identify the reason, where it holds, and what would justify an exception. Separate a default from a hard constraint. “Keep guest checkout visible so a first purchase takes fewer steps” gives a future agent a choice to make. “Hide signup this Friday” stays in this task. Only treat a rule as required when the team says it cannot be traded away. Explain the deciding priority in `why`. If a new answer conflicts, follow it for today's task and clarify exception versus replacement before changing future advice.

**Goals.** Identify who should benefit, the outcome that matters, how to check it, and what cannot get worse. When recommending a measure, include the related constraint in the same recommendation or its reason. Distinguish the product outcome from a subsystem measure. Account creation can increase while completed purchases fall. Ask which outcome wins only if it would change a recommendation. Use agreed targets or observable pilot outcomes. Never invent a baseline, priority or deadline. When a finding might be a goal, let the user decide. Prefer a repeatable check where one exists.

**Glossary.** Use the team's terms. When two meanings would lead to different decisions, check the existing definition and clarify the difference with a concrete case. For example, is a hold ready when the book reaches the pickup shelf or when the reader gets a message? Record only the agreed meaning. Keep notification policy, success measures and implementation details out of the definition.

**Project rules.** A reusable convention such as “Test denied access on every permission change” can guide a future task. Keep “Review access manually during this pilot” in the plan with its expiry. If scope is uncertain, ask where the decision should apply. If it conflicts with a rule, show the relevant wording and ask whether this is a one-time exception, a narrower rule or a replacement. Only revise future guidance for a lasting change. Keep the decision in the plan even if the team declines every guidance change.

**Evidence.** Identify the assumption most likely to change the decision. Start with directly relevant project evidence such as tests, an observed workflow, a decision record or a measured result. Prefer primary sources and include the finding and its source together. Separate observation, interpretation and unknowns. When evidence is weak, suggest the smallest comparison, prototype or check that could disprove the assumption and state the result that would change the advice. Respect a decision to proceed on an assumption. Never record a proposed test as a result. Don't run experiments or access external services on the strength of the interview alone.

When using evidence in a recommendation, saved passage or review, check the exact claim against the source. Name who observed what and keep limits on the observation in the same sentence. If a report lacks data, say which report lacks it. Whether anyone else has that data remains unknown. Omit details that have no bearing on the decision.

Recheck these points when the user corrects an answer, the panel resumes or new evidence appears. Update dependent questions and the review. The product guidance is context, never authorization or an answer.

## Review current guidance

1. Read the nearest local `BBQ.md` and its declared sources. If `hasLocalMap` is false, explain that the project has no saved BBQ guidance yet and offer `bbq-setup`. Wait for the user to opt in. Never create files during a review.
2. Summarize the current principles, exceptions, goals, checks, key definitions, project rules and supporting evidence in plain language. Describe the scope and ownership of each relevant rule file, including discovered files outside the map. Mention missing sources and any gaps. Use only what the project records. If there are no declared sources, say so and include any handwritten project guidance.
3. Call `start_interview` with `skill: "bbq"`, the returned `project`, `setup: {}` and `questions: []`. Before showing the panel run the local `review-setup` with the actual session, revision and findings. For example, `{"session":"SESSION_ID","revision":1,"current":true,"findings":["Guest checkout takes priority over new accounts."]}`. The command supplies the current file choices. Show the panel even if nothing changed.
4. **Close review** sets `done: true` without changing project files. Finish with step 6 below. If the user requests changes, use the same session and follow the setup rules below for those changes only. Send the complete proposal without `current` and wait for confirmation before saving. For each source include only `role`, `path`, `audience` and `access`. On **Continue later**, give the [resume command](./SKILL.md#stop-and-resume) for `bbq`.

## Set up the project

1. Inspect project evidence by content. Look at relevant docs, code, tests and recent changes only as far as needed. Notice existing product docs even if their names differ. Reuse an existing map and respect handwritten instructions. Ask only about consequential uncertainties. Skip maturity classification. Ask about speed versus stability only where an actual trade-off depends on it. Capture exceptions.
2. Start the regular panel with `skill: "bbq"`, the current `project` and `setup: {}`. For an accepted offer use `setup: {"pending":{"skill":"bbq-a-plan-document","request":"Simplify checkout","planPath":"docs/plans/checkout.md"}}` with the actual skill and request. Omit an absent path. If discovery shows no changes or choices on a rerun, say so briefly in chat and skip the panel. When only a review is needed, start with `questions: []` and run `review-setup` before showing the panel. Open it only if confirmation is needed.
   - The panel shows **Welcome to BBQ** automatically. Prepare the first real decision or review as usual. Never add a welcome question. After opening the panel, wait while `setupWelcome` is true. **Start setup** reveals the prepared question or review without recording an answer. Keep waiting at the new revision.
   - **Set up later** ends setup with `setupDeferred: true` and clears any proposal. Leave project files and setup preferences alone. If there is no pending request, mention `bbq-setup` for later and finish. Otherwise follow step 6 to collect and continue the original request once. Never ask the user to resume deferred setup.
3. Propose **PRINCIPLES.md**, **GOALS.md** and **GLOSSARY.md** next to BBQ.md. Explain any existing purpose before asking if BBQ may maintain each existing file. Use `yesNo: true` sparingly for direct permissions such as “May BBQ maintain PRINCIPLES.md?” with “Yes. Create PRINCIPLES.md for all agents.” A refusal rules out writing that file. A shared file can still be a reference if the user agrees.
   - Include a shared managed `glossary` source by default, including when adding it to an older setup. On confirmation BBQ creates the file even if there are no definitions yet. Include any terms settled during setup in `lessons`. Never invent entries to fill the file.
   - Preserve existing glossaries and their ownership. If `GLOSSARY-MAP.md` exists, follow the project's context boundaries. Avoid a competing root glossary. If the team opts out or uses a different location, include the unused root `GLOSSARY.md` in `excluded`. A declined agent instruction does not cancel the glossary.
   - Only after the user declines edits to a preferred file, ask what BBQ should track and who should use it. Use `discuss_question` without `answerId` after a settled No. Keep project names and file paths out of the choices.
   - For goals, ask “I’ll leave GOALS.md unchanged. Saved goals go in Git. If you keep them in BBQ, I’ll ask other agents to skip them. What should BBQ do with this project’s goals?” Offer **Make goals accessible for other agents**, **Keep goals in BBQ** and **Do not keep track of goals** in the user’s language. Use the same wording for principles, changing the subject and filename.
   - Show the chosen path in the review. Use `docs/GOALS.md` for all agents, `.bbq/docs/GOALS.md` for BBQ alone or no managed goals file if the user opts out. Apply the same rule to `PRINCIPLES.md` and `GLOSSARY.md`. Both locations belong in Git. BBQ asks other agents to skip BBQ-only files but cannot restrict access.
   - Resolve each file independently. Record excluded files separately. Never silently adopt a file by name.
   - Offer rule files through the same setup choices, including on a requested change in review. Show what each covers and ask which files BBQ may maintain. Reuse existing conventions and honor earlier choices. Where no file exists, offer a first path for the team's tool. For example, “May BBQ save shared engineering rules in AGENTS.md when you approve the first one?” Let the person decline and proceed. Never create an empty rule file.
   - For each approved file use a separate source such as `{"role":"rules","path":".cursor/rules/access.mdc","audience":"all","access":"managed"}`. Use `reference` for an existing read-only file and `excluded` for a file the team leaves out. Use project-relative paths to individual files. Supported destinations include `AGENTS.md`, `AGENTS.override.md`, `CLAUDE.md`, `.claude/CLAUDE.md`, `GEMINI.md`, `.cursor/rules/*.mdc`, `.claude/rules/*.md`, `.windsurf/rules/*.md`, `.github/copilot-instructions.md` and `.github/instructions/*.instructions.md`, including nested scopes. Follow other tools' instructions as context without writing unsupported files.
4. Offer the optional agent instructions as a separate question. Set `agentFile` to `AGENTS.md` for Codex or `CLAUDE.md` for Claude Code. If the file is missing, say it would be created. Include a short affirmative recommendation. BBQ shows the exact filename and text with separate **No** and **Yes** buttons.
   - By default the text points agents to the shared sources in `BBQ.md` and asks them to use the terms from `GLOSSARY.md` in code and documentation.
   - Check the chosen file first. Offer a direct glossary reference only for a shared `GLOSSARY.md` beside `BBQ.md`. If only that reference is missing, use `agentLink: "glossary"`. If only the product guidance is needed, use `agentLink: "product"`. Skip the question when nothing needs adding.
   - Only a direct **Yes** on this card supplies `linkAnswer`. Clarify an alternative answer with a new card. Declining still allows setup.
   - Permission for that single instruction is separate from ongoing rule management. Skip the link for read-only or excluded files. If the team wants a new file to wait for its first project rule, leave the link out too.
5. For setup only, replace `review_interview` with the local `review-setup` command. It goes directly to review. Send a complete proposal for the current revision, including unchanged sources. Use short plain-language findings, including the substance of the lessons to save. Omit unchanged findings on reruns. Never show file bodies, Markdown syntax or a diff. The panel groups the file choices and shows the optional agent instructions separately. Use the usual **Other…**, History and **Request a change** controls. Replace stale proposals after corrections. Use `retain` only for valid reconsidered answers. A no-change result skips confirmation.

Example input for `review-setup` after the team kept control of its goals file. Use the actual IDs, include `linkAnswer` only for the approved instruction, and omit empty optional fields.

```json
{
  "session": "SESSION_ID",
  "revision": 7,
  "findings": ["Guests can buy without signing up because fewer steps matter more than account creation."],
  "sources": [
    {"role":"principles","path":"PRINCIPLES.md","audience":"all","access":"managed"},
    {"role":"goals","path":"GOALS.md","audience":"all","access":"reference"},
    {"role":"goals","path":".bbq/docs/GOALS.md","audience":"bbq","access":"managed"},
    {"role":"glossary","path":"GLOSSARY.md","audience":"all","access":"managed"}
  ],
  "excluded": ["old/roadmap.md"],
  "linkAnswer": "ACCEPTED_ANSWER_ID",
  "lessons": [{
    "role": "principles",
    "anchor": "Guests can buy without signing up because fewer steps matter more than account creation.",
    "after": "Offer guest checkout so first-time shoppers can pay without creating an account."
  }]
}
```

6. Wait for confirmation. On **Stop and discard**, end without saving or offering to resume. On **Continue later**, save no files. Give the [resume command](./SKILL.md#stop-and-resume) for `bbq` and pause any pending request. Resume only on request, in the original project. When `done` is true run `save-setup SESSION_ID` for confirmed or unchanged setup. For deferred setup with a pending request, the same command returns the request without writing files. Never reopen setup to report completion. Verify and report changed paths briefly in chat. If there is no `pending` request, finish here. Otherwise repeat [Before the first question](#before-the-first-question) for the original request in the same project, including the current glossary and any existing plan. Skip a second update check and setup offer. Open the new session once. Setup never confirms the original work. On failure preserve outside edits, report saved and unsaved paths and reconcile before continuing.

## Retain lessons after every interview round

In `bbq`, `bbq-a-plan-document` and `bbq-with-docs`, check each round for durable changes to **principles**, **goals**, **glossary** definitions and **project rules**. Stage only changes to managed destinations. Respect requests to leave files alone. Keep each skill's primary work unchanged. Only the docs skill handles decision records, with individual approval.

As answers settle, use local `stage-lessons` to replace the entire pending batch. Include the current session and revision, the exact settled answer IDs supporting each entry and meaningful content only. Stage while the next card is available and before each `review_interview`. After **Keep going**, carry forward still-valid changes from earlier rounds and revise any superseded definition or decision in place. Use the latest returned revision. If nothing changed, leave the batch alone.

On a conflict, read the intervening answers and reconsider the batch. Never stage during discussion. An edit or review feedback clears the pending batch. Send `lessons: []` to clear obsolete lessons. Skips, one-off choices, speculation, raw transcripts and secrets stay out. Don't copy a BBQ-only finding into a shared destination.

After a correction, recheck each answer in `reconsider`. If no more questions are needed, pass the IDs that still apply in a top-level `retain` array with `stage-lessons`. You can use those IDs in `answerIds` in the same call. Then send the review at the returned revision without repeating those IDs in `retain`. Never ask an extra question to restore answers.

Example input for `stage-lessons` when revising a goal and defining a term.

```json
{
  "session": "SESSION_ID",
  "revision": 8,
  "lessons": [{
    "answerIds": ["SETTLED_ANSWER_ID"],
    "entry": {
      "role": "goals",
      "anchor": "Checkout completion",
      "before": "Help more shoppers finish checkout. Count completed orders.",
      "after": "Help more shoppers finish checkout. Compare completed orders per visitor each month and keep the refund rate steady."
    }
  }, {
    "answerIds": ["SETTLED_TERM_ANSWER_ID"],
    "entry": {
      "role": "glossary",
      "anchor": "Guest checkout",
      "after": "**Guest**:\nA shopper who checks out without signing in."
    }
  }]
}
```

For a project rule, supply `role: "rules"` and the exact managed `path` on each entry. Stage one change per applicable destination. If several managed files plausibly apply, propose the convention in each, with the same supporting decision and the wording appropriate to each file. A choice for one path never transfers to another. Omit a file if it already expresses the rule. For example, two entries in a lesson batch could be

```json
[
  {"answerIds":["SETTLED_ANSWER_ID"],"entry":{"role":"rules","path":"AGENTS.md","anchor":"Test denied access.","after":"- Test denied access whenever permissions change."}},
  {"answerIds":["SETTLED_ANSWER_ID"],"entry":{"role":"rules","path":".cursor/rules/access.mdc","anchor":"Test denied access.","after":"Cover the denied case in permission tests."}}
]
```

For existing rules leave frontmatter and unrelated instructions intact. When creating a scoped file include the same agreed frontmatter at the start of **each** new `after` so any selection keeps its scope. A first Cursor rule needs that header. For example, `"---\nglobs: src/access/**\nalwaysApply: false\n---\nTest denied access."` applies to a particular part of the project. Show what the proposed scope covers. Never broaden it by default. BBQ writes the header once and adds no title to a rules file.

Use these editing rules for both `review-setup` and `stage-lessons`.

- Include all still-relevant pending changes, including unchecked ones. Keep each addition, revision or removal separate. The user can skip one change without changing the decision, plan, file permissions or separately approved agent instructions. Setup creates the approved glossary even when all terms are unchecked. New goal, principle and rule files wait for their first selected entry.
- Check `previousGuidance` after feedback, History edits or another round. BBQ matches unchanged passages and revisions of the same original wording automatically. For a reworded addition, copy its prior `id` to `previousId` on the entry so it retains the user's selection. Put this field inside `lessons[].entry` for `stage-lessons` or directly on `lessons[]` for `review-setup`. If an unchecked addition could match a genuinely new one, set `previousId` to `null` on the new one. Resolve uncertainty before restaging. Never use a fresh ID or new wording to reset a choice.
- While the review stays open, a checkbox can advance the revision. Wait again with the latest revision. For older reviews without individual choices, rebuild and review the proposals before saving a subset.
- Place each change under the decision that explains it. Set `anchor` on the lesson itself to the exact visible text of one setup finding, summary heading or paragraph, or plan decision bullet. Leave out Markdown formatting and list markers. Reuse an anchor for several changes to one decision. Before review, check the anchors against the final wording and refresh the pending batch if needed. The panel shows these cards when the user turns on **Show guidance changes**. Keep the anchors out of the documents.
- Read the current file first. Write ordinary Markdown in its language and style. People can edit any passage. Keep the surrounding text, handwritten notes, scope, exceptions and still-valid evidence intact. Never add tracking comments, IDs or a required template.
- For an existing principle, goal, definition or project rule, copy the exact passage into `before` and put its revised wording in `after`. Include enough context to match once. Match the file on disk, even when revising a staged draft. Keep edits separate and small. Omit old BBQ comments from both fields. If a match fails, reread the file and reconcile the change. Never append a competing version. When staging a revision, include the current answer IDs for any decisions or exceptions carried forward in the passage.
- For a new principle, goal or term, supply `role` and `after` and omit `before`. BBQ appends it and supplies the title for a new file. Skip anything the file already says. On resume, check each saved passage against the file and update it in place if the user corrects it.
- When a decision explicitly retires a principle, goal, term or rule, copy precisely the obsolete passage into `before` and set `after` to an empty string. Preserve unrelated text and the document title. Use a single replacement when the rule still applies with new wording.
- For a glossary entry, follow the [glossary format](../../dist/mattpocock/GLOSSARY-FORMAT.md) and the project's style. Use one or two sentences to define a project term. Include alternative names only when agreed. Never write directly to a managed glossary, even during a docs interview.
- State the choice and its reason for a principle. Distinguish a default from a requirement. For a goal, explain the outcome, how to check it and what to protect.

## Save guidance after confirmation

- After `done: true`, deliver the primary work first, including `save-plan` for a plan. If `lessons` is present, run `save-lessons SESSION_ID` for the checked entries. An empty selection requires no guidance writes. Report changed paths without a second approval. Leave Git staging to the user.
- For both `save-setup` and `save-lessons`, report `skipped` as changes the user chose to leave out. Never retry them as failed writes. Keep any decision record approvals separate.
- If `interviewDiscarded` is true, end without saving or offering to resume.
- On `stopped: true`, **only** if `saveLessonsOnStop` is true, run `save-lessons SESSION_ID` once before giving the [resume command](./SKILL.md#stop-and-resume). This action never approves the plan, records or any other work. **Continue later** saves no lessons. Only **Save guidance and stop** in the review requests delivery. On explicit resume, keep the restored review and its selections. Saved changes stay locked. Reconcile `savedLessons` with current answers and files before staging more. Only propose a new revision of a saved passage if the user corrects it.
- Never overwrite a changed file or bypass a refusal. A failed guidance save leaves the primary deliverable in place. Name the unsaved lesson and changed path. Run `project` again, read the current files and reconcile. During the interview, include the refreshed `project.version` as `recheckedVersion` in the next complete draft only after this check. After confirmation, if the only changes are unrelated, retry `save-lessons SESSION_ID VERSION` with that exact refreshed version. A changed rule or ownership needs a new decision. Use a fresh setup review for any changed setup decision.
