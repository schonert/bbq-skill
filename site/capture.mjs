// Refresh the feature previews from the bundled panel. Only run when updating the examples.
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { parse } from "yaml"
import { interview } from "./demo.js"

const demos = parse(await readFile("site/demos.yml", "utf8"))
const respond = interview(demos.find(demo => demo.persona === "Pitmaster"))
const start = structuredClone(respond({ kind: "read" }))
const corn = respond({ kind: "yes", id: start.current.id })
const toppings = respond({ kind: "skip", id: corn.current.id })
const closing = respond({ kind: "choice", id: toppings.current.id, index: 0 })
const examples = [
  { name: "prepared", state: start },
  { name: "discussion", state: { ...start, current: {
    discussion: [{ question: start.current.recommendation, reply: "What if we all want to eat together?" }],
    question: "Start with chips and salsa. Grill all twelve burgers when the others arrive."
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
    const page = await browser.newPage({ viewport: { width: 864, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" })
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
      .prepared .paper { padding-block: 16px }
      .prepared .suggestion { margin-top: 10px }
      .prepared .navigation { margin-top: 6px }
      .neighbor .status { display: none }
      .prepared .context, .prepared .muted, .prepared .actions, .discussion .response,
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
