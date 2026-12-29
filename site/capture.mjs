// Refresh the feature previews from the bundled panel. Only run when updating the examples.
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { parse } from "yaml"
import { interview } from "./interview.js"

const demos = parse(await readFile("site/demos.yml", "utf8"))
const pitmaster = demos.find(demo => demo.persona === "Pitmaster")
const respond = interview(pitmaster)
const start = structuredClone(respond({ kind: "read" }))
// Show the alternate path after agreeing to wait for the other guests.
const alternative = interview(pitmaster)
const revised = alternative({ kind: "read" })
alternative({ kind: "other", id: revised.current.id, text: "Let’s all eat together." })
revised.answers[0].kind = "agreed"
const closing = respond({ kind: "read" })
for (const index of pitmaster.questions.keys()) {
  const { id, choices } = closing.current
  respond({ kind: choices ? "choice" : index === 1 ? "skip" : "yes", id, index: 0 })
}
const examples = [
  { name: "prepared", state: start },
  { name: "reconsidered", state: revised },
  { name: "discussion", state: { ...start, current: {
    discussion: [{ question: "Toast the buns on the grill.", reply: "What if the grill is full?" }],
    question: "Use the broiler. You can toast all twelve buns on one sheet pan."
  } } },
  { name: "history", state: { ...closing, answers: closing.answers.slice(0, 2) } },
  { name: "saved", state: { ...closing, stopped: true } },
  { name: "closing", state: closing },
  { name: "records", state: { ...start, skill: "bbq-with-docs", ready: 0, upcoming: [], current: {
    question: "Save this decision?",
    recommendation: "Yes. Record why we chose to grill in two batches."
  } } }
]

const browser = await chromium.launch()
try {
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width: 864, height: 1200 }, deviceScaleFactor: 2, reducedMotion: "reduce" })
    let state
    await page.route("**/*", route => route.request().method() === "POST"
      ? route.fulfill({ json: state }) : route.fulfill({ path: "plugin/dist/panel.html" }))
    const frames = []
    for (const example of examples) {
      state = example.state
      await page.goto("https://panel.test/" + example.name + "#preview")
      await page.locator("#screen :is(h1, .conversation, .decision)").waitFor()
      if (example.name === "history") await page.locator("#history").click()
      frames.push(await page.locator("main").evaluate((panel, name) => {
        panel.classList.add(name)
        // This crop shows only the conversation, with normal text padding.
        if (name === "discussion") panel.querySelector(".response").remove()
        return panel.outerHTML
      }, example.name))
    }
    // Show one detail per frame at a readable scale. Keep the panel's own type and controls.
    await page.evaluate(html => { document.body.innerHTML = html }, frames.join(""))
    await page.addStyleTag({ content: `
      :root { color-scheme: ${theme}; --pad: 20px }
      body { display: grid; grid-template-columns: 1fr 1fr; background: transparent }
      main.stack {
        width: 100%;
        height: 300px; min-height: 0; padding: 0 42px; align-content: center;
        grid-template-rows: auto auto auto; gap: 0;
      }
      .stack .interview { box-shadow: none }
      h1, .item h2, .conversation p { text-wrap: balance }
      .paper { padding-block: 20px }
      .stack .neighbor { margin-top: 10px; min-height: 46px; gap: 7px; padding-inline: 12px }
      :is(.prepared, .reconsidered) .paper { padding-block: 16px }
      :is(.prepared, .reconsidered) .suggestion { margin-top: 10px }
      .reconsidered .neighbor:first-child { margin: 0 0 10px }
      .reconsidered [data-kind=upcoming], .reconsidered .agreement { display: none }
      .reconsidered h1 { margin-top: 0 }
      .neighbor .status { display: none }
      :is(.prepared, .reconsidered) :is(.context, .muted, .actions),
      .records .navigation, main header { display: none }
      .saved header { display: flex }
      .conversation { margin-bottom: 14px }
    ` })
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: "site/features-" + theme + ".png", omitBackground: true })
    await page.close()
  }
} finally {
  await browser.close()
}
