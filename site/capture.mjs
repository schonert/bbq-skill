// Refresh the feature previews from the bundled panel. Only run when updating the examples.
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"
import { parse } from "yaml"
import { interview } from "./interview.js"

const demos = parse(await readFile("site/demos.yml", "utf8"))
const product = demos.find(demo => demo.nextChat)
const engineering = demos.find(demo => demo.plan)
const respond = interview(product)
const state = respond({ kind: "read" })
const start = structuredClone(state)
for (const _ of product.questions) respond({ kind: "yes", id: state.current.id })
const history = structuredClone(state)
const setup = respond({ kind: "wrap_up" })
const examples = [
  { name: "guidance", state: {
    ...setup, setup: undefined, setupReview: undefined, skill: "bbq-with-docs",
    summary: "## Guest checkout\n\nSubscribers need to manage renewals.",
    guidanceChanges: [
      { role: "principles", anchor: "Guest checkout", before: "Let everyone pay as a guest.", after: "Require accounts only for subscriptions." },
      { role: "goals", anchor: "Guest checkout", after: "Raise checkout completion to **75%**." }
    ].map(change => ({ ...change, id: crypto.randomUUID(), selected: true, saved: false }))
  } },
  { name: "plan", state: {
    ...setup, setup: undefined, skill: "bbq-a-plan-document", title: engineering.title, planPath: engineering.plan.path,
    planEdits: [
      { before: "Staff pilot on web.", after: "Staff pilot on web and mobile." },
      { before: "Test a double click on Pay.", after: "Test a double click on Pay.\nTest a retry on reconnect." }
    ]
  } },
  { name: "prepared", state: start },
  { name: "discussion", state: { ...start, current: {
    discussion: [{ question: start.current.question, reply: product.hint }],
    question: "Require an account for subscriptions so buyers can manage renewals."
  } } },
  { name: "history", state: { ...history, answers: history.answers.slice(0, 2) } },
  { name: "records", state: { ...start, skill: "bbq-with-docs", ready: 0, upcoming: [], current: {
    question: "Save this decision?",
    recommendation: "Yes. Record why we kept guest checkout for one-time orders."
  } } }
]

const browser = await chromium.launch()
const directory = await mkdtemp(join(tmpdir(), "bbq-previews-"))
try {
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width: 1088, height: 1536 }, deviceScaleFactor: 2, reducedMotion: "reduce" })
    let view
    await page.route("**/*", route => route.request().method() === "POST"
      ? route.fulfill({ json: view }) : route.fulfill({ path: "plugin/dist/panel.html" }))
    const frames = []
    for (const example of examples) {
      view = example.state
      await page.goto("https://panel.test/" + example.name + "#preview")
      await page.locator("#screen :is(h1, .conversation, .decision)").first().waitFor()
      if (example.name === "guidance") await page.getByRole("switch", { name: "Show guidance changes" }).click()
      if (example.name === "history") await page.locator("#history").click()
      if (example.name === "plan") await page.locator(".plan-edits summary").click()
      frames.push(await page.locator("main").evaluate((panel, name) => {
        panel.classList.add(name)
        for (const input of panel.querySelectorAll("input[type=checkbox]")) input.defaultChecked = input.checked
        if (name === "discussion") panel.querySelector(".response").remove()
        return panel.outerHTML
      }, example.name))
    }
    // The last pair shows the same reviews cropped for narrow screens.
    await page.evaluate(html => { document.body.innerHTML = html }, [...frames, ...frames.slice(0, 2)].join(""))
    await page.addStyleTag({ content: `
      :root { color-scheme: ${theme}; --pad: 20px }
      body { display: grid; grid-template: repeat(4, 384px) / 1fr 1fr; background: transparent }
      main.stack {
        width: 100%; height: 100%; min-height: 0; padding: 0 46px; align-content: center;
        grid-template-rows: auto auto auto; gap: 0;
      }
      main.stack:nth-child(n+3) { zoom: 1.38; padding-inline: 32px }
      main.stack:nth-child(n+7) { zoom: 1.37; padding-inline: 24px; --pad: 16px }
      main:nth-child(n+7) .review, main.guidance:nth-child(n+7) .recap h1 { display: none }
      .stack .interview { box-shadow: none; border-radius: 16px }
      .paper { padding-block: 20px }
      .guidance .paper { padding-block-end: 8px }
      .reviewing .recap { mask-image: none; padding-block-end: 0 }
      .recap h1 { margin-block-end: 16px }
      .plan-target { margin-block-start: -8px }
      .plan-edits { margin-block-end: 0 }
      .plan .markdown, .guidance .review { display: none }
      .stack .neighbor { margin-top: 10px; min-height: 46px; gap: 7px; padding-inline: 12px; border-radius: 12px }
      .prepared .paper { padding-block: 16px }
      .prepared .suggestion { margin-top: 10px }
      .prepared .neighbor bdi { white-space: normal }
      main.stack.history { zoom: 1.27 }
      .neighbor .status, .prepared :is(.context, .muted, .actions),
      .records .navigation, main header { display: none }
      .conversation { margin-bottom: 14px }
    ` })
    await page.evaluate(() => document.fonts.ready)
    const clipped = await page.evaluate(() => Array.from(document.querySelectorAll(".paper, .recap, .decisions"))
      .filter(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
      .map(el => el.closest("main").className + " " + el.className))
    if (clipped.length) throw Error("Clipped feature preview in " + theme + " mode: " + clipped.join(", "))
    const screenshot = join(directory, theme + ".png")
    await page.screenshot({ path: screenshot, omitBackground: true })
    execFileSync("vips", ["webpsave", screenshot, "site/features-" + theme + ".webp", "--lossless", "--strip", "--effort", "5"])
    await page.close()
  }
} finally {
  await browser.close()
  await rm(directory, { recursive: true, force: true })
}
