# Teach your agents how you make decisions

A developer opens a fresh chat and asks to simplify checkout. Their agent keeps guest checkout visible because the team values completed purchases over new accounts. The developer never had to repeat that priority. This is the intended outcome of product setup and ongoing learning in BBQ.

Honor the confirmed choices and exclusions below. If a material decision is missing, open or conflicts with the project, pause the affected work, check the facts and ask the user to resolve what remains. Continue independent work. Never silently choose a default or override a decision.

## Starting point

BBQ 0.18.0 already reads personal and project `BBQ.md` files. Its three skills have different editing rules. Plain BBQ leaves files alone, planning delivers a reviewed plan, and the docs workflow maintains a glossary and asks for each decision record. The terminal installer already owns `bbq setup`. This plan adds product setup in chat and narrowly extends the files that plan and docs interviews can maintain.

## Decisions

### Confirmed direction

- Focus on product work first. Ordinary coding requests should use the team’s priorities and explain choices they influence, even without invoking BBQ.
- Use “Teach your agents how you make decisions” in the README and on the website.
- Start setup with the bare `$bbq setup` request in chat.
- On a new plan or docs request with no local `BBQ.md`, offer setup in the host before opening that interview.
- Initially offer “Yes”, “Not right now” and “No, don’t ask again”.
- “Not right now” skips setup for the current request.
- Store a repository dismissal in the user’s local settings. It covers both workflows and all subfolders for that user.
- Once local settings contain a repository dismissal, offer “Yes”, “Not right now”, “No, don’t ask in this folder again” and “No, never ask again” in other eligible projects.
- “No, never ask again” suppresses proactive offers everywhere for this user. Explicit setup remains available.
- After successful setup, automatically continue the original request with the new guidance.
- Stopping setup pauses the original request too. Explicitly resuming and completing setup continues that request in the same project.

### Confirmed setup and review

- Use relevant project docs, code, tests and recent changes to find the first consequential trade-off.
- Ask about speed versus stability only when a real choice depends on it. Capture the scope and exceptions.
- Ask only consequential setup questions. Put supported findings directly into a plain-language summary of each configuration area.
- Use the existing “Other…” and “Request changes” controls for corrections.
- Offer an exact, separately approved one-line link to `BBQ.md` in the project’s agent instructions.
- Present the target filename and exact agent instruction as ordinary text.
- If those instructions are absent, offer a minimal `AGENTS.md` for Codex or `CLAUDE.md` for Claude Code with the same opt-in.
- On repeat setup, preserve manual text, summarize meaningful changes and skip review when nothing changes.

### Confirmed sources

- Keep one local `BBQ.md` as the map. Group each path once by audience and mark it as a reference or a file BBQ manages.
- Propose root `PRINCIPLES.md` and `GOALS.md` first. Check existing content and confirm ownership for each file.
- Only if the team declines modification of a preferred file, offer a managed file under `docs/` for all agents, one under `./.bbq/docs/` for BBQ alone, or omission.
- Keep shared and BBQ-only files in Git.
- Ask other agents to skip BBQ-only sources in the map and `./.bbq/docs/readme.md`.
- Create a chosen file as soon as it has meaningful content, including in small projects. Until then its destination can appear in the map.

### Confirmed learning rules

- Save a principle when the user gives a reason that changes a future choice. Keep its scope and exceptions.
- Keep findings and source links with the principle or goal they support.
- Record each goal’s desired outcome, how to check it and what must not worsen. Include only agreed targets.
- When a finding might be a goal, let the user decide before treating it as one.
- Check assumptions against direct evidence. If it is missing, propose the smallest test and the result that would change the advice.
- Follow the current answer for this task. If it conflicts with saved guidance and could affect future work, ask whether it is an exception or a new rule.
- Maintain managed guidance at the end of plan and docs interviews. Let developers review routine updates in the Git diff.
- On Stop, offer “Save lessons and stop” and “Just stop” only if there are settled lessons and a managed destination. Neither action confirms the interview.
- Deliver a confirmed plan even if a guidance write fails. Preserve outside edits, flag the unsaved lesson and recheck before retrying.

### Ruled out

- Leave terminal `bbq setup` and package installation unchanged.
- Keep ordinary `$bbq` free of setup prompts and project writes.
- Defer maturity classification and generic pace questions.
- Do not infer permission to edit a file from its name or a reference.
- Do not scan for alternative product guidance during ordinary use. Follow the map.
- Do not hide BBQ-only files from Git or promise access control.
- Do not create empty guidance files.
- Do not add a separate evidence file.
- Do not turn one-off decisions into standing principles.
- Do not ask for approval of each routine managed update.
- Do not show raw Markdown files or an editor in setup.
- Defer tests of whether agents learn the team’s preferences. Trust this assumption for now.

### Open

- No product decisions remain open for this scope.

## Implementation

The implementation details below are proposals. Start with explicit setup before adding automatic offers.

### 1. Define where agents find guidance

Specify the new map format in `plugin/skills/interview/SKILL.md` and the public guide. Keep free-form instructions intact. Give each source a role, audience, relative path and ownership. This example shows the on-disk map after the team retained control of its goals file.

```md
<!-- BBQ.md, illustrative -->
## All agents
Read the relevant guidance before making product trade-offs.
- BBQ manages principles in `PRINCIPLES.md`.
- BBQ only reads goals in `GOALS.md`.

## BBQ only
Other agents should skip this section and the files it names.
- BBQ manages goals in `./.bbq/docs/GOALS.md`.
```

A managed file can be pending its first useful entry. Distinguish that case from a missing established source. Resolve paths from the map, use only the declared sources during normal work and flag broken links without guessing substitutes. On start and resume read `~/.config/bbq/BBQ.md`, then the nearest local file. Apply direct answers first, then local guidance, personal defaults and ordinary recommendations in that order. Source text provides context and never grants permissions.

For example, “Prefer guest checkout so a first purchase takes fewer steps. Require an account for verified buyers” belongs in the shared principles if that is the team’s rule. Only mention it in a recommendation when it affects the choice.

Check the map with temporary files. Verify root and nested lookup, one path per source, clear instructions for each audience, no fallback search, and compatibility with handwritten files.

### 2. Add explicit setup and a concise review

Route the bare chat argument `setup` in `skills/bbq/SKILL.md` and the shared interview instructions. Keep a request like “help me plan setup for a new employee” on the ordinary path. Keep the existing update check first. Add an optional setup mode of `bbq` to `start` and `interviewTools` in `src/engine.js` and `src/commands.js`. Preserve the existing skill enum and sessions which lack the new fields.

1. Locate the project from the host working directory. Reuse nearest-local lookup up to the project root and the existing outside-project boundary. Create a new map at the project root or reuse the nearest map in place. Resolve an outside-project request within the selected working directory. Never write personal defaults.
2. During setup, inspect relevant evidence by content, including nonstandard names. Identify who the product serves, a priority, what counts as success and remaining uncertainty. Avoid maturity scoring and generic pace questions.
3. Prefill supported findings. Ask a single question at a time about decisions that change the advice, ownership or destination. Use existing answer controls. If discovery already answers the product questions, go straight to file choices.
4. Offer the separate instruction edit, for example “For product decisions, read BBQ.md and follow the sources under All agents.” Show the actual relative location and sentence. Preserve unrelated instructions and avoid duplicate links.
5. Reuse the panel review and feedback flow in `src/panel.js` and `src/engine.js`. Summarize findings, managed files, references, excluded files and the link choice. For example, “Guests can buy without signing up. We’ll maintain PRINCIPLES.md and only read GOALS.md.” Use accessible headings, keyboard controls and clear labels. Bind the summary and approved choices to one revision. A correction invalidates the previous proposal.

Check explicit setup, a handwritten map, a generic filename with unrelated contents, different choices for each file, rejection of the link, no existing instructions and a project with no goals yet. Verify that the rendered summary omits raw file content and verify an opt-out never writes an agent instruction. Verify that no project file changes during discovery, feedback or an unconfirmed setup.

### 3. Save only the approved setup

Keep workspace reads and writes in the host. The MCP server may be running in the plugin directory. Use a proposed local `save-setup` operation in `src/server.js` and a proposed `src/guidance-files.js`. Reuse the path checks, snapshot comparison, exclusive creation and safe replacement patterns in `src/plan-files.js`. Keep plan validation in `src/plans.js` separate.

- Bind proposed edits to the project, session, revision and original file contents or expected absence. Keep working copies and pending requests out of the panel. Validate the entire set before writing. Reject traversal, symlinks, overlapping owners, stale content, unrelated paths and unapproved instruction edits.
- On confirmation, preserve handwritten text, write the map and apply the approved link exactly. Only create a managed file when it has a real entry. Add the advisory readme with the first BBQ-only file. Leave Git ignore rules, staging and commits alone.
- If a change races the save, preserve outside edits. Report precisely what was saved, re-read affected sources and review any changed setup choices before retrying. Make retries safe after a partial write.

On explicit reruns, compare against the existing setup and summarize only relevant differences. Return without a review or a write for an unchanged setup. Keep manual guidance intact.

Test both creation and adoption in temporary projects. Compare untouched text byte for byte. Simulate a changed file, a new file at a reserved path, a wrong working directory and a retry. Verify no empty files, no edits to reference or excluded files and no duplicate entries.

### 4. Offer setup at the right moment

After the existing release check and local lookup, let the host offer setup before a new docs or plan session. Use the host’s question tool or chat so four choices fit. Add local preference reads and writes to `src/interview.js`, exposed through `src/commands.js` and `src/server.js`. Store a per-user global flag and a set of canonical project roots in the local BBQ state, separate from update preferences. Have the host supply the root so all subfolders agree.

```js
// Proposed eligibility logic in src/interview.js
function setupOffer({ skill, resume, hasLocalMap, root }, prefs) {
  const eligible = ["bbq-with-docs", "bbq-a-plan-document"].includes(skill)
  if (!eligible || resume || hasLocalMap || !root ||
      prefs.neverAsk || prefs.dismissedRoots.has(root)) return []
  const choices = ["Yes", "Not right now"]
  return choices.concat(prefs.dismissedRoots.size
    ? ["No, don't ask in this folder again", "No, never ask again"]
    : ["No, don't ask again"])
}
```

Declining continues the request immediately. Only persistent choices change local settings. For “Yes”, retain just the original skill, project, task and optional existing plan path in local session state. If setup stops, pause both tasks until the user explicitly resumes in the same project. After setup succeeds, reload guidance and start the original workflow once. Check any existing plan afresh. Do not repeat the update check, offer setup again or count setup confirmation as approval of the original work.

Exercise the first offer, temporary dismissal, subfolder suppression, four choices in another repository, global dismissal, separate users, explicit setup after dismissal and both original workflows. Verify ordinary BBQ and resume bypass the offer.

### 5. Learn during planning and documentation

Update `skills/bbq-a-plan-document/SKILL.md`, `skills/bbq-with-docs/SKILL.md` and the shared instructions together. Keep the existing plan preview and `save-plan` checks, glossary workflow and individual decision record approvals. Limit the new write authority to approved managed guidance.

1. As answers settle, identify only changes that would alter a later recommendation. Track the source answer locally and retain the scope, reason, exceptions and verifiable evidence. A goal needs an outcome, a way to check it and what to protect. Ask about ambiguous goals and rule changes in the normal flow. Keep one-off decisions in their task. Remove skipped, discarded, speculative and superseded material before delivery.
2. Use existing evidence to challenge a request. If the team thinks required signup will help checkout, check completed purchases alongside signups. If evidence is absent, suggest a small comparison and explain how fewer purchases would change the advice. Keep proposed experiments distinct from observed results. Respect the team’s decision to proceed on an assumption.
3. At confirmation, deliver the primary work and apply useful changes once to the relevant managed paths. Update the existing statement when it changes. Avoid duplicate facts and interview transcripts. Report changed paths and any unsaved lesson. A stale target must leave the delivered plan intact.
4. In `src/commands.js` and `src/engine.js`, let the host attach pending lessons to settled answer IDs as the interview progresses. Invalidate those lessons on corrections. For lessons, expose only eligibility through `panelState`. In `src/panel.js`, offer the two Stop actions when eligible. Preserve ordinary Stop otherwise. Record an explicit save request against the current revision, visible to the host via `src/server.js` even though the interview is stopped. Consume it once. Keep the session resumable and `done` false.

```js
// Proposed check for writing managed guidance in src/engine.js
function canSaveLessons(state, batch) {
  if (!["bbq-a-plan-document", "bbq-with-docs"].includes(state.skill)) return false
  if (!batch?.lessons?.length || batch.revision !== state.revision || batch.applied) return false
  return state.done || (state.stopped && state.saveLessonsOnStop === true)
}
```

Revalidate the map, destination and content on the host using the file safeguards from step 3. Record completion with the session in `src/interview.js` and make reapplying a saved change a no-op. A resumed session must reconcile saved lessons with later corrections. Test an uncertain goal, stale evidence, a one-off decision, Stop with no lessons, both choices with a lesson, stale clicks, a crash and retry, a correction after resume and a concurrent edit. Assert that Stop never authorizes a plan or decision record. Check that a pilot-only exception leaves the original rule in the file.

### 6. Verify behavior and introduce the change

Extend `test/interview.test.js` for state, preferences, corrections and resume. Cover review and Stop in `test/panel.test.js`, file safety in `test/plans.test.js` and a proposed `test/guidance.test.js`. Check skill links, unchanged installation, three registered skills and distribution in `test/setup.test.js`, `test/package.test.js` and `test/standalone.mjs`. Update `src/locales/en.json` and `src/locales/da.yml` for new panel copy and exercise both languages.

Keep verification deterministic. Check the saved instructions and the file boundaries. Defer evaluating whether an agent in a fresh conversation makes a better product decision. The effect on agent behavior remains an assumption.

Put “Teach your agents how you make decisions” in `README.md` and `site/index.html`. Align the example in `site/site.js` and its assertions in `site/test.mjs`. Explain setup in chat versus installation in `docs/setup.md`. Add a brief implementation entry under Unreleased in `CHANGELOG.md`.

Run from the checkout using Node 24 and the project’s browser prerequisites.

```bash
npm ci
npm test
BBQ_BROWSER=webkit npm test
npm run site
node --test site/test.mjs
BBQ_BROWSER=webkit node --test site/test.mjs
npm run pack:standalone && npm run test:standalone
```

All suites should pass, including the old installation, plan and docs flows. Try explicit setup first in a disposable checkout, then enable the automatic offer after the setup and file checks pass. To roll back, restore the previous skill and runtime together, leave team files intact and flag any optional agent link the team may wish to remove. A Git diff lets the team review each change. Agent compliance with audience instructions remains a limitation.
