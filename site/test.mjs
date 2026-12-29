import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium, webkit } from "playwright"
import { parse } from "yaml"
import { interview } from "./interview.js"
import { preparePlanReview } from "../src/plans.js"

const demos = parse(readFileSync("site/demos.yml", "utf8"))
const developer = demos.find(demo => demo.persona === "Developer")
const browserType = { chromium, webkit }[process.env.BBQ_BROWSER ?? "chromium"]

function session(demo = demos[0]) {
  const respond = interview(demo)
  const state = respond({ kind: "read" })
  const send = (kind, fields) => respond({ kind, id: state.current?.id, ...fields })
  const type = (text, id = state.current?.id) => send("other", { text, id })
  return { state, send, type }
}

test("every scenario supports its suggested path, all extra topics and a review", () => {
  for (const demo of demos) {
    const { state, send } = session(demo)
    for (const card of [...demo.questions, ...demo.more]) {
      if (demo.more.includes(card)) {
        assert.equal(state.current.purpose, "closing")
        send("continue")
        send("choice", { index: 0 })
      }
      assert.equal(state.current.question, card.question)
      send(card.choices ? "choice" : "yes", { index: 0 })
    }
    if (demo.plan) {
      preparePlanReview(undefined, state)
      for (const card of [...demo.questions, ...demo.more]) assert.ok(state.summary.includes(card.step))
      assert.match(state.summary, /No open questions/)
    } else {
      for (const card of [...demo.questions, ...demo.more]) {
        assert.ok(state.summary.includes("## " + (card.label || card.question) + "\n"))
      }
    }
    send("confirm")
    assert.ok(state.done)
  }
})

test("typing a decision, rejecting a suggestion and skipping take distinct paths", () => {
  for (const demo of demos) {
    const [opening, expected, independent] = demo.questions
    if (!opening.options || !opening.otherwise || !independent) continue
    const { state, send, type } = session(demo)
    type(opening.options[0])
    assert.equal(state.current.question, expected.question)
    type(opening.options[1], state.answers[0].id)
    assert.equal(state.current.question, opening.otherwise.question)
    assert.ok(!state.upcoming.includes(expected.question))
    send("skip", { id: state.answers[0].id })
    assert.equal(state.current.question, independent.question)
    while (!state.current.purpose) send("skip")
    send("wrap_up")
    assert.ok(state.summary.includes((demo.plan ? "- **Open.** " : "## Open questions\n") + opening.question))
  }
})

test("each hint and every extra topic is reachable by typing, with no duplicate follow-up", () => {
  for (const demo of demos) {
    for (const topic of [...(demo.detours ?? []), ...demo.more].filter(card => card.match)) {
      const { state, type, send } = session(demo)
      const original = state.current.question
      type(topic.match[0])
      assert.equal(state.current.question, topic.question)
      assert.equal(state.answers.length, 0)
      const preview = state.upcoming[0]
      send("yes")
      assert.equal(state.current.question, preview)
      assert.equal(state.current.question === original, !topic.replaces)
      assert.equal(state.ready, state.upcoming.length)
      while (state.current && !state.current.purpose) send(state.current.choices ? "choice" : "yes", { index: 0 })
      if (!state.current) continue
      send("continue")
      assert.ok(!state.current.choices.includes(topic.question))
    }
    if (demo.hint) {
      const { state, type, send } = session(demo)
      type(demo.hint)
      assert.notEqual(state.current?.question, demo.questions[0].question, demo.hint)
      const context = demo.questions[0].after?.[state.current?.label]
      if (context) {
        send("yes")
        assert.equal(state.current.context, context)
      }
    }
  }
})

test("one reply can change the pilot and bring forward a timed support alert", () => {
  const { state, type, send } = session(developer)
  type("Include mobile, but alert support after ten minutes.")
  assert.equal(state.answers[0].text, "Include mobile")
  assert.match(state.current.recommendation, /10 minutes/)
  assert.match(state.upcoming[0], /app resends/)
  send("yes")
  assert.match(state.current.question, /app resends/)
  send("yes")
  type("Why?")
  assert.match(state.current.question, /\$84/)
  type("The second one")
  assert.match(state.current.question, /second attempt/)
  send("yes")
  send("yes")
  send("wrap_up")
  assert.match(state.summary, /Alert support after 10 minutes/)
  assert.match(state.summary, /both the web and the app/)
  assert.match(state.summary, /confirmed failure/)
  assert.doesNotMatch(state.summary, /Ruled out|double clicks|not\.toHaveBeenCalled|channel === "web"/i)
})

test("the plan ties exclusions to accepted answers and revises dependent steps after edits", () => {
  const { state, type, send } = session(developer)
  assert.equal(state.skill, "bbq-a-plan-document")
  type(developer.hint)
  assert.equal(state.current.label, "Timeouts")
  type("No")
  for (let i = 1; i < developer.questions.length; i++) send("yes")
  assert.equal(state.current.purpose, "closing")
  assert.equal(state.planPath, undefined)
  send("wrap_up")
  const { summary, planPath } = preparePlanReview(undefined, state)
  assert.equal(planPath, "docs/plans/payment-gateway.md")
  const [decisions, steps] = summary.split("## Implementation")
  assert.ok(decisions.includes("## Decisions\n\n- **Confirmed.** Start with staff"))
  assert.ok(decisions.includes("- **Ruled out.** Don’t retry a timed-out payment on the old gateway."))
  assert.ok(decisions.includes("- **Open.** Ask support"))
  assert.match(steps, /1\. Pilot.*3\. Timeouts/s)
  assert.ok(steps.includes("```ts\n// checkout.test.ts"))
  assert.match(steps, /expect\(legacy\.charge\)\s+\.not\.toHaveBeenCalled\(\)/)
  assert.match(steps, /npm test.*turn off the flag/s)

  send("skip", { id: state.answers[0].id })
  assert.match(state.summary, /- \*\*Open\.\*\* Should we try the old gateway/)
  assert.doesNotMatch(state.summary, /Ruled out|zero calls|not\.toHaveBeenCalled|We’re checking|Try again/)
  assert.ok(state.summary.includes(developer.questions.at(-1).step))
  send("feedback", { text: "Include mobile" })
  assert.match(state.current.question, /app resends/)
  assert.equal(state.planPath, undefined)
  assert.equal(state.summary, null)
  send("yes")
  assert.match(state.summary, /on reconnect/i)
  assert.doesNotMatch(state.summary, /Promise\.all|channel === "web"/)
  preparePlanReview(undefined, state)
})

test("bringing a decision forward keeps the rest of the plan and never asks it twice", () => {
  const { state, type, send } = session()
  type("What about toppings?")
  assert.equal(state.current.label, "Toppings")
  assert.equal(state.ready, 3)
  send("yes")
  assert.equal(state.current.label, "Burger timing")
  assert.deepEqual(state.upcoming, [demos[0].questions[1].question, demos[0].questions[3].question])
  type("Can we have pizza instead?")
  assert.deepEqual(state.upcoming, [demos[0].questions[3].question])
  send("yes")
  assert.equal(state.current.label, "Dessert")
  assert.ok(!state.answers.some(card => card.label === "Toppings"))
})

test("a discussion can settle a decision, keep a custom answer or leave a question open", () => {
  const { state, type, send } = session()
  const [timing, corn, toppings] = demos[0].questions
  type("Why not wait for everyone?")
  assert.deepEqual(state.current.discussion, [{ question: timing.question, reply: "Why not wait for everyone?" }])
  assert.equal(state.ready, 0)
  assert.equal(state.current.question, timing.tradeoff)
  type("Let’s eat together.")
  assert.equal(state.current.question, timing.otherwise.question)
  type("Actually, let's not wait.")
  assert.equal(state.current.question, corn.question)
  assert.equal(state.answers.length, 1)
  type("I’ll bring pickled peaches.")
  send("choice", { index: state.current.choices.indexOf("Use my answer") })
  assert.equal(state.current.question, toppings.question)
  type("Do we have enough plates?")
  send("choice", { index: state.current.choices.indexOf("Leave this open") })
  assert.equal(state.current.purpose, "closing")
  send("wrap_up")
  assert.match(state.summary, /I’ll bring pickled peaches\./)
  assert.match(state.summary, /## Open questions\nDo we have enough plates\?/)
})

test("specific quantities affect the suggestion and revisions replace earlier constraints", () => {
  const grill = session()
  grill.type("My grill only fits four.")
  assert.match(grill.state.current.recommendation, /Grill 4 .*other 2/)
  const { state, type, send } = session(developer)
  type("Can we alert support after two hours?")
  assert.match(state.current.recommendation, /2 hours/)
  type("After six minutes")
  for (let i = 0; i < developer.questions.length; i++) send("yes")
  send("wrap_up")
  assert.match(state.summary, /six minutes/)
  assert.doesNotMatch(state.summary, /two hours|2 hours|15 minutes|Ask support/)
})

test("an edit from the review only discards decisions that depended on the old answer", () => {
  const { state, type, send } = session()
  for (let i = 0; i < 4; i++) send("yes")
  send("wrap_up")
  const [timing, corn, toppings, dessert] = state.answers
  type("Could we do something different?", timing.id)
  assert.equal(state.current.discussion[0].question, timing.question)
  send("choice", { index: 1 })
  assert.equal(state.current.question, timing.otherwise.question)
  assert.deepEqual(state.answers.slice(1), [toppings, dessert])
  assert.equal(state.upcoming.length, 0)
  send("yes")
  assert.ok(!state.summary.includes(corn.recommendation))
  assert.ok(state.summary.includes(timing.otherwise.recommendation))
  send("feedback", { text: "What if it rains?" })
  assert.match(state.current.question, /rains/)
  send("yes")
  assert.match(state.summary, /Set the table indoors/)
  send("feedback", { text: "Mention the hosts." })
  assert.match(state.summary, /## Requested changes\nMention the hosts\./)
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
  return page
}

async function showDemos(page) {
  await page.locator('nav a[href="#demos"]').click()
  await page.locator('#demo-0[aria-busy="false"]').waitFor()
  await page.frameLocator("iframe").first().locator("#screen :is(h1, .decision)").waitFor()
}

async function selected(page, i) {
  await page.waitForFunction(i => {
    const panel = document.querySelectorAll('[role="tabpanel"]')[i]
    const tab = document.querySelectorAll('[role="tab"]')[i]
    const left = document.querySelector(".toolbar").getBoundingClientRect().left
    return !panel.inert && tab.ariaSelected === "true" && Math.abs(panel.getBoundingClientRect().left - left) < 2
  }, i)
}

test("the public page, link preview and sitemap identify the same project without JavaScript", async t => {
  const page = await open(t, { javaScriptEnabled: false })
  const canonical = "https://schonert.github.io/bbq-skill/"
  const og = property => page.locator(`meta[property="og:${property}"]`).getAttribute("content")
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), canonical)
  assert.doesNotMatch(await page.locator('meta[name="robots"]').getAttribute("content"), /noindex/i)
  assert.match(await page.title(), /BBQ.*interview.*Codex.*Claude Code/i)
  assert.match(await page.locator('meta[name="description"]').getAttribute("content"), /grill-me/)
  assert.equal(await og("title"), await page.title())
  assert.equal(await og("url"), canonical)

  const project = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())
  assert.equal(project["@context"], "https://schema.org")
  assert.equal(project["@type"], "SoftwareSourceCode")
  assert.equal(project.url, canonical)
  assert.equal(project.name, await og("site_name"))
  assert.equal(project.codeRepository, await page.locator('nav [data-preview="repo"]').getAttribute("href"))
  assert.equal(project.image, await og("image"))
  const cover = page.locator("#demos img")
  assert.equal(new URL(await cover.getAttribute("src"), canonical).href, project.image)
  assert.deepEqual(await cover.evaluate(img => [img.naturalWidth, img.naturalHeight]),
    [Number(await og("image:width")), Number(await og("image:height"))])

  const urls = await page.evaluate(xml => {
    const sitemap = new DOMParser().parseFromString(xml, "application/xml")
    const entries = sitemap.getElementsByTagNameNS("http://www.sitemaps.org/schemas/sitemap/0.9", "loc")
    return Array.from(entries, loc => loc.textContent)
  }, readFileSync("site/dist/sitemap.xml", "utf8"))
  assert.deepEqual(urls, [canonical])
  await page.goto(new URL("panel.html", page.url()).href)
  assert.equal(await page.locator('meta[name="robots"]').getAttribute("content"), "noindex")
})

const installerURL = "https://schonert.github.io/bbq-skill/install.sh"
const installCommands = ["codex", "claude", ""].map(agent => ({
  agent,
  npx: ("npx github:schonert/bbq-skill setup " + agent).trim(),
  curl: "curl -fsSL " + installerURL + " | bash" + (agent ? " -s -- " + agent : "")
}))

test("the short curl URL serves the repository installer from the Pages build", async t => {
  const page = await open(t)
  const base = await page.locator('link[rel="canonical"]').getAttribute("href")
  assert.equal(new URL("install.sh", base).href, installerURL)
  const script = await page.evaluate(async () => (await fetch("./install.sh")).text())
  assert.equal(script, readFileSync("install.sh", "utf8"))
})

test("both installers for each agent are available without JavaScript", async t => {
  const page = await open(t, { javaScriptEnabled: false, viewport: { width: 320, height: 760 } })
  for (const method of ["npx", "curl"]) {
    const block = page.locator(`[data-installer="${method}"]`)
    assert.deepEqual(await block.locator("code:visible").allTextContents(), installCommands.map(item => item[method]))
    assert.deepEqual(await block.locator("h3").allTextContents(), ["Codex", "Claude Code", "Other agents"])
  }
  assert.equal(await page.locator("button:visible, .demo-placeholder:visible").count(), 0)
  assert.ok(await page.locator("#demos img[alt]").isVisible())
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
})

test("one agent selector updates both copyable commands in place, npx first", async t => {
  const page = await open(t, { viewport: { width: 320, height: 760 }, reducedMotion: "reduce" })
  const initialURL = page.url()
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async text => { window.copiedText = text } }
  }))
  const section = page.locator("#install")
  assert.equal(await section.locator("[role=group], [role=tablist]").count(), 1)
  assert.equal(await section.locator("[aria-pressed=true]").getAttribute("data-agent"), "codex")
  for (const { agent, npx, curl } of installCommands) {
    await section.locator(`[data-agent="${agent}"]`).click()
    const example = await section.locator("blockquote").innerText()
    assert.equal(example, agent === "codex" ? "$bbq setup" : agent === "claude" ? "/bbq setup" : "Use bbq setup to capture our product decisions.")
    const blocks = await section.locator(".command").allInnerTexts()
    assert.deepEqual(blocks.map(text => text.trim()), [npx, curl])
    assert.deepEqual(await section.locator("[role=status]").allTextContents(), ["", ""])
    for (const [method, text] of Object.entries({ npx, curl })) {
      await section.getByRole("button", { name: "Copy " + method + " command" }).press("Enter")
      assert.equal(await page.evaluate(() => window.copiedText), text)
      assert.equal(await section.locator(".command:has(.copied)").getAttribute("data-installer"), method)
    }
    assert.equal(page.url(), initialURL)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
})

test("install controls fit long labels and mirror while shell commands stay left to right", async t => {
  const page = await open(t, { reducedMotion: "reduce" })
  const section = page.locator("#install")
  await section.evaluate(el => {
    el.querySelector("h2").textContent = "BBQ installieren"
    el.querySelector('[data-agent=""]').textContent = "Andere Anwendungen"
  })
  for (const width of [1360, 1008, 768, 660, 520, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 800 })
    for (const dir of ["ltr", "rtl"]) {
      const fits = await section.evaluate((el, direction) => {
        el.dir = direction
        const rect = node => node.getBoundingClientRect()
        const bounds = rect(el)
        const controls = Array.from(el.querySelectorAll("button, h2, code.active"))
        return controls.every((node, i) => {
          const box = rect(node)
          return box.left >= bounds.left - 1 && box.right <= bounds.right + 1 &&
            node.scrollWidth <= node.clientWidth + 1 && controls.slice(i + 1).every(other => {
              const b = rect(other)
              return box.right <= b.left || box.left >= b.right || box.bottom <= b.top || box.top >= b.bottom
            })
        })
      }, dir)
      assert.ok(fits, `${width}px / ${dir}`)
      const [first, second] = await page.locator(".agents button").evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().x))
      assert.equal(first < second, dir === "ltr")
      assert.deepEqual(await section.locator("code.active").evaluateAll(nodes =>
        nodes.map(el => getComputedStyle(el).direction)), ["ltr", "ltr"])
    }
  }
})

test("installation precedes the demos in the menu and on the page", async t => {
  const page = await open(t)
  assert.deepEqual(await page.locator('nav a[href^="#"]').evaluateAll(links => links.map(a => a.hash)), ["#install", "#demos"])
  assert.ok(await page.locator("nav").evaluate(nav => {
    const [install, demos, theme, github] = Array.from(nav.querySelectorAll(":scope > :is(a,button)"), item => item.getBoundingClientRect())
    return theme.left - demos.right > Math.max(demos.left - install.right, github.left - theme.right)
  }))
  assert.equal(await page.locator("#install + #demos").count(), 1)
  const left = await page.locator("#install").evaluate(el => el.getBoundingClientRect().left)
  assert.ok(await page.locator(".intro").evaluate((intro, left) => {
    const range = document.createRange()
    return [...intro.children].every(element => {
      range.selectNodeContents(element)
      return Math.abs(range.getBoundingClientRect().left - left) < 1
    })
  }, left))
  for (const name of ["install", "demos"]) {
    await page.locator('nav a[href="#' + name + '"]').click()
    const section = await page.locator("#" + name).boundingBox()
    assert.ok(section.y >= 0 && section.y < 100)
  }
})

test("the subtitle wraps naturally over three desktop lines within the install column", async t => {
  const page = await open(t)
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator(".intro h1").textContent(), "Teach your agents how you make decisions.")
  assert.equal(await page.locator(".intro p br").count(), 0)
  for (const width of [1360, 1008, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    const layout = await page.locator(".intro p").evaluate(p => {
      const box = p.getBoundingClientRect()
      const column = document.querySelector("#install").getBoundingClientRect()
      return {
        left: box.left, right: box.right, column, heading: document.querySelector("h1").getBoundingClientRect().left,
        lines: Math.round(box.height / parseFloat(getComputedStyle(p).lineHeight)),
        credit: p.querySelector("#original").getBoundingClientRect().right
      }
    })
    assert.equal(layout.left, layout.heading)
    assert.equal(layout.left, layout.column.left)
    assert.equal(layout.right, layout.column.right)
    assert.ok(layout.credit <= layout.right && layout.right < width)
    if (width >= 768) assert.equal(layout.lines, 3)
  }
})

test("external links have arrows and matching previews that work with hover and focus", async t => {
  const page = await open(t)
  const missing = await page.evaluate(() => Array.from(document.links).filter(link => {
    if (link.closest(".hovercard") || link.getAttribute("href").startsWith("#")) return false
    const card = document.getElementById(link.getAttribute("aria-controls"))
    return !link.querySelector("svg") || card?.querySelector("a")?.href !== link.href
  }).map(link => link.textContent))
  assert.deepEqual(missing, [])
  assert.match(await page.locator("#original").getAttribute("href"), /mattpocock\/skills\/.*\/grill-me\/SKILL\.md$/)
  for (const id of ["original", "setup-guide"]) {
    const link = page.locator("#" + id)
    const card = page.locator("#" + (await link.getAttribute("aria-controls")))
    await link.hover()
    await card.locator("a").hover()
    await link.focus()
    await page.keyboard.press("Tab")
    assert.ok(await card.locator("a").evaluate(link => link.matches(":focus-visible")))
    await page.keyboard.press("Escape")
    assert.ok(await card.isHidden())
    assert.ok(await link.evaluate(link => link.matches(":focus")))
  }
})

test("feature copy faces the image with a small top inset and stacks left-aligned on phones", async t => {
  const page = await open(t)
  await page.evaluate(() => document.fonts.ready)
  const layout = () => page.locator("#features article").evaluateAll(rows => rows.map(row => {
    const image = row.querySelector(".feature-art").getBoundingClientRect()
    const heading = row.querySelector("h3")
    const title = heading.getBoundingClientRect()
    const alignment = [heading, row.querySelector("p")].map(el => getComputedStyle(el).textAlign)
    return { image, title, inset: title.top + parseFloat(getComputedStyle(heading).paddingTop) - image.top, alignment }
  }))
  const rows = await layout()
  assert.equal(rows.length, 7)
  for (const [i, { image, title, inset, alignment }] of rows.entries()) {
    assert.ok(inset >= 8 && inset <= 16)
    assert.deepEqual(alignment, i % 2 ? ["right", "right"] : ["left", "left"])
    assert.ok(i % 2 ? title.right < image.left : image.right < title.left)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  for (const { image, title, alignment } of await layout()) {
    assert.deepEqual(alignment, ["left", "left"])
    assert.ok(image.bottom < title.top && image.left === title.left)
  }
})

test("tabs, keyboard, horizontal scrolling and arrows move the same gallery", async t => {
  const page = await open(t)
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

for (const phone of [false, true]) {
  test("Developer follows Pitmaster and previews a payment plan on " + (phone ? "a phone" : "desktop"), async t => {
    const page = await open(t, phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {})
    await showDemos(page)
    const personas = ["Pitmaster", "Developer", "Storyteller", "Lawyer", "Designer"]
    assert.deepEqual(await page.getByRole("tab").allTextContents(), personas)
    assert.deepEqual(await page.locator(".track iframe").evaluateAll(frames => frames.map(f => f.title)),
      personas.map(name => name + " interview"))
    if (phone) await page.getByRole("tab", { name: "Developer" }).tap()
    else await page.locator("#next").click()
    await selected(page, 1)
    assert.match(await page.locator(".caption").innerText(), /\$bbq-a-plan-document/)
    const frame = page.frameLocator('#demo-1[aria-busy="false"] iframe')
    const screen = frame.locator("#screen")
    const button = name => screen.getByRole("button", { name, exact: true })
    await screen.locator(".context pre .syntax-comment").filter({ hasText: "checkout.ts" }).waitFor()
    for (const card of developer.questions) {
      await screen.getByRole("heading", { name: card.question, exact: true }).waitFor()
      assert.ok(await screen.evaluate(async el => {
        // A new phone card slides in from just beyond the right edge.
        await Promise.allSettled(el.getAnimations({ subtree: true }).map(animation => animation.finished))
        const area = el.parentElement
        const nav = el.querySelector(".navigation").getBoundingClientRect()
        const row = el.querySelector(".response .actions").getBoundingClientRect()
        const card = el.closest(".interview").getBoundingClientRect()
        const touch = matchMedia("(pointer: coarse)").matches
        return area.scrollWidth <= area.clientWidth && row.top - nav.bottom === (touch ? 4 : 6) &&
          nav.left - card.left === 16 && card.right - nav.right === 16 &&
          row.left - card.left === 8 && card.right - row.right === 8 && Math.abs(card.bottom - row.bottom - 8) < 1
      }), card.question)
      await button(card.exclusion ? "No" : "Accept").click()
    }
    if (phone) {
      await button("Keep going").click()
      await button("What should support see when Sam calls?").click()
      await screen.getByRole("checkbox", { name: "Order number" }).check()
      await screen.getByRole("textbox").fill("Also show the amount.")
      await button("Send answer").click()
    }
    await button("Wrap up").click()
    const review = screen.getByRole("region", { name: "Review your plan" })
    assert.equal(await review.locator(".plan-path").innerText(), "docs/plans/payment-gateway.md")
    const bullets = review.getByRole("listitem")
    await bullets.filter({ hasText: "Ruled out. Don’t retry" }).waitFor()
    if (phone) await bullets.filter({ hasText: "Order number. Also show the amount." }).waitFor()
    await review.locator("pre .syntax-property").filter({ hasText: "toHaveBeenCalled" }).last().waitFor()
    assert.ok(await review.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth))
    assert.match(await page.locator("#demo-note").innerText(), /No files are saved/)
    await button("Confirm plan").click()
    await screen.getByRole("heading", { name: "Plan confirmed" }).waitFor()
    await page.locator("#restart").click()
    await screen.getByRole("heading", { name: developer.questions[0].question }).waitFor()
    await page.locator("#next").click()
    await selected(page, 2)
    assert.ok(await page.locator("#demo-plan").isHidden())
  })
}

test("phone demos keep the frame and interview corners concentric", async t => {
  const page = await open(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await showDemos(page)
  const panel = page.locator("#demo-0")
  const card = page.frameLocator("#demo-0 iframe").locator(".interview")
  const radius = locator => locator.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius))
  for (const width of [390, 320, 576]) {
    await page.setViewportSize({ width, height: 844 })
    await selected(page, 0)
    const outer = await panel.boundingBox()
    const inner = await card.boundingBox()
    const inset = await radius(panel) - await radius(card)
    const left = inner.x - outer.x
    const top = inner.y - outer.y
    const gaps = [left, top, outer.width - inner.width - left, outer.height - inner.height - top]
    assert.ok(gaps.every(gap => Math.abs(gap - inset) <= 1), width + "px gaps " + gaps)
  }
})

test("the persona pill follows fractional gallery scroll and the first agent change animates", async t => {
  const page = await open(t)
  await page.evaluate(() => document.fonts.ready)
  const moving = await page.locator("#install .agents").evaluate(group => {
    const pill = group.querySelector(".selection-pill")
    group.querySelector('[data-agent="claude"]').click()
    return pill.getAnimations().some(animation => animation.transitionProperty === "clip-path")
  })
  assert.ok(moving)
  await page.locator(".track").evaluate(track => {
    track.style.scrollSnapType = "none"
    track.scrollLeft = (track.children[1].offsetLeft - track.children[0].offsetLeft) / 2
  })
  await page.waitForFunction(() => {
    const pill = document.querySelector("[role=tablist] .selection-pill")
    const [a, b] = Array.from(document.querySelectorAll("[role=tab]"), tab => tab.getBoundingClientRect())
    const box = pill.getBoundingClientRect()
    const [, right, , left] = getComputedStyle(pill).clipPath.match(/[\d.]+px/g).map(parseFloat)
    return Math.abs(box.left + left - (a.left + b.left) / 2) < 1 &&
      Math.abs(box.right - right - (a.right + b.right) / 2) < 1
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  assert.equal(await page.locator(".selection-pill:visible").count(), 0)
})

test("the gallery reserves its space and only reveals a ready panel", async t => {
  const page = await open(t, { reducedMotion: "reduce" })
  const script = Promise.withResolvers()
  const panel = Promise.withResolvers()
  await page.route("**/site.js", async route => { await script.promise; await route.fallback() })
  await page.route("**/panel.html", async route => { await panel.promise; await route.fallback() })
  await page.reload({ waitUntil: "commit" })
  const height = () => page.locator("#demos").evaluate(el => el.offsetHeight)
  await page.locator(".demo-placeholder").waitFor()
  const initial = await height()
  script.resolve()
  const frame = page.locator("#demo-0 iframe")
  await frame.waitFor({ state: "attached" })
  assert.equal(await frame.getAttribute("src"), null)
  assert.equal(await height(), initial)
  assert.ok(await frame.evaluate(el => el.inert && getComputedStyle(el).opacity === "0"))
  await page.locator("#theme").click()
  await page.locator('nav a[href="#demos"]').click()
  await page.locator("#demo-0 iframe[src]").waitFor({ state: "attached" })
  panel.resolve()
  await page.locator('#demo-0[aria-busy="false"]').waitFor()
  await page.frameLocator("#demo-0 iframe").locator('html[data-theme="dark"] #screen h1').waitFor()
  assert.ok(await frame.evaluate(el => !el.inert && getComputedStyle(el).opacity === "1"))
  assert.equal(await height(), initial)
})

test("scripted interviews run inside the bundled panel and retain separate progress", async t => {
  const page = await open(t, { reducedMotion: "reduce" })
  await showDemos(page)
  const frame = page.frameLocator("iframe").first()
  const button = name => frame.getByRole("button", { name, exact: true })
  await frame.locator("[data-kind=upcoming]").getByText(demos[0].questions[1].question).waitFor()
  await frame.getByRole("textbox").fill("Let’s all eat together.")
  await frame.getByRole("textbox").press("Enter")
  await frame.locator("#screen > .loading").filter({ hasText: /Checking what still applies/ }).waitFor()
  assert.equal(await frame.locator(".loading + .note").textContent(), "Let’s all eat together.")
  await frame.getByRole("heading", { name: demos[0].questions[0].otherwise.question, exact: true }).waitFor()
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
  const recap = frame.locator(".recap")
  await recap.getByText("Let’s all eat together.").waitFor()
  assert.ok(await recap.evaluate(area => {
    area.scrollTop = area.scrollHeight
    const header = document.querySelector("header").getBoundingClientRect()
    const actions = document.querySelector(".actions.review").getBoundingClientRect()
    const box = area.getBoundingClientRect()
    return area.scrollTop > 0 && Math.abs(box.top - header.bottom) < 1 && Math.abs(box.bottom - actions.top) < 1
  }))
  await button("Confirm decisions").click()
  await frame.getByRole("heading", { name: "Decisions confirmed" }).waitFor()
  await page.locator("#restart").click()
  await frame.locator("#screen").getByText(demos[0].questions[0].question, { exact: true }).waitFor()
})

test("typing on a phone opens discussion, changes the plan and survives a restart during checking", async t => {
  const page = await open(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await showDemos(page)
  const frame = page.frameLocator("#demo-0 iframe")
  const type = async text => {
    await frame.getByRole("textbox").fill(text)
    await frame.getByRole("button", { name: /Send answer|Send reply/ }).click()
    await frame.locator("#screen > .loading").waitFor()
    assert.equal(await frame.locator("#screen > .note").textContent(), text)
  }
  await type(await page.locator("#demo-note em").textContent())
  await frame.locator("#recommendation").filter({ hasText: "Grill 4" }).waitFor()
  await frame.getByRole("button", { name: "Accept", exact: true }).click()
  await frame.getByRole("heading", { name: /two batches/ }).waitFor()
  await type("Why?")
  await frame.locator(".conversation .reply").filter({ hasText: "Why?" }).waitFor()
  await frame.getByRole("button", { name: "Eat together", exact: true }).click()
  await frame.getByRole("heading", { name: /wait for everyone/ }).waitFor()
  await type("What if it rains?")
  await page.locator("#restart").click()
  await frame.getByRole("heading", { name: /two batches/ }).waitFor()
  await page.waitForTimeout(1200)
  assert.equal(await frame.locator("#screen h1").textContent(), demos[0].questions[0].question)
  assert.equal(await page.locator("#demo-note em").textContent(), demos[0].hint)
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
  await showDemos(page)
  await page.frameLocator("iframe").first().locator("html[data-theme=dark]").waitFor()
  for (const name of ["Claude Code", "Other", "Codex"]) {
    await page.getByRole("button", { name, exact: true }).tap()
    const agent = { "Claude Code": "claude", Other: "", Codex: "codex" }[name]
    const { npx, curl } = installCommands.find(item => item.agent === agent)
    assert.deepEqual(await page.locator(".command code:visible").allInnerTexts(), [npx, curl])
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
  for (const link of await page.locator("#faq details:last-child p > a").all()) {
    await link.tap()
    const target = page.locator(".hovercard:visible a")
    assert.equal(await target.getAttribute("href"), await link.getAttribute("href"))
  }
  await page.keyboard.press("Escape")
  assert.equal(await page.locator(".hovercard:visible").count(), 0)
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
  const button = page.getByRole("button", { name: "Copy npx command" })
  const statuses = page.locator(".command [role=status]")
  const visible = () => button.evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished))
    return [...el.querySelectorAll("svg")].map(icon => getComputedStyle(icon).opacity === "1")
  })
  await button.press("Enter")
  assert.equal(await page.evaluate(() => window.copiedText), installCommands[0].npx)
  assert.deepEqual(await statuses.allTextContents(), ["Copied", ""])
  assert.deepEqual(await visible(), [false, true])
  await page.getByRole("button", { name: "Claude Code" }).click()
  assert.deepEqual(await visible(), [true, false])
  assert.deepEqual(await statuses.allTextContents(), ["", ""])
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error("Permission denied") } })
  for (const method of ["npx", "curl"]) {
    const block = page.locator(`[data-installer="${method}"]`)
    await block.locator("button").click()
    assert.equal(await block.locator(".copied").count(), 0)
    assert.match(await block.locator("[role=status]").textContent(), /copy the selected command/i)
    assert.equal(await page.evaluate(() => getSelection().toString()), installCommands[1][method])
  }
})

test("a delayed clipboard response cannot change feedback for a newer copy", async t => {
  const page = await open(t)
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: text => text.startsWith("npx") ? new Promise(resolve => { window.finishCopy = resolve }) : Promise.resolve() }
  }))
  await page.getByRole("button", { name: "Copy npx command" }).click()
  await page.getByRole("button", { name: "Copy curl command" }).click()
  await page.evaluate(() => window.finishCopy())
  assert.deepEqual(await page.locator(".command [role=status]").allTextContents(), ["", "Copied"])
})
