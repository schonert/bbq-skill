# Choose which guidance changes to save

Let someone confirm a plan, summary or setup while saving only the guidance changes they want future agents to use. For example, a single checkout decision could add two goals and revise a definition. Selecting just one goal should leave the other goal and the definition alone.

Honor the confirmed choices and exclusions below. If a material choice is missing, open or conflicts with the project, pause the affected work, check the facts and ask the user to resolve what remains. Continue independent work. Never silently pick a default or override a decision.

## Decisions

### Confirmed

- Give each proposed addition, revision or removal of a goal, principle or glossary entry its own checkbox, even when several share a decision or file.
- Treat the old and new wording of one revision as a single choice.
- Apply selection to plain BBQ, new and updated plans, BBQ with Docs, product setup and proposed edits from BBQ Review.
- Check all changes initially, including genuinely new proposals in later reviews.
- Keep guidance collapsed on a normal first review and expanded when entering review early from Stop.
- Show the selected count even when the cards are hidden, for example “2 of 3 selected”.
- Offer Clear all and Select all for pending changes in the expanded review when there is more than one change.
- Confirm saves the main work and only the checked guidance changes, even when none are checked.
- Save guidance and stop saves only checked changes and leaves the interview resumable without confirming the main work.
- Disable Save guidance and stop when no pending changes are checked.
- Keep approved setup file and access choices independent of individual entries.
- Create the approved glossary during setup even when every definition is unchecked.
- Wait to create a goals or principles file until it has a selected entry.
- Remember each selection throughout the interview, including reloads, pauses, resume and subsequent reviews.
- A new interview starts with a fresh selection.
- After Save guidance and stop, restore every card with the checkmark it had at the time of saving.
- Mark changes already written as “Saved” and keep them checked.

### Ruled out

- Unchecking a change leaves the decision, plan and answers intact.
- Hiding the cards must never change which entries will be saved.
- Rewording an unchecked change must never turn it back on.
- Neither individual nor bulk controls may uncheck or undo a saved change.

### Open

- No product decisions remain open.

## Implementation

BBQ already groups changes under their supporting decisions. The switch in `src/guidance-review.js` controls visibility. The local CLI prepares whole files before confirmation in `src/guidance-files.js`. Filtering the cards alone would still write excluded text. The following steps propose how to carry the choice through to disk.

### 1. Save one of two goals from the same decision

Start with a temporary project in `test/guidance.test.js`. Stage two goals for one answer, open the review, deselect one, confirm the plan and run `save-plan` followed by `save-lessons`. Compare the complete plan with the reviewed Markdown and the goals file with the expected single edit. Check the saved answer IDs. Repeat with neither goal selected and verify that no guidance file or map changes.

In `src/engine.js`, extend `panelState` with a unique, stable ID for each change within the interview, plus its checked and saved states. Assign IDs only to actual changes. Keep the existing answer IDs and anchors for placement. One answer can support multiple cards and their display order can differ from staging order.

Extend the `action` schema and handle the new action in `applyAnswer`. This proposed payload replaces the complete selection of pending changes in one operation.

```js
// src/engine.js (proposed action schema)
z.object({
  kind: z.literal("select_guidance"),
  revision,
  selected: z.array(z.string().uuid()).max(32)
}).strict()
```

Accept unique pending IDs from the active review only. Reject unknown, duplicate, saved or stale choices. An empty array clears the selection. Store the result in the interview through the existing revision check. On `confirm` or `save_and_stop`, freeze the checked pending IDs and their exact entries for that revision. Reject a save-only request with no eligible changes. Selection alone grants no permission to write.

In `src/guidance-files.js`, have the local CLI validate the original workspace, source map and file versions and rebuild the authorized subset with `prepareLessons`. Never write the original full draft after a partial selection. A confirmed empty selection requires no lesson delivery. Keep `src/plan-files.js` independent. A failed guidance save must leave a confirmed plan in place.

### 2. Carry selections through corrections

Keep selection history separate from the drafts cleared by `reviseReview`. Match identical proposals across staging by destination, role and original and proposed wording, ignoring card order and anchor text. For an edit, the same unique original passage identifies a revision. For reworded additions, extend `lessonDraft` and `setupDraft` to carry the previous change ID through `stage-lessons` or `review-setup`. Require the interviewer to identify a revised addition when an unchecked proposal might otherwise look new. Validate that it belongs to this interview and subject. Require clarification for ambiguous matches before publishing the replacement review.

Expose only the prior proposal details needed to reconcile IDs through `agentView` in `src/server.js`. Keep file drafts private. Revalidate supporting answers after History edits and honor `retain`. Expire obsolete proposals and authorizations. Clear selection history on discard.

In `test/interview.test.js` and `test/guidance.test.js`, uncheck a 90% target, request 80%, move the card and add a new goal. The 80% target stays unchecked and the new goal starts checked. Test reload, History, early review and Back, another round, Continue later, resume and a stale confirmation from another tab. Verify the decision and answers survive a checkbox click unchanged.

### 3. Preserve setup choices and make retries safe

For setup and edits requested from BBQ Review, retain the approved source choices, exclusions and agent instruction approval privately. Rebuild the proposal with `prepareSetup` using only selected entries. Recompute file creation, the map and any BBQ-only advisory. Preserve separate approval for agent instructions and return the pending request once, even if the filtered result needs no writes. Leave the read-only review and deferred setup paths unchanged.

For both save paths, persist the exact selected file drafts and their before and after hashes locally before the first file write. Use `openStore` in `src/interview.js` to commit that preparation, then serialize delivery with `deliver`. Check the same approval again inside delivery. This lets a retry recognize an already written file after a crash. Keep project access in the local CLI.

Reuse `writeLessons` and `editMarkdown` against one verified original. Preflight every target, preserve unrelated text, reject ambiguous or overlapping edits and write the map last. Retain the current recheck procedure for unrelated external edits. Never retry with the full proposal or redirect writes after an ownership change.

Extend `test/guidance.test.js` with additions, replacements and removals in the same file, a changed source, a partial write and two saves. Assert no duplicate additions or unintended deletions. With all setup entries unchecked, verify an approved empty glossary, pending goals and principles, unchanged reference files and no unnecessary advisory. Verify normal interviews never create an unchecked destination.

### 4. Restore the complete review after saving and stopping

Today `saveGuidance` clears the batch and `savedLessons` omits removals and previous wording. Preserve the reviewed cards, order, original wording and selections separately from delivery receipts. Mark a change saved only after successful delivery. Retain the existing `savedLessons` receipts for written entries only. Clear `saveLessonsOnStop` after delivery and recheck pending passages against the refreshed files before the next write. A fresh review is necessary to correct an already saved passage.

On resume, reopen the guidance cards. Count pending selections separately from saved changes. For example, after saving a goal and leaving two definitions unchecked, show “1 saved” and “0 of 2 selected”. Confirm can still finish the plan. No saved item can enter a second delivery.

```js
// src/engine.js (proposed selection logic)
const pending = changes.filter(change => !change.saved)
const selected = pending.filter(change => change.selected)
const hasPendingSelection = selected.length > 0
```

Check these transitions in `test/guidance.test.js`, then extend the Save guidance and stop scenario in `test/e2e.test.js` after step 5. Assert that the first save leaves `done` false and cannot save the plan. Resume, verify all three cards, select one definition and confirm. Only that definition and the plan should be written now. Repeat with a saved removal and a failed delivery. Check that Continue later writes nothing and discard leaves prior writes intact.

### 5. Connect the panel controls

In `src/guidance-review.js`, add a native checkbox to `cardFor` with a label identifying the role, action and passage. Keep the type tooltip independent. Retain the single term heading and paired wording on glossary edits. Use `guidanceReview` for the count, switch and bulk controls. Keep unchecked text legible. Disable saved checkboxes and show the Saved label.

In `src/panel.js`, connect `review` to the selection action through the existing embedded and browser transports. Serialize quick changes and wait for acknowledgement before allowing a save. On failure, show the error and reconcile with the server before enabling confirmation. Adjust `accept` so selection updates preserve expansion, scroll position, focus, the plan diff and any feedback draft. Keep a stable `reviewRevision` for that draft. A selection update must not trigger a new interview question.

Update `src/guidance-review.css` so the count wraps instead of disappearing below 21rem. Keep checkbox and tooltip touch areas separate. Add matching English and Danish strings in `src/locales/en.json` and `src/locales/da.yml`. Use `test/panel.test.js` to check keyboard and touch, accessible names, count announcements, rapid toggles, clearing and restoring all, collapse and reopen, narrow phones and saved cards. Verify saved cards resist Clear all, Confirm works at zero, and hiding the cards leaves the selected IDs unchanged. Show no selection controls when there are no proposals.

### 6. Verify and release together

Update `plugin/skills/interview/product.md`, `plugin/skills/interview/SKILL.md`, `README.md` and `docs/setup.md` to explain selection, restaging and resume. Distinguish intentionally skipped entries from failed writes in delivery reports. Keep decision record approvals separate. Check plain BBQ, docs, setup, requested guidance edits and both plan modes. A deselection must leave the approved plan edits byte for byte intact. Update `CHANGELOG.md` under Unreleased when implementing.

Exercise both panel transports. Update `.agents/skills/a2a/scripts/panel.mjs` and `test/a2a.test.js` so the private test client can select visible changes without passing internal IDs. Retain the existing pre-review save path for that client and enforce any prior deselections there as well. Verify the sample cards in `site/capture.mjs`. Run these checks from the checkout with Node 24 or later and the project’s browser prerequisites.

```bash
npm run bundle
node --test test/interview.test.js test/guidance.test.js test/a2a.test.js test/locales.test.js
npm test
BBQ_BROWSER=webkit npm run test:e2e
```

All checks should pass. Include older paused sessions in coverage. Preserve existing approval for already confirmed batches. For unconfirmed legacy drafts without enough information to select safely, rebuild and review them before a partial save. Ship the panel, engine, CLI and instructions together. If rollback is needed, keep partial approvals out of older whole-batch writers and preserve project files. Reconcile unfinished sessions with a compatible build before retrying.
