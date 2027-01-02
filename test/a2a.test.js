import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { panelRun } from "../.agents/skills/a2a/scripts/panel.mjs"
import { connect } from "../.agents/skills/a2a/scripts/session.mjs"
import { pausedTask, scripts, startTask } from "./scenario.js"

const topics = ["Renewals", "Returns", "Closing days"]
const present = (workspace, session) => workspace.run("show_interview", undefined, session)

async function start(t, workspace) {
  const runner = await panelRun(workspace.root)
  t.after(() => runner.close())
  const { interview, tester } = await runner.next()
  assert.ok(interview && tester)
  return runner
}

test("the private MCP client answers and waits for the next prompt without exposing the queue", async t => {
  const { workspace } = startTask(t, "plan")
  const { root, project, call, file, run, evidence } = workspace
  const runner = await start(t, workspace)
  await assert.rejects(runner.open(), /present the panel/)
  const { session } = call("start_interview", {
    skill: "bbq-a-plan-document", title: "Pickup", project, questions: [
      { question: "Can readers use a card?", recommendation: "Yes. Accept a card.", why: "Phones can fail." },
      { question: "Require a receipt?", recommendation: "No. A card is enough." },
      { question: "Check at the desk?", recommendation: "This recommendation stays private." }
    ]
  })
  present(workspace, session)
  const first = await runner.open()
  assert.equal(first.current.why, "Phones can fail.")
  assert.doesNotMatch(JSON.stringify(first), /stays private|queued|answerIds|revision|session/)
  assert.equal(existsSync(join(root, "panel.url")), false)
  await assert.rejects(runner.act({ kind: "confirm" }), /unavailable/)
  await assert.rejects(runner.act({ kind: "yes", id: session }), /Unrecognized key/)
  await assert.rejects(runner.act({ kind: "no" }), /unavailable/)
  const second = await runner.act({ kind: "yes" })
  assert.equal(second.current.question, "Require a receipt?")
  assert.doesNotMatch(JSON.stringify(second), /stays private/)
  // The interviewer responds asynchronously. The runner needs only one operation.
  const reply = runner.act({ kind: "other", text: "Discuss proof of pickup." })
  const other = await t.waitFor(() => {
    const state = call("wait_for_answer", { session })
    assert.equal(state.answers.length, 2)
    return state
  }, { timeout: 5000 })
  call("discuss_question", { session, revision: other.revision, answerId: other.answers[1].id,
    message: "Which proof?", choices: ["A card", "A receipt"] })
  assert.deepEqual((await reply).current.choices, ["A card", "A receipt"])
  await assert.rejects(runner.act({ kind: "choice", index: 2 }), /listed option/)
  assert.equal((await runner.act({ kind: "choice", index: 0, wait: false })).waiting, true)
  const review = text => call("review_interview", {
    session, revision: call("wait_for_answer", { session }).revision,
    topics, planPath: "pickup.md", summary: "# Pickup\n\n## Decisions\n\n- " + text
  })
  review("Bring a receipt.")
  assert.equal((await runner.wait()).current.purpose, "closing")
  assert.equal((await runner.act({ kind: "continue" })).current.purpose, "topic")
  assert.equal((await runner.act({ kind: "back_to_closing" })).current.purpose, "closing")
  assert.match((await runner.act({ kind: "wrap_up" })).summary, /receipt/)
  writeFileSync(file("early.md"), "Early")
  await runner.act({ kind: "feedback", text: "Use a card.", wait: false })
  rmSync(file("early.md"))
  const revised = review("Bring a card.")
  assert.equal((await runner.read()).summary, revised.summary)
  assert.equal((await runner.act({ kind: "confirm" })).done, true)
  run("save-plan", undefined, session)
  await runner.next()
  const records = evidence()
  assert.equal(records[1].state.queued[1].recommendation, "This recommendation stays private.")
  const feedback = records.find(item => item.action?.kind === "feedback")
  assert.match(feedback.visible.summary, /receipt/)
  assert.equal(feedback.files["early.md"], "Early")
  const confirm = records.at(-2)
  assert.equal(confirm.visible.summary, revised.summary)
  assert.equal(confirm.action.revision, revised.revision)
  assert.equal(confirm.files["pickup.md"], undefined)
  assert.equal(records.at(-1).state.planMatchesReview, true)
})

test("a stopped MCP session retains a History correction and save permission only for the approved revision", async t => {
  const workspace = pausedTask(t, "learn-revise")
  const { session, state, steps, call, read, evidence } = workspace
  const runner = await start(t, workspace)
  const resume = revision => call("resume_interview", { skill: state.skill, session, revision })
  resume(state.revision)
  present(workspace, "another-session")
  await assert.rejects(runner.open(), /does not match/)
  present(workspace, session)
  await runner.open()
  assert.equal(runner.history()[0].answer, 1)
  await runner.act({ kind: "yes" })
  await runner.act({ kind: "skip", wait: false })
  const correction = "Give late arrivals ten minutes for bus delays."
  await runner.act({ kind: "other", answer: 1, text: correction, wait: false })
  const corrected = call("wait_for_answer", { session })
  assert.equal(corrected.answers[0].text, correction)
  assert.deepEqual(corrected.reconsider.map(answer => answer.kind), ["yes", "skip"])
  await assert.rejects(runner.act({ kind: "save_and_stop" }), /unavailable/)
  const original = read("PRINCIPLES.md")
  const answerIds = [corrected.answers[0].id]
  const staged = call("stage-lessons", { session, revision: corrected.revision,
    lessons: [{ answerIds, entry: { role: "principles", after: correction } }] })
  const visible = await runner.read()
  assert.ok(visible.actions.includes("save_and_stop"))
  assert.doesNotMatch(JSON.stringify(visible), /staged|reconsider|answerIds/)
  // Another revision removes the option. A stale save must never turn into Stop.
  const cleared = call("stage-lessons", { session, revision: staged.revision, lessons: [] })
  const conflict = await runner.act({ kind: "save_and_stop" })
  assert.equal(conflict.conflict, true)
  assert.ok(!conflict.stopped)
  call("stage-lessons", { session, revision: cleared.revision,
    lessons: [{ answerIds, entry: { role: "principles", after: correction } }] })
  await runner.read()
  const stop = await runner.act({ kind: "save_and_stop" })
  assert.ok(stop.stopped && stop.resume.endsWith(session))
  call("save-lessons", undefined, session)
  assert.equal((await runner.next()).tester, steps[1].tester)
  const [before, complete] = evidence().slice(-2)
  assert.equal(before.files["PRINCIPLES.md"], original)
  assert.ok(complete.files["PRINCIPLES.md"].includes(correction))
  assert.deepEqual(complete.state.savedLessons[0].answerIds, answerIds)
  resume(complete.state.revision)
  present(workspace, session)
  await runner.open()
  assert.equal(runner.history()[0].text, correction)
  await runner.act({ kind: "stop" })
  assert.equal((await runner.next()).tester, steps[2].tester)
})

test("MCP records setup before the replacement panel and keeps chat-only follow-ups separate", async t => {
  const { workspace } = startTask(t, "setup")
  const { root, project, call, evidence } = workspace
  const runner = await start(t, workspace)
  const { session, revision } = call("start_interview", {
    title: "Setup", project, questions: [], setup: { pending: { skill: "bbq-with-docs", request: "Define pickup." } }
  })
  call("review-setup", { session, revision, findings: ["Allow cards."],
    sources: [{ role: "principles", path: "PRINCIPLES.md", audience: "all", access: "managed" }],
    lessons: [{ role: "principles", after: "Allow cards." }, { role: "principles", after: "Require a receipt." }] })
  present(workspace, session)
  const welcome = await runner.open()
  assert.deepEqual(welcome.actions, ["start_setup", "setup_later"])
  assert.equal(welcome.setupReview, undefined)
  await assert.rejects(runner.act({ kind: "confirm" }), /unavailable/)
  const setup = await runner.act({ kind: "start_setup" })
  assert.deepEqual(setup.setupReview.findings, ["Allow cards."])
  assert.deepEqual(setup.guidanceChanges.map(change => change.number), [1, 2])
  assert.doesNotMatch(JSON.stringify(setup.guidanceChanges), /"id"|answerIds|revision/)
  await assert.rejects(runner.act({ kind: "select_guidance", selected: [1, 1] }), /once/)
  await assert.rejects(runner.act({ kind: "select_guidance", selected: [3] }), /once/)
  await assert.rejects(runner.act({ kind: "select_guidance", selected: [session] }), /number/)
  const chosen = await runner.act({ kind: "select_guidance", selected: [1] })
  assert.deepEqual(chosen.guidanceChanges.map(change => change.selected), [true, false])
  assert.equal((await runner.act({ kind: "confirm" })).continueAfterSetup, true)
  call("save-setup", undefined, session)
  const continued = call("start_interview", { title: "Pickup", skill: "bbq-with-docs",
    questions: [{ question: "Should we define pickup?", recommendation: "Yes." }] })
  present(workspace, continued.session)
  await assert.rejects(runner.next(), /Open the new panel/)
  await runner.open()
  await runner.act({ kind: "stop" })
  await runner.next()
  assert.equal(await runner.next(), "Run complete")
  assert.equal(existsSync(join(root, "panel.session")), false)
  const records = evidence()
  const delivery = records.find(item => item.event === "handoff")
  assert.equal(delivery.state.session, session)
  assert.match(delivery.files["PRINCIPLES.md"], /Allow cards/)
  assert.doesNotMatch(delivery.files["PRINCIPLES.md"], /Require a receipt/)
  assert.equal(records.at(-2).state.session, continued.session)
  assert.equal(records.at(-1).state, undefined)
  assert.deepEqual(records.at(-1).files, delivery.files)
})

test("the MCP runner blocks submissions if it cannot record the pre-action evidence", async t => {
  const { workspace } = startTask(t, "setup-stop")
  const runner = await start(t, workspace)
  const { session } = workspace.call("start_interview", {
    title: "Pickup", questions: [{ question: "Allow cards?", recommendation: "Yes." }]
  })
  present(workspace, session)
  await runner.open()
  const checkpoint = join(workspace.root, "evidence", "0003.json")
  writeFileSync(checkpoint, "existing record", { flag: "wx" })
  await assert.rejects(runner.act({ kind: "yes" }), /Submission blocked/)
  assert.equal(readFileSync(checkpoint, "utf8"), "existing record")
  rmSync(checkpoint)
  await assert.rejects(runner.act({ kind: "stop" }), /Submission blocked/)
  const state = workspace.call("wait_for_answer", { session })
  assert.equal(state.answers.length, 0)
  assert.ok(!state.stopped)
})

test("the interactive client accepts panel commands only and closes its isolated MCP process", async t => {
  const { workspace } = startTask(t, "setup-stop")
  const { root, call } = workspace
  const { session } = call("start_interview", {
    title: "Permissions", questions: [{ question: "Allow edits?", recommendation: "Yes. Allow edits.", yesNo: true }]
  })
  present(workspace, session)
  const output = execFileSync(process.execPath, [join(scripts, "panel.mjs"), root], {
    input: 'open\n{"kind":"no","wait":false}\nhistory\nstop\nnext\n', encoding: "utf8", timeout: 10000
  }).trim().split("\n").map(line => JSON.parse(line))
  assert.ok(output[1].actions.includes("no"))
  assert.equal(output[3][0].kind, "no")
  assert.equal(output[4].stopped, true)
  assert.equal(output[5], "Run complete")
  const other = startTask(t, "setup-stop").workspace
  const client = await connect(other.root)
  t.after(client.close)
  await assert.rejects(client.call("read_panel", { session }), /unavailable/i)
})
