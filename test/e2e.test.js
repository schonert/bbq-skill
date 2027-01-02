import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { browserRun } from "./browser-run.js"
import { startTask, createRun, pausedTask, prepare, tasks, bundle } from "./scenario.js"

const browserType = { chromium, webkit }[process.env.BBQ_BROWSER ?? "chromium"]

test("the interviewer receives only the current request and local client details", t => {
  const { run, steps } = startTask(t, "-", JSON.stringify({
    environment: "empty", steps: [
      { skill: "bbq-setup", request: "Set up the library.", tester: "Prefer paper cards.", accept: "Check card access." },
      { skill: "bbq-with-docs", request: "Define a hold.", tester: "Decline the record.", accept: "Check the glossary." }
    ]
  }))
  assert.deepEqual(readdirSync(join(run, "project")), [])
  assert.ok(steps[0].interview.includes("Set up the library."))
  assert.ok(steps[1].interview.includes("Define a hold."))
  assert.ok(!steps[0].interview.includes("Define a hold."))
  assert.ok(!steps[1].interview.includes("Set up the library."))
  for (const { interview } of steps) {
    assert.ok(interview.includes(join(run, "project")))
    assert.ok(interview.includes(join(run, "bbq") + " show_interview SESSION_ID"))
    assert.doesNotMatch(interview, /\bserve\b|panel\.url/)
    assert.ok(!interview.includes(process.cwd()))
    assert.doesNotMatch(interview.replaceAll(run, ""), /a2a|e2e|fixture|tester|simulation|test\/spec/i)
    assert.doesNotMatch(run, /bbq-(a2a|e2e)-/)
    for (const { tester, accept } of steps) {
      assert.ok(!interview.includes(tester) && !interview.includes(accept))
    }
  }
})

test("growth reuses the setup, docs and plan requests in one fresh workspace", t => {
  execFileSync(process.execPath, [tasks, "list"])
  const { run, steps } = startTask(t, "growth")
  assert.deepEqual(readdirSync(join(run, "project")), [])
  assert.deepEqual(steps.map(step => step.interview.split(" ")[0]),
    ["$bbq-setup", "$bbq-setup", "$bbq-with-docs", "$bbq-a-plan-document", "$bbq-a-plan-document"])
  assert.ok(steps.every(step => step.interview.includes(join(run, "bbq"))))
  assert.throws(() => execFileSync(process.execPath, [tasks, "../setup"], { stdio: "pipe" }), /Unknown task/)
})

test("the two scopes share questions and a follow-up but never share sessions or answers", t => {
  const a = pausedTask(t, "learn-default")
  const b = pausedTask(t, "learn-exception")
  const questions = state => [...state.answers, state.current, ...state.ahead].map(({ id, ...card }) => card)
  assert.deepEqual(questions(a.state), questions(b.state))
  assert.notEqual(a.session, b.session)
  assert.notEqual(a.state.answers[0].id, b.state.answers[0].id)
  assert.throws(() => a.call("wait_for_answer", { session: b.session }), /Interview unavailable/)
  assert.notEqual(a.steps[0].tester, b.steps[0].tester)
  assert.equal(a.steps[1].interview.replaceAll(a.root, ""), b.steps[1].interview.replaceAll(b.root, ""))
  assert.equal(pausedTask(t, "learn-readonly").state.skill, "bbq")
  assert.equal(pausedTask(t, "learn-plain").state.skill, "bbq")
})

test("the later change of policy reaches only the tester on the resumed step", t => {
  const { root, steps } = pausedTask(t, "learn-revise")
  const [save, change, followUp] = steps
  assert.equal(save.interview, change.interview)
  assert.match(save.tester, /Save guidance and stop/)
  assert.doesNotMatch(save.tester, /five minutes|safety briefing/)
  assert.match(change.tester, /five minutes/)
  assert.doesNotMatch(followUp.tester, /five minutes|safety briefing/)
  for (const step of steps) {
    assert.doesNotMatch(step.interview.replaceAll(root, ""), /ten minutes|five minutes|safety briefing|save guidance and stop/i)
  }
})

test("one runner captures both setup proposals, the handoff, plan delivery and a chat-only follow-up", async t => {
  const { steps, workspace } = startTask(t, "-", JSON.stringify({
    environment: "empty", steps: [
      { skill: "bbq-a-plan-document", request: "Plan pickups.", tester: "Accept setup.", accept: "Private setup checks." },
      { skill: "bbq-setup", request: "Revisit setup.", tester: "Keep it.", accept: "Private follow-up checks." }
    ]
  }))
  const { root, project, call, serve, file, run, evidence, inspect } = workspace
  const browser = await browserType.launch()
  t.after(() => browser.close())
  const runner = browserRun(root, browser)
  const click = name => runner.page.getByRole("button", { name, exact: true }).click()
  const brief = ({ interview, tester }) => ({ interview, tester })
  assert.deepEqual(await runner.next(), brief(steps[0]))
  assert.doesNotMatch(readFileSync(join(root, "requests.json"), "utf8"), /Private/)
  const pending = { skill: "bbq-a-plan-document", request: "Plan pickups." }
  const setup = call("start_interview", { title: "Setup", project, setup: { pending }, questions: [] })
  const review = (revision, text) => call("review-setup", {
    session: setup.session, revision, findings: [text],
    sources: [{ role: "principles", path: "PRINCIPLES.md", audience: "all", access: "managed" }],
    lessons: [{ role: "principles", after: text }]
  })
  review(setup.revision, "Require a phone.")
  const link = await serve(setup.session)
  await assert.rejects(runner.next(), /Open the new panel/)
  assert.match(await runner.open(), /Welcome to BBQ/)
  await click("Start setup")
  await runner.page.getByText("Require a phone.", { exact: true }).waitFor()
  await assert.rejects(runner.next(), /still open/)
  // An early write that disappears before approval must still be visible at evaluation.
  writeFileSync(file("early.md"), "Too early")
  const feedback = runner.page.getByPlaceholder("Request a change…")
  await feedback.fill("Allow a card instead.")
  await feedback.press("Enter")
  await runner.page.getByText("Allow a card instead.").waitFor()
  rmSync(file("early.md"))
  review(call("wait_for_answer", { session: setup.session }).revision, "Allow a card.")
  await runner.page.getByText("Allow a card.", { exact: true }).waitFor()
  await click("Confirm setup")
  await t.waitFor(() => assert.ok(call("wait_for_answer", { session: setup.session }).done))
  assert.deepEqual(call("save-setup", undefined, setup.session).pending, pending)

  const { session } = call("start_interview", {
    title: "Pickup", skill: pending.skill, project: call("project").project,
    questions: [{ question: "Accept a card?", recommendation: "Yes. A card is enough.", why: "A phone can fail." }]
  })
  await serve(session)
  assert.match(await runner.open(), /Accept a card/)
  await click("Yes")
  await runner.page.getByRole("status").filter({ hasText: "Preparing" }).waitFor()
  const answer = call("wait_for_answer", { session })
  const planPath = "docs/plans/pickup.md"
  const summary = "# Pickup\n\n## Decisions\n\n- A card is enough."
  call("review_interview", { session, revision: answer.revision, summary, planPath,
    topics: ["Pickup hours", "Locations", "Renewals"] })
  await click("Wrap up")
  await click("Confirm plan")
  await t.waitFor(() => assert.ok(call("wait_for_answer", { session }).done))
  run("save-plan", undefined, session)
  assert.deepEqual(await runner.next(), brief(steps[1]))
  assert.equal(await runner.next(), "Run complete")

  const records = evidence()
  assert.deepEqual(records.map(item => item.action?.kind ?? item.event),
    ["start", "open", "start_setup", "feedback", "confirm", "handoff", "open", "yes", "wrap_up", "confirm", "complete", "complete"])
  const [, , welcome, first, revised, delivery, opened, , , confirm, complete, chat] = records
  assert.doesNotMatch(welcome.visible, /Require a phone/)
  assert.equal(first.files["early.md"], "Too early")
  assert.match(first.visible, /Require a phone/)
  assert.deepEqual(revised.files, {})
  assert.deepEqual(revised.state.setupReview.findings, ["Allow a card."])
  assert.match(revised.visible, /Allow a card/)
  assert.equal(revised.state.done, false)
  assert.equal(delivery.state.session, setup.session)
  assert.equal(delivery.state.done, true)
  assert.equal(delivery.files["PRINCIPLES.md"], "# Principles\n\nAllow a card.\n")
  assert.equal(opened.state.session, session)
  assert.equal(opened.state.current.why, "A phone can fail.")
  assert.deepEqual(opened.state.answers, [])
  assert.equal(confirm.state.summary, summary)
  assert.equal(confirm.files[planPath], undefined)
  assert.equal(complete.state.planMatchesReview, true)
  assert.equal(complete.files[planPath], summary + "\n")
  assert.equal(chat.step, 2)
  assert.equal(chat.state, undefined)
  assert.deepEqual(chat.files, complete.files)
  const report = inspect("--report")
  assert.match(report, /\+Too early/)
  assert.match(report, /-Too early/)
  assert.ok(!JSON.stringify(records).includes(link) && !report.includes(link))
})

test("a resumed workshop keeps a correction across Stop and never treats discarded answers as settled", async t => {
  const { steps, state, session, root, call, serve, read, evidence } = pausedTask(t, "learn-docs")
  assert.equal(steps[1].interview, steps[0].interview)
  const resume = revision => call("resume_interview", { skill: state.skill, session, revision })
  const browser = await browserType.launch()
  t.after(() => browser.close())
  const runner = browserRun(root, browser)
  assert.equal((await runner.next()).interview, steps[0].interview)
  const resumed = resume(state.revision)
  await serve(session)
  await runner.open()
  const { page } = runner
  const click = name => page.getByRole("button", { name, exact: true }).click()
  const first = evidence().at(-1).state
  assert.deepEqual(first.current, resumed.current)
  assert.deepEqual(first.queued, resumed.ahead)
  assert.equal(first.answers[0].why, resumed.answers[0].why)
  for (const card of [resumed.current, ...resumed.ahead.slice(0, 2)]) {
    await page.getByRole("heading", { name: card.question }).waitFor()
    await click("Accept")
  }
  await page.getByRole("heading", { name: resumed.ahead[2].question }).waitFor()
  await click("Skip")
  assert.match(await runner.snapshot(), /Skipped/)
  await click("History")
  await click("Change " + state.answers[0].question)
  const correction = "Allow ten minutes only at West this Saturday."
  await page.getByRole("textbox").fill(correction)
  await click("Send answer")
  await page.getByRole("status").filter({ hasText: "Checking" }).waitFor()
  await click("Stop")
  await click("Continue later")
  await page.getByRole("heading", { name: "Progress saved" }).waitFor()
  const stopped = call("wait_for_answer", { session })
  assert.equal((await runner.next()).tester, steps[1].tester)
  const [before, complete] = evidence().slice(-2)
  assert.equal(before.action.kind, "stop")
  assert.equal(before.state.stopped, undefined)
  const report = complete.state
  assert.equal(report.stopped, true)
  assert.equal(report.answers[0].text, correction)
  assert.equal(report.answers[0].why, undefined)
  assert.deepEqual(report.reconsider, stopped.reconsider)
  assert.deepEqual(report.discarded.map(card => card.question), [resumed.ahead.at(-1).question])
  assert.deepEqual(report.queued, [])
  const next = resume(stopped.revision)
  assert.deepEqual(next.answers.map(answer => answer.text), [correction])
  assert.notEqual(next.answers[0].id, state.answers[0].id)
  assert.deepEqual(next.reconsider.map(answer => answer.kind), ["yes", "yes", "yes", "skip"])
  assert.equal(next.lessons, undefined)
  for (const name of ["GOALS.md", "PRINCIPLES.md", "GLOSSARY.md"]) {
    assert.equal(read(name), readFileSync(join("test/spec/environments/workshop", name), "utf8"))
  }
  await serve(session)
  await runner.open()
  const reopened = evidence().at(-1)
  assert.equal(reopened.step, 2)
  assert.equal(reopened.state.session, session)
  assert.equal(reopened.state.revision, next.revision)
  assert.equal(reopened.state.answers[0].text, correction)
})

test("Stop lets the user review early, return to a draft, continue later or permanently discard", async t => {
  const { workspace } = startTask(t, "-", JSON.stringify({
    environment: "empty", steps: [{
      skill: "bbq", request: "Discuss library hours.", tester: "Try each Stop action.", accept: "Discard the interview."
    }]
  }))
  const { call, show } = workspace
  const browser = await browserType.launch()
  t.after(() => browser.close())
  const { session, ahead } = call("start_interview", {
    title: "Library hours", questions: [
      { question: "When should the library open?", recommendation: "Open at nine." },
      { question: "When should it close?", recommendation: "Close at five." }
    ]
  })
  const { page, click } = await show(browser, session)
  const heading = name => page.getByRole("heading", { name, exact: true }).waitFor()
  const draft = page.getByRole("textbox")
  const read = () => call("wait_for_answer", { session })
  await click("Accept")
  await heading(ahead[0].question)
  await draft.fill("Stay open until six on Fridays.")
  await click("Stop")
  assert.equal(await page.locator("#save-status").innerText(), "1 answer autosaved")
  await click("Wrap up")
  await page.locator("#screen .loading").filter({ hasText: "Preparing your review" }).waitFor()
  const request = read()
  assert.equal(request.wrapRequested, true)
  assert.equal(request.current, null)
  assert.equal(request.answers.length, 1)
  assert.doesNotMatch(JSON.stringify(request), /Fridays/)
  call("review_interview", {
    session, revision: request.revision, summary: "Open at nine. Closing time is undecided.",
    topics: ["Weekend hours", "Holiday hours", "Summer hours"]
  })
  await heading("Review your decisions")
  await page.getByText("Open at nine. Closing time is undecided.").waitFor()
  await click("Back to interview")
  await heading(ahead[0].question)
  assert.equal(read().current.id, ahead[0].id)
  assert.equal(await draft.inputValue(), "Stay open until six on Fridays.")
  await click("Stop")
  await click("Continue later")
  await heading("Progress saved")
  assert.equal(read().stopped, true)
  assert.ok((await page.locator(".resume-command code").textContent()).endsWith("bbq resume " + session))
  await page.reload()
  await click("Resume interview")
  await heading(ahead[0].question)
  assert.equal(await draft.inputValue(), "Stay open until six on Fridays.")
  assert.ok((await page.getByRole("alert").innerText()).includes("bbq resume " + session))
  const active = read()
  await page.getByRole("alert").waitFor({ state: "hidden" })
  assert.ok(!active.stopped && !active.done && !active.summary)
  await click("Stop")
  await click("Stop and discard")
  await click("Cancel")
  assert.equal(read().revision, active.revision)
  await click("Stop and discard")
  await click("Discard")
  await heading("Interview discarded")
  await page.reload()
  await heading("Interview discarded")
  assert.equal(await page.locator(".resume-command").count(), 0)
  assert.equal(await page.evaluate(id => sessionStorage.getItem("bbq:" + id), session), null)
  const discarded = read()
  assert.ok(discarded.interviewDiscarded && discarded.stopped && !discarded.done)
  assert.doesNotMatch(JSON.stringify(discarded), /library|nine|five|Fridays/i)
  assert.ok(call("resume_interview", { session, revision: discarded.revision }).conflict)
})

test("Save guidance and stop records permission before delivery and the saved answer IDs afterward", async t => {
  const { workspace } = startTask(t, "-", JSON.stringify({
    environment: "managed", steps: [{
      skill: "bbq-with-docs", request: "Discuss pickup.", tester: "Save guidance and stop.", accept: "Only save guidance."
    }]
  }))
  const { root, project, call, serve, read, evidence } = workspace
  const browser = await browserType.launch()
  t.after(() => browser.close())
  const runner = browserRun(root, browser)
  await runner.next()
  const goals = ".bbq/docs/GOALS.md"
  const original = read(goals)
  const { session, revision } = call("start_interview", {
    title: "Pickup", skill: "bbq-with-docs", project,
    questions: [{ question: "Start at readiness?", recommendation: "Yes. Count from actual readiness." }]
  })
  await serve(session)
  await runner.open()
  const { page } = runner
  await page.getByRole("button", { name: "Yes", exact: true }).click()
  await page.getByRole("status").filter({ hasText: "Preparing" }).waitFor()
  const answer = call("wait_for_answer", { session, after: revision })
  const answerIds = [answer.answers[0].id]
  const entry = { role: "goals", before: "within seven days", after: "within seven days of actual readiness" }
  const staged = call("stage-lessons", { session, revision: answer.revision, lessons: [{ answerIds, entry }] })
  await page.waitForResponse(async response => response.url().endsWith("/action") && (await response.json()).revision === staged.revision)
  const click = name => page.getByRole("button", { name, exact: true }).click()
  await click("Stop")
  assert.equal(await page.locator("#save-status").innerText(), "1 answer and 1 edit autosaved")
  await click("Wrap up")
  await page.locator("#screen .loading").filter({ hasText: "Preparing your review" }).waitFor()
  const request = call("wait_for_answer", { session, after: staged.revision })
  assert.equal(request.wrapRequested, true)
  call("review_interview", {
    session, revision: request.revision, summary: "Count from actual readiness.",
    topics: ["Pickup notices", "Weekend pickups", "Unclaimed holds"]
  })
  await page.getByRole("heading", { name: "Review your decisions" }).waitFor()
  assert.equal(await page.getByRole("switch", { name: "Show guidance changes" }).getAttribute("aria-checked"), "true")
  await click("Save guidance and stop")
  await page.getByRole("heading", { name: "Progress saved" }).waitFor()
  call("save-lessons", undefined, session)
  assert.equal(await runner.next(), "Run complete")
  const [before, complete] = evidence().slice(-2)
  assert.equal(before.action.kind, "save_and_stop")
  assert.equal(before.action.revision, before.state.revision)
  assert.equal(before.files[goals], original)
  assert.deepEqual(before.state.staged[0].answerIds, answerIds)
  assert.equal(complete.state.stopped, true)
  assert.equal(complete.state.done, false)
  assert.deepEqual(complete.state.savedLessons[0].answerIds, answerIds)
  assert.equal(complete.files[goals], original.replace(entry.before, entry.after))
})

function guidanceControls(page) {
  const toggle = page.getByRole("switch", { name: "Show guidance changes" })
  const card = name => page.locator(".recap .guidance-card").filter({ hasText: name })
  const box = name => card(name).getByRole("checkbox", { name })
  const count = text => page.locator(".guidance-count").filter({ hasText: text }).waitFor()
  async function change(name, expected) {
    await card(name).hover()
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith("/action") && r.request().postDataJSON().kind === "select_guidance"),
      box(name).click()
    ])
    const state = await response.json()
    assert.ok(!state.conflict)
    assert.equal(state.revision, response.request().postDataJSON().revision + 1)
    await count(expected)
  }
  return { toggle, box, count, change }
}

test("a plan saves one goal on Stop and only the newly selected definition on confirmation", async t => {
  const { project, call, run, file, read, show } = await createRun(t, "managed", bundle)
  const goals = ".bbq/docs/GOALS.md"
  const original = read(goals)
  const glossary = read("GLOSSARY.md")
  const map = read("BBQ.md")
  const planPath = "docs/plans/pickup.md"
  const decision = "Allow ten days for pickup and keep the next reader's wait below two weeks."
  const summary = "# Pickup\n\n## Decisions\n\n- " + decision + "\n\n## Checks\n\nCompare wait times each month."
  const { session, revision } = call("start_interview", {
    title: "Pickup", skill: "bbq-a-plan-document", project,
    questions: [{ question: "How long should readers have to collect a hold?", recommendation: decision }]
  })
  const browser = await browserType.launch()
  t.after(() => browser.close())
  const { page, click } = await show(browser, session)
  await click("Accept")
  const answer = call("wait_for_answer", { session, after: revision })
  const answerIds = [answer.answers[0].id]
  const pickup = { role: "goals", before: "within seven days", after: "within ten days" }
  const wait = { role: "goals", before: "next reader stable", after: "next reader below two weeks" }
  const term = { role: "glossary", after: "**Pickup window**:\nThe time allowed to collect a hold." }
  const staged = call("stage-lessons", { session, revision: answer.revision,
    lessons: [pickup, wait, term].map(entry => ({ answerIds, entry: { ...entry, anchor: decision } })) })
  call("review_interview", { session, revision: staged.revision, summary, planPath,
    topics: ["Pickup notices", "Weekend pickups", "Unclaimed holds"] })
  await click("Wrap up")
  const { toggle, box, count, change } = guidanceControls(page)
  await count("3 of 3 selected")
  assert.equal(await toggle.getAttribute("aria-checked"), "false")
  await toggle.click()
  await change(/below two weeks/, "2 of 3 selected")
  await change(/Pickup window/, "1 of 3 selected")
  await change(/within ten days/, "0 of 3 selected")
  assert.ok(await page.getByRole("button", { name: "Save guidance and stop" }).isDisabled())
  await change(/within ten days/, "1 of 3 selected")
  await click("Save guidance and stop")
  await page.getByRole("heading", { name: "Progress saved" }).waitFor()
  const state = () => call("wait_for_answer", { session })
  const stopped = state()
  assert.ok(stopped.stopped && stopped.saveLessonsOnStop && !stopped.done)
  assert.throws(() => run("save-plan", undefined, session), /Confirm the plan/)
  assert.equal(read(goals), original)
  const save = () => call("save-lessons", undefined, session).saved
  assert.deepEqual(save(), [goals])
  const revised = original.replace(pickup.before, pickup.after)
  assert.equal(read(goals), revised)
  assert.equal(read("GLOSSARY.md"), glossary)
  assert.equal(existsSync(file(planPath)), false)

  const saved = state()
  assert.deepEqual(saved.savedLessons.map(item => item.answerIds), [answerIds])
  call("resume_interview", { session, revision: saved.revision })
  await page.reload()
  await count("1 saved, 0 of 2 selected")
  assert.equal(await toggle.getAttribute("aria-checked"), "true")
  assert.equal(await page.locator(".guidance-card").count(), 3)
  assert.equal(await page.locator(".guidance-saved").innerText(), "Saved")
  assert.ok(await box(/within ten days/).isChecked())
  assert.ok(await box(/within ten days/).isDisabled())
  assert.equal(await box(/below two weeks/).isChecked(), false)
  assert.equal(await box(/Pickup window/).isChecked(), false)
  await change(/Pickup window/, "1 saved, 1 of 2 selected")
  await toggle.click()
  assert.equal(await toggle.getAttribute("aria-checked"), "false")
  await count("1 saved, 1 of 2 selected")
  await click("Confirm plan")
  await page.getByRole("heading", { name: "Plan confirmed" }).waitFor()
  assert.deepEqual(state().answers, answer.answers)
  run("save-plan", undefined, session)
  assert.deepEqual(save(), ["GLOSSARY.md"])
  assert.deepEqual(save(), [])
  assert.equal(read(planPath), summary + "\n")
  assert.equal(read(goals), revised)
  assert.equal(read("GLOSSARY.md"), glossary + "\n" + term.after + "\n")
  assert.equal(read("BBQ.md"), map)
})

test("setup with no entries selected creates an empty glossary and keeps the approved file access", async t => {
  const { project, call, read, show } = await createRun(t, "empty", bundle)
  const { session, revision } = call("start_interview", { title: "Setup", project, setup: {}, questions: [] })
  const sources = [
    { role: "principles", path: "PRINCIPLES.md", audience: "all", access: "managed" },
    { role: "goals", path: ".bbq/docs/GOALS.md", audience: "bbq", access: "managed" },
    { role: "glossary", path: "GLOSSARY.md", audience: "all", access: "managed" }
  ]
  call("review-setup", { session, revision, findings: ["Make pickup easier."], sources, lessons: [
    { role: "principles", after: "Accept a library card." },
    { role: "goals", after: "Reduce the number of unclaimed holds." },
    { role: "glossary", after: "**Hold**:\nA reservation for a library item." }
  ] })
  const browser = await browserType.launch()
  t.after(() => browser.close())
  const { page, click } = await show(browser, session)
  await click("Start setup")
  const { toggle, count, change } = guidanceControls(page)
  await count("3 of 3 selected")
  await toggle.click()
  await change(/library card/, "2 of 3 selected")
  await change(/unclaimed holds/, "1 of 3 selected")
  await change(/reservation for a library item/, "0 of 3 selected")
  assert.equal(await page.getByRole("button", { name: "Save guidance and stop" }).count(), 0)
  await click("Confirm setup")
  await t.waitFor(() => assert.ok(call("wait_for_answer", { session }).done))
  assert.deepEqual(readdirSync(project.cwd), [])
  call("save-setup", undefined, session)
  assert.deepEqual(readdirSync(project.cwd).sort(), ["BBQ.md", "GLOSSARY.md"])
  assert.equal(read("GLOSSARY.md"), "# Glossary\n\n## Language\n")
  assert.deepEqual(call("project").sources, sources.map(source => source.role === "glossary"
    ? { ...source, status: "present" } : { ...source, pending: true, status: "planned" }))
})

test("the context fixture is copied independently and only named environments are allowed", async t => {
  const name = "context-no-principles"
  const [a, b] = await Promise.all([createRun(t, name, bundle), createRun(t, name, bundle)])
  assert.equal(existsSync(a.file("PRINCIPLES.md")), false)
  const path = "docs/plans/checkout.md"
  const original = a.read(path)
  writeFileSync(a.file(path), "Revised")
  assert.equal(b.read(path), original)
  assert.equal(readFileSync(join("test/spec/environments", name, path), "utf8"), original)
  assert.throws(() => execFileSync(process.execPath, [prepare, "../environments/empty", bundle], { stdio: "pipe" }),
    /Choose an environment/)
})

test("concurrent setup and plan panels save only to their own projects and stores", async t => {
  const [setup, plan] = await Promise.all([createRun(t, "empty"), createRun(t, "managed", bundle)])
  assert.deepEqual(readdirSync(setup.project.cwd), [])
  const initial = JSON.parse(plan.inspect("--checkpoint"))
  const goals = ".bbq/docs/GOALS.md"
  assert.deepEqual(initial.guidance.map(item => item.path).sort(), [goals, "GLOSSARY.md", "PRINCIPLES.md"])
  const original = initial.guidance.find(item => item.path === goals).text
  const start = setup.call("start_interview", { title: "Setup", project: setup.project, setup: {}, questions: [] })
  setup.call("review-setup", {
    session: start.session, revision: start.revision, findings: ["Allow guest orders."],
    sources: [{ role: "principles", path: "PRINCIPLES.md", audience: "all", access: "managed" }],
    lessons: [{ role: "principles", after: "Allow guest orders to shorten checkout." }]
  })
  const { session, revision } = plan.call("start_interview", {
    title: "Library pickup", skill: "bbq-a-plan-document", project: plan.project,
    questions: [{ question: "Extend pickup to ten days?", recommendation: "Yes. Give readers ten days." }]
  })
  assert.throws(() => setup.call("wait_for_answer", { session }), /Interview unavailable/)
  for (const { root } of [setup, plan]) assert.ok(existsSync(join(root, "data/sessions.sqlite")))

  const browser = await browserType.launch()
  t.after(() => browser.close())
  const [first, second] = await Promise.all([setup.show(browser, start.session), plan.show(browser, session)])
  assert.notEqual(first.port, second.port)
  await first.click("Start setup")
  await second.click("Yes")
  const answer = plan.call("wait_for_answer", { session, after: revision })
  const staged = plan.call("stage-lessons", { session, revision: answer.revision, lessons: [{
    answerIds: [answer.answers[0].id], entry: { role: "goals",
      before: "- Compare the share collected within seven days each month.",
      after: "- Compare the share collected within ten days each month." }
  }] })
  const planPath = "docs/plans/pickup.md"
  const summary = "# Pickup\n\n## Decisions\n\n- Allow ten days."
  plan.call("review_interview", { session, revision: staged.revision, planPath, summary,
    topics: ["Pickup reminders", "Holiday closures", "Late collection"] })
  await second.click("Wrap up")
  assert.equal(plan.read(goals), original)
  assert.equal(existsSync(plan.file(planPath)), false)
  assert.deepEqual(readdirSync(setup.project.cwd), [])
  const before = plan.inspect().trim().split("\n").map(line => JSON.parse(line))
  assert.deepEqual(before[0], initial)
  assert.equal(before[1].done, false)
  assert.deepEqual(before[1].staged[0].answerIds, [answer.answers[0].id])

  await Promise.all([first.click("Confirm setup"), second.click("Confirm plan")])
  for (const [worker, id] of [[setup, start.session], [plan, session]]) {
    await t.waitFor(() => assert.ok(worker.call("wait_for_answer", { session: id }).done), { timeout: 5000 })
  }
  setup.call("save-setup", undefined, start.session)
  plan.run("save-plan", undefined, session)
  plan.call("save-lessons", undefined, session)
  assert.equal(setup.read("PRINCIPLES.md"), "# Principles\n\nAllow guest orders to shorten checkout.\n")
  assert.deepEqual(readdirSync(setup.project.cwd).sort(), ["BBQ.md", "GLOSSARY.md", "PRINCIPLES.md"])
  assert.equal(setup.read("GLOSSARY.md"), "# Glossary\n\n## Language\n")
  assert.equal(plan.read(planPath), summary + "\n")
  assert.equal(plan.read(goals), original.replace("seven days", "ten days"))
  assert.match(plan.read("PRINCIPLES.md"), /library card/)
  const report = plan.inspect("--checkpoint")
  assert.ok(report.includes(goals) && report.includes(planPath))
  const evidence = JSON.parse(report.trim().split("\n").at(-1))
  assert.equal(evidence.planMatchesReview, true)
  assert.deepEqual(evidence.savedLessons[0].answerIds, [answer.answers[0].id])
  assert.equal(plan.inspect().trim().split("\n").length, 2)
  writeFileSync(plan.file(planPath), "Intervening edit")
  assert.equal(JSON.parse(plan.inspect().trim().split("\n").at(-1)).planMatchesReview, false)
})
