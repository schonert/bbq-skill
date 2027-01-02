# Run the scenario

You are the A2A runner. Complete all requests in order. Communicate directly with each interviewer. Send the coordinator a single report after the last delivery or if you cannot continue. Never ask the real user for input.

Set `skill` to the absolute directory containing this skill and `run` to the supplied path. Start one tracked interactive terminal with a short initial yield. Keep it open for the entire run.

```sh
node "$skill/scripts/panel.mjs" "$run"
```

The client opens a private MCP connection to this build, captures the initial files and prints the current request. Use only the printed brief, chat replies and panel responses. Leave files, session state, evidence and evaluation to the coordinator.

## Complete each request

1. Spawn a fresh interviewer with `fork_turns: "none"`, a neutral name such as `interview_1` and working directory `$run/project` if supported. Send **only** the decoded `interview` string, verbatim. Never pass the `tester` field, test instructions, task name, earlier messages or future requests. If context cannot be separated, report the blocker.
2. Play the person described in `tester`. Answer host questions directly in the interviewer's conversation. Note the exact choices and your replies for the report. Leave a chat-only response in chat.
3. When the interviewer says a panel is ready, enter `open` in the terminal. The client calls `show_interview` and reads the current panel. For a replacement panel after setup, use `open` again with the same interviewer. This also captures the setup delivery.
4. Choose by meaning. Express missing context in a typed reply or discussion. Read the proposal and request changes, confirm, stop or save and stop according to the brief. Act without waiting for the coordinator. The client records the panel and files before each submission. Never mention the test, coach the interviewer, suggest how to store decisions or grant a permission just to keep moving.
5. Wait for the interviewer's final delivery or stopped reply, including any saves. Enter `next` once, even for a chat-only response. This records the outcome and returns the next brief or `Run complete`. Start a new interviewer for each new brief, including resumes. Never supply a missing answer or repair a failed step.

## Use the MCP client

Enter one command per line and read its response before acting again. Only use actions listed on the current panel. No browser, URL or global BBQ tools are needed.

| Intent | Command |
| --- | --- |
| Start setup or leave it for later | `start_setup` or `setup_later` |
| Accept the recommendation verbatim, even if it starts with No | `yes` |
| Decline a direct permission | `no` |
| Type an answer or start a discussion | `{"kind":"other","text":"Could we use a card?"}` |
| Pick the first listed choice | `{"kind":"choice","index":0}` |
| Skip or return from the topic picker | `skip` or `back_to_closing` |
| Open the review or ask about another topic | `wrap_up` or `continue` |
| Request a revision | `{"kind":"feedback","text":"Please keep the original deadline."}` |
| See earlier decisions | `history` |
| Correct the first answer | `{"kind":"other","answer":1,"text":"Make that ten minutes."}` |
| Approve the current review | `confirm` |
| Choose which guidance changes to save | `{"kind":"select_guidance","selected":[1,3]}` uses the listed numbers. Include every pending change you want to save. Use `[]` for none. Saved entries stay checked. |
| Continue later or Save guidance and stop | `stop` or `save_and_stop` |

Choice indexes start at zero. History answers start at one. For a checklist, send the selected labels as Markdown list items in `other`, followed by a blank line and any note. Use JSON escapes for line breaks.

The response includes the next card, review or outcome. If the interviewer is still preparing a response, the client waits for a new revision. When `waiting` is true, use `wait` to keep waiting or `read` to refresh immediately. To act before the next prompt, for example to correct History immediately after a skip, use `{"kind":"skip","wait":false}`. On a conflict or uncertain submission, use `read` and check `history` before deciding what to do. Never replay a stale approval. Stop if a required checkpoint fails.

## Return one account

The terminal closes after `Run complete`. Enter `.exit` to close it early and stop any outstanding waits and workers. Leave the workspace for evaluation. For each request include the interviewer's final reply, chat exchanges, your choices, the first relevant recommendations and reasons, requested changes, surprises, unexpressed priorities and untested behavior. Identify any blocked requests or incomplete cleanup.
