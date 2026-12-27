import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium, webkit } from "playwright"
import { parse } from "yaml"
import { interview } from "./demo.js"

const demos = parse(readFileSync("site/demos.yml", "utf8"))
const browserType = { chromium, webkit }[process.env.BBQ_BROWSER ?? "chromium"]

test("every script supports the suggested path, alternatives and a review", () => {
  for (const demo of demos) {
    for (const kind of ["yes", "other", "skip"]) {
      const respond = interview(demo)
      const state = respond({ kind: "read" })
      for (const [i, question] of demo.questions.entries()) {
        const card = state.current
        const alternative = kind !== "yes" && state.answers.at(-1)?.otherwise
        assert.equal(card.question, (alternative || question).question)
        respond({ kind: card.choices ? "choice" : kind, id: card.id, index: 0, text: kind === "other" ? "My answer" : undefined })
        assert.equal(state.answers.length, i + 1)
      }
      for (const question of demo.more) {
        assert.equal(state.current.purpose, "closing")
        respond({ kind: "continue" })
        respond({ kind: "choice", index: 0 })
        assert.equal(state.current.question, question.question)
        respond({ kind: "yes", id: state.current.id })
      }
      assert.ok(state.summary.includes(state.answers.at(-1).text))
      respond({ kind: "confirm" })
      assert.ok(state.done)
    }
  }
})

async function open(t, options = {}) {
  const browser = await browserType.launch()
  t.after(() => browser.close())
  const page = await browser.newPage(options)
  page.setDefaultTimeout(7500)
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  t.after(() => assert.deepEqual(errors, []))
  // Serve at the Pages subpath. No answers or other requests should leave the page.
  const base = "https://example.test/bbq-skill/"
  await page.route("**/*", route => {
    const url = route.request().url()
    const file = url.slice(base.length) || "index.html"
    if (!url.startsWith(base) || !/^[\w.-]+$/.test(file) || route.request().method() !== "GET") {
      errors.push(url)
      return route.abort()
    }
    return route.fulfill({ path: "site/dist/" + file })
  })
  await page.goto(base)
  await page.frameLocator("iframe").first().locator("#screen :is(h1, .decision)").waitFor()
  return page
}

async function selected(page, i) {
  await page.waitForFunction(i => {
    const panel = document.querySelectorAll('[role="tabpanel"]')[i]
    const tab = document.querySelectorAll('[role="tab"]')[i]
    const left = document.querySelector(".toolbar").getBoundingClientRect().left
    return !panel.inert && tab.ariaSelected === "true" && Math.abs(panel.getBoundingClientRect().left - left) < 2
  }, i)
}

test("tabs, keyboard, horizontal scrolling and arrows move the same gallery", async t => {
  const page = await open(t)
  await page.locator("#original").hover()
  const skill = page.locator("#skills a")
  await skill.hover()
  assert.match(await skill.getAttribute("href"), /mattpocock\/skills\/.*\/grill-me\/SKILL\.md$/)
  await page.locator("#original").focus()
  await page.keyboard.press("Tab")
  assert.ok(await skill.evaluate(link => link.matches(":focus-visible")))
  await page.keyboard.press("Escape")
  assert.ok(await page.locator("#skills").isHidden())
  assert.ok(await page.locator("#original").evaluate(link => link.matches(":focus")))
  const tabs = page.getByRole("tab")
  await selected(page, 0)
  const last = demos.length - 1
  await tabs.last().click()
  await selected(page, last)
  await tabs.last().press("ArrowLeft")
  await selected(page, last - 1)
  await page.locator("#next").click()
  await selected(page, last)
  await page.locator("#prev").click()
  await selected(page, last - 1)
  await page.locator(".track").evaluate(track => { track.scrollLeft = 0 })
  await selected(page, 0)
  // Interrupt a longer smooth jump, just as a gesture in the embedded frame can.
  await tabs.last().click()
  await page.waitForFunction(() => document.querySelector(".track").scrollLeft > 60)
  await page.locator(".track").evaluate(track => { track.scrollLeft = 0 })
  await selected(page, 0)
  await page.setViewportSize({ width: 320, height: 760 })
  await tabs.first().press("End")
  await selected(page, last)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
})

test("scripted interviews run inside the bundled panel and retain separate progress", async t => {
  const page = await open(t, { reducedMotion: "reduce" })
  const frame = page.frameLocator("iframe").first()
  const button = name => frame.getByRole("button", { name, exact: true })
  await frame.getByRole("textbox").fill("Wait until the end.")
  await frame.getByRole("textbox").press("Enter")
  await button("History").waitFor()
  await page.locator("#next").click()
  await selected(page, 1)
  await page.locator("#prev").click()
  await selected(page, 0)
  await button("Stop").click()
  await page.getByRole("button", { name: "Resume demo" }).click()
  for (let i = 1; i < demos[0].questions.length; i++) {
    await frame.locator("#screen :is(.choices button, .actions .primary)").first().click()
  }
  await button("Keep going").click()
  await button("Back").click()
  await button("Wrap up").click()
  await frame.locator(".recap").getByText("Wait until the end.").waitFor()
  await button("Confirm decisions").click()
  await frame.getByRole("heading", { name: "Decisions confirmed" }).waitFor()
  await page.locator("#restart").click()
  await frame.locator("#screen").getByText(demos[0].questions[0].question, { exact: true }).waitFor()
})

test("skill links, theme and setup commands work on a phone", async t => {
  const page = await open(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await page.locator("#original").tap()
  await page.locator("#skills").waitFor()
  const card = await page.locator("#skills").boundingBox()
  assert.ok(card.x >= 0 && card.x + card.width <= 390)
  await page.keyboard.press("Escape")
  assert.ok(await page.locator("#skills").isHidden())
  await page.locator("#theme").tap()
  await page.frameLocator("iframe").first().locator("html[data-theme=dark]").waitFor()
  for (const name of ["Claude Code", "Other", "Codex"]) {
    await page.getByRole("button", { name, exact: true }).tap()
    const suffix = { "Claude Code": " claude", Other: "", Codex: " codex" }[name]
    assert.equal(await page.locator(".command code").innerText(), "npx github:schonert/bbq-skill setup" + suffix)
  }
  for (const item of await page.locator("#faq details").all()) {
    await item.locator("summary").tap()
    await page.waitForFunction(el => {
      const answer = el.querySelector("p")
      return el.open && answer.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom &&
        !el.getAnimations({ subtree: true }).length
    }, await item.elementHandle())
    assert.ok(await item.locator("p").isVisible())
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
})

test("reopening a closing FAQ answer keeps it open", async t => {
  const page = await open(t)
  const item = page.locator("#faq details").first()
  const toggle = item.locator("summary")
  await toggle.press("Enter")
  await page.waitForFunction(() => {
    const answer = document.querySelector("#faq .answer")
    return answer.clientHeight > 0 && !answer.getAnimations().length
  })
  await item.evaluate(el => {
    const summary = el.querySelector("summary")
    summary.click()
    // Reverse during the close without depending on the test runner's frame rate.
    for (const animation of el.getAnimations({ subtree: true })) {
      animation.currentTime = animation.effect.getTiming().duration / 2
    }
    summary.click()
  })
  await item.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished)))
  assert.ok(await item.evaluate(el => el.open && el.querySelector(".answer").clientHeight > 0))
  await toggle.press("Space")
  await page.waitForFunction(() => !document.querySelector("#faq details").open)
  assert.ok(await item.locator("p").isHidden())
})

test("the copy checkmark reflects a successful copy of the selected command", async t => {
  const page = await open(t, { reducedMotion: "reduce" })
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async text => { window.copiedText = text } }
  }))
  const button = page.getByRole("button", { name: "Copy install command" })
  const status = page.locator(".command [role=status]")
  const visible = () => button.evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished))
    return [...el.querySelectorAll("svg")].map(icon => getComputedStyle(icon).opacity === "1")
  })
  await button.press("Enter")
  assert.equal(await page.evaluate(() => window.copiedText), "npx github:schonert/bbq-skill setup codex")
  assert.equal(await status.textContent(), "Copied")
  assert.deepEqual(await visible(), [false, true])
  await page.getByRole("button", { name: "Claude Code" }).click()
  assert.deepEqual(await visible(), [true, false])
  assert.equal(await status.textContent(), "")
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error("Permission denied") } })
  await button.click()
  assert.deepEqual(await visible(), [true, false])
  assert.match(await status.textContent(), /copy the selected command/i)
  assert.equal(await page.evaluate(() => getSelection().toString()), "npx github:schonert/bbq-skill setup claude")
})
