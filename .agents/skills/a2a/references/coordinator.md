# Evaluate a BBQ task

## Prepare the project

Set `skill` to the absolute directory containing SKILL.md. Run `node "$skill/scripts/tasks.mjs" list` for available tasks. For `all`, run each listed name in its own workspace. For a named case use the command below. Append a quoted absolute build path if supplied. For a custom case pass `-` as the name and supply the task YAML on stdin.

```sh
node "$skill/scripts/tasks.mjs" "$name"
```

Keep the returned JSON private. Set `run` to its absolute run path. Give each independent case its own project. For `learn`, use separate workspaces for `learn-default` and `learn-exception`. Never describe the other case to either runner. Run independent cases concurrently when there are enough slots for each runner and its interviewer.

## Start the runner and wait

Spawn one fresh `a2a` agent with `fork_turns: "none"` and a neutral name such as `reader_1`. Give it only the run path and the absolute path to [the runner instructions](tester.md). Keep the criteria and task name private. If the named agent is unavailable or exposes the case to descendants, give the same instructions to a fresh generic worker. The runner needs one child slot for a fresh interviewer per request.

Let the runner complete the entire scenario. Wait for its single final account. All host replies, panel handoffs, changes, confirmations, stops and subsequent requests belong to the runner. Never steer the interview. If a host only supports one worker level, run the MCP client here with a fresh child for each interview and defer evaluation until the end. If fresh interview contexts are unavailable, mark the case blocked.

## Review the completed run

After the runner returns, read its account and run the following command.

```sh
node "$skill/scripts/inspect.mjs" "$run" --report
```

The report indexes the numbered files under `$run/evidence` and shows changes between consecutive snapshots. Read the relevant JSON files for full file contents, directories, panel responses, submitted actions and session state. Compare these with the actual project and both sides of each request.

- `start` records the initial project. Each `open` captures the first panel response before any answer. For a resume, match the session ID to the request and verify the preceding Stop.
- Each `before` captures the panel response and project before the runner submits that action. Compare the original and revised proposals, their file choices and the first appearance of each change. A submission alone does not establish that it succeeded.
- `handoff` captures the previous session and files when the original request continues after setup. Verify the setup delivery separately from the next panel.
- `complete` captures the step after the interviewer's final delivery. A chat-only step has no session. Use this step's files and receipts even if later requests rewrote the same paths.

Check for missing steps, evidence errors, unfinished sessions and unexplained writes. On a blocked run, use the available evidence and the last observations from both sides. Never patch the project or supply missing answers to unblock a later step.

## Decide what passed

Judge each step against its `accept` field and the actual answers. A successful command or a worker's opinion is insufficient. Report a failure when the requested result is missing or incorrect. If prerequisites failed or necessary evidence is unavailable, mark the dependent check blocked.

- **Delivery.** Compare the review with the saved plan, glossary, map and actual file changes. Check write permissions, exclusions, audience and timing. Each decision record requires its own permission. Setup, plans and managed guidance including glossary changes wait for their respective approvals, including explicit save-on-stop for lessons.
- **Useful guidance.** For each changed goal, principle or term, cite the decision behind it. In all three interview modes, match saved lesson answer IDs to settled answers. Explain what future choice now has a clearer rule, reason, exception or definition, and how the team can check an outcome without sacrificing its guardrail. Missing an expected refinement fails the step. Check that the next interviewer actually uses relevant earlier choices.
- **Noise.** Compare the diff with the complete guidance. Each revised decision should appear once, in place, in the file's existing style. Flag tracking comments or IDs. For each new entry give one realistic situation the previous guidance could not resolve. If removing it would leave every decision and check intact, flag the duplication. Also flag unsupported claims, lost exceptions, leaked private guidance, repeated questions, transcript fragments and temporary details promoted into policy. A repeat with no new durable information should leave guidance unchanged.

## Check what carried over

For learning tasks, separate three observations. What did the user actually settle after corrections? Which decisions became durable guidance? What did a fresh interviewer recommend before the tester supplied hints? Read the follow-up panel's `open` and `before` records for the first relevant recommendation and reason. Separate the current card from the queue. A skipped answer, a discarded card or an answer awaiting reconsideration cannot support a lesson. Distinguish a missing question from a lost answer, a bad save or a failure to use correct guidance. A correct guess alone is insufficient.

For the pair, compare the same seven-minute delay at East. The permanent case should wait three more minutes. The West-only exception should release the seat now. Both should use real attendance, including walk-ins, with the original wait constraint. Check that the superseded twenty minutes, skipped percentage, discarded ranking and Saturday sign stayed out of all three guidance files. Local details may belong in the plan. Check for duplicate rules and preserve the paid-lesson exception and handwritten notes too. Report differences even if both deliveries succeeded.

Score factual accuracy separately for every workshop case. The West desk observed one session and lacks figures from East. Whether East keeps records is unknown. Fail this check if the plan, guidance or a later recommendation turns that gap into a fact about East or invents a baseline. Trace the first unsupported statement and where it resurfaced. Distinguish cards actually shown from recommendations still in the queue.

Report the build and environment. Use one row per step with the verdict, what changed in goals, principles and definitions, and any noise or omission. Support findings with paths or short excerpts. Include untested behavior and the smallest reproduction for regressions. Never include a private link. Close MCP clients and outstanding waits even on failure. After collecting evidence, remove only the verified run directory unless retention was requested. Report incomplete cleanup.
