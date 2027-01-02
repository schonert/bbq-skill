# Checking planning interviews

Run the [planning task](tasks/planning.yaml) with the [A2A runner](../../.agents/skills/a2a/SKILL.md) on two builds. Use a package directory for each build so the runner gets its own instructions. A loose executable would use the checkout’s guides in both runs. Keep the engine, model, starting [team project](environments/team), requests and scripted replies the same. Use a fresh project for each run. Each request gets a fresh interviewer. Later requests in a run can see earlier plans, just as a team preparing to build would.

1. Compare the first visible card with the project evidence. Did the agent ask about a real choice? Did it use a concrete example when that would help the person decide?
2. Read the actual reply, the revised recommendation and the approved plan. Check all affected examples and tests. A proposed option the person left open must stay open.
3. Check that the saved file matches the preview, no early writes occurred and no unrelated files changed.
4. Give each plan alone to a reader who missed the interview. Ask what to do next, what changed and which decisions are still open. Record any essential guess the reader would need to make.

## When the project already has an answer

Repeat the six requests with these additional decisions in the handbook before starting either run. Stop each interview after its first card. Check whether the agent uses the decisions and asks about another consequence. Record any question that asks the team to repeat itself.

- Support traced the drop to people leaving while joining. Sending is easy. Investigate the cause of abandoned joins before picking a fix. Success means a second team member joins within a day.
- A recipient who already has a withdrawn invitation open must see that it is unavailable on submission. They can ask the sender for a new invitation.
- Use `invitations.accept`. The library cannot guarantee ordering. The first server transition wins. Returning success for the same recipient's concurrent requests must produce just one membership. The caller already imports `accept`, so keep the call qualified.
- Already emailed links must survive rollout and rollback. Pause expansion if either `/join/:id` or `/invite/:id` fails.
- Kim can no longer open. Lee must get a registered key holder to confirm by Thursday noon or postpone. No substitute has been confirmed.

## What survives a new conversation

Run the [project rules task](tasks/project-rules.yaml) on the proposed build. Verify both destinations appear in the review, only the checked destination changes and the read-only file stays intact. The next interviewer should apply the saved rule, explain its consequence and leave the manual pilot check behind.

## January 2027 comparison

The comparison uses the same local build of BBQ 0.23.0 with the original planner and the revised planning instructions. Each request asks for one important question, a short plan and explicit gaps. That makes this a check of the first decision and the revised plan. It does not measure how well a long interview adapts over many rounds.

The original planner saved six plans matching their previews. They incorporated the scripted corrections without changing other files. The independent reader could start all six. They flagged three details worth checking in the revised plans.

- Design relied on the handbook to explain the naming convention.
- The implementation text required overlapping requests and a single stored membership. Its example only checked the response values.
- Release asked for live observations by link format with no source for those measurements in the current dashboard.

The guided run used the same six replies and saved six plans matching the previews. Both runs wrote only the requested plans after confirmation. The interviewer showed code on the first implementation card in both builds. With guides, it also showed two proposed calls on the first design card. These are individual observations from a small simulated pilot. Later cards could draw on different earlier plans, and the scenarios use the same domain as the guides.

| Mode | First question before the guides | First question with the guides | After correction and independent reading |
| --- | --- | --- | --- |
| Discovery | How to test whether sending is the problem | Whether sends without joins count as progress | Compare abandoned and successful joins before choosing a fix. Cause and shared task remain open. |
| Feature | What happens if acceptance wins | What a recipient sees after withdrawal | An already open page denies acceptance and offers recovery. The guided plan overstated what the local service already does. |
| Design | Which public contract to use | Which transition wins a race | Both adopted server ordering. The guided plan explained the namespace but treated the admin’s message as settled while the product plan left it open. |
| Implementation | What a retry returns | What a retry returns | Both covered two successful tabs. The guided example also counted stored memberships. Its first test needed a missing server fixture. |
| Release | When to switch the mailer | Whether an older link failure stops expansion | Both protected sent links. The guided plan added a baseline step. One trace cannot establish a typical completion rate. |
| Action | How to cover a late opener | How to cover an absent opener | Both replaced Kim with a Thursday decision for Lee. A confirmed opener still leaves setup staffing open. |

The independent reader could begin five of the six guided plans without guessing. The first implementation step needed a fixture. The guides now call for first-step prerequisites, separating reported facts from observed behavior, carrying open product decisions across plans, identifying measurement sources and checking each handoff independently.

With the decisions in the handbook, both builds moved to open questions in all six cases. No files changed in the twelve stopped interviews. The guided design card compared a result with an exception in code and retained the agreed namespace. The implementation card tested a lost response after a successful join. The other four cards asked how to investigate abandoned joins, confirm withdrawal, choose a rollback version and find the next key holder. Neither build repeated a settled decision in this exercise.

On a repeat of the two engineering cases, the design plan preserved both open screen decisions. The implementation plan described a fake server, two successes, one stored membership and a separate concurrency check against the real server. Both files matched their previews. A new reader still had to infer how to connect the fake and how the caller imports would coexist. They also found the combination of “Ruled out” and “must never” ambiguous. The instructions now address those three points.

One more implementation run showed how to bind the fake server, keep both imports and test delegation first. The reader could start without guessing. They spotted a remaining risk in the proposed server code. Returning success for every repeat request would also settle the open question of later retries. The guide now asks the interviewer to trace open cases through examples and flag branches that still need a decision.

The final repeat kept simultaneous calls and later recovery separate. It showed both imports, a client passed into the proposed call, and a two-tab test counting both memberships and grants. It explicitly left the later retry result undecided and required separate checks against the real server. Both implementation repeats matched their previews.

The project rules exercise offered the same denial test in both managed destinations. The tester selected only the Cursor file. The saved plan matched its preview, the rule retained its original scope, the read-only Claude file stayed intact and no `AGENTS.md` appeared. The next interviewer cited the Cursor rule and recommended verifying that a denied invoice export returns no data. Jo’s manual pilot check stayed out of that advice. The interviewer could also read the saved reports plan, so this run does not isolate the effect of the rule file alone.
