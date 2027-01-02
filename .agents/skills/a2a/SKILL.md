---
name: a2a
description: Run private BBQ agent-to-agent tests for setup, docs, plans and product guidance. Evaluate a build with an independent interviewer and private MCP client across sessions.
---

# Run a BBQ agent-to-agent test

Use A2A to judge the interviewer's advice, the quality of the saved work and what a new conversation learns from it. Run the scripted Playwright UI tests with `npm run test:e2e`.

Act as [coordinator](references/coordinator.md). Prepare a private project and start one [A2A runner](../../../.codex/agents/a2a.toml) for the entire scenario. Wait for its final account, then evaluate the saved evidence independently. The [MCP runner](references/tester.md) handles all requests, host questions, reviews and deliveries. Each request gets a fresh interviewer.

Keep acceptance criteria with the coordinator. Use fresh contexts and neutral worker names. Keep this skill, task files, evaluation, tester preferences and prior messages out of the interviewer's context.

## Rerun a task

Use `$a2a growth` to see how guidance evolves across sessions. Use `$a2a list` to list [tasks](../../../test/spec/tasks) without starting workers. Use `$a2a all` for every named task, including the independent runs against pre-existing guidance.

| Task | What the coordinator checks |
| --- | --- |
| `research` | Use an existing glossary and counter procedure on the first card without BBQ setup |
| `setup` | First setup, shared files, optional agent link and unchanged second setup |
| `setup-existing` | Read-only team goals and a corrected checkout plan |
| `setup-stop` | Cancel setup before delivery |
| `setup-offer` | Accept setup during a plan, keep goals private and stop the resumed plan |
| `setup-dismiss` | Defer setup once and then dismiss it across both docs and plan requests |
| `docs` | Define a term and refine both the pickup principle and the collection goal |
| `plan` | Update both rules for closures and keep a later sign move out of guidance |
| `planning` | Check the first question and the revised plan for each of the six planning modes |
| `project-rules` | Select one of two destinations and check whether a fresh interviewer uses only the lasting convention |
| `growth` | Run setup, docs and plan in order in one initially empty project |
| `learn-default` | Correct a standing policy and apply it at a different branch |
| `learn-exception` | Keep a Saturday exception local while learning a better goal |
| `learn-revise` | Save guidance on Stop, change the saved rule on resume and check the reason behind later advice |
| `learn-docs` | Keep glossary changes pending across Stop and resume |
| `learn-plain` | Save principles, goals and terms in a plain interview and use them in the next one |
| `learn-readonly` | Honor an explicit request to leave all files alone in a plain interview |

Use **`$a2a learn`** for the paired experiment. Run `learn-default` and `learn-exception` separately on the same build. Both start with the same stopped interview and get the same follow-up request from a new conversation. Only the scope of the correction changes. Compare the first recommendations and saved guidance using the [coordinator guide](references/coordinator.md).

For a custom case, separate the ordinary request from the tester's preferences and the coordinator's acceptance criteria. Use the same format as a single task. To add a repeatable case, save it under `test/spec/tasks/<name>.yaml`. A `sequence` reuses other tasks' steps in its own starting environment.

## Choose a starting point

Use the requested build. By default the runner builds current sources in a fresh system temp directory. A path can select an unpacked BBQ package with its own skills, a bundled `bbq.cjs` next to `panel.html`, or a standalone executable. Loose files use this checkout's skill instructions. Use Node 24 or newer and the repo's installed dependencies. The runner connects to the selected build over MCP on standard input and output. Only the UI tests require a browser.

Choose the closest [environment](../../../test/spec/environments) when the task leaves it open.

| Environment | Starting project |
| --- | --- |
| `empty` | No files. Use for first setup or a new plan. |
| `printshop` | A glossary and counter procedure without a BBQ map. |
| `context-no-principles` | Market research, handwritten goals and a checkout plan. No map or principles. |
| `managed` | A library with shared principles and BBQ-only goals. Use for review or changing a saved lesson. |
| `workshop` | A studio with an immediate seat-release policy, an imperfect measure and unapproved proposals in the desk notes. |
| `team` | A browser invitation pilot, a small working module and a workshop commitment. |
| `access` | Two managed rule files, a read-only rule and an existing download permission. |

Add a case by placing its starting files directly under `test/spec/environments/<name>/`. Nested directories and hidden files are copied. Links are rejected and `.gitkeep` is omitted. Use fictional data. Keep test instructions outside the project.

## Prepare a stopped interview

Use `resume: workshop` in place of the first step's `request`. The [session file](../../../test/spec/sessions/workshop.yaml) supplies up to six normal cards, the number of initial recommendations already accepted and a private tester brief. The selected build creates and stops the interview inside the run. Only the public title, questions and actual history reach the interviewer. Use the original skill and `resume: previous` for another step after an explicit Stop. A normal `request` starts a fresh conversation.
