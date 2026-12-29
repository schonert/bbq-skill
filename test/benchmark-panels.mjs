// Run after npm run bundle. Measure the clients on the same prepared cards,
// excluding project creation, interviewer work and agent inference.
import test from "node:test"
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { panelRun } from "../.agents/skills/a2a/scripts/panel.mjs"
import { browserRun } from "./browser-run.js"
import { startTask } from "./scenario.js"

const questions = Array.from({ length: 6 }, (_, index) => ({
  question: "Include branch " + (index + 1) + "?", recommendation: "Yes. Include this branch."
}))

async function measure(t, mode) {
  const { workspace } = startTask(t, "-", JSON.stringify({
    environment: "empty", steps: [{
      skill: "bbq", request: "Choose branches.", tester: "Accept five and stop.", accept: "Five answers."
    }]
  }))
  const { session } = workspace.call("start_interview", { title: "Branches", questions })
  const start = performance.now()
  const browser = mode === "chromium" && await chromium.launch()
  const runner = browser ? browserRun(workspace.root, browser) : await panelRun(workspace.root)
  try {
    await runner.next()
    if (browser) await workspace.serve(session)
    else workspace.run("show_interview", undefined, session)
    await runner.open()
    const opened = performance.now()
    for (let i = 1; i < questions.length; i++) {
      if (browser) {
        await runner.page.getByRole("button", { name: "Yes", exact: true }).click()
        assert.ok((await runner.snapshot()).includes(questions[i].question))
      } else {
        assert.equal((await runner.act({ kind: "yes" })).current.question, questions[i].question)
      }
    }
    if (browser) {
      await runner.page.getByRole("button", { name: "Stop", exact: true }).click()
      await runner.page.getByRole("button", { name: "Continue later", exact: true }).click()
      assert.match(await runner.snapshot(), /Progress saved/)
    } else {
      assert.ok((await runner.act({ kind: "stop" })).stopped)
    }
    const answered = performance.now()
    assert.equal(await runner.next(), "Run complete")
    const finished = performance.now()
    const records = workspace.evidence()
    assert.deepEqual(records.filter(item => item.action).map(item => item.action.kind),
      ["yes", "yes", "yes", "yes", "yes", "stop"])
    assert.equal(records.at(-1).state.answers.length, 5)
    assert.ok(records.at(-1).state.stopped)
    return { open: opened - start, actions: answered - opened, total: finished - start }
  } finally {
    if (browser) await browser.close()
    else await runner.close()
  }
}

test("compare panel clients with five approvals and Stop", async t => {
  const timings = { chromium: [], mcp: [] }
  for (let i = 0; i < 5; i++) {
    for (const mode of i % 2 ? ["mcp", "chromium"] : ["chromium", "mcp"]) {
      await t.test(mode + " run " + (i + 1), async trial => timings[mode].push(await measure(trial, mode)))
    }
  }
  for (const [mode, samples] of Object.entries(timings)) {
    const median = key => Math.round(samples.map(item => item[key]).sort((a, b) => a - b)[2])
    t.diagnostic(mode + " medians in ms " + JSON.stringify({
      open: median("open"), actions: median("actions"), total: median("total")
    }))
  }
})
