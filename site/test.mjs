import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { chromium, webkit } from "playwright"
import { parse } from "yaml"
import { interview } from "./interview.js"
import { preparePlanReview } from "../src/plans.js"

const demos = parse(readFileSync("site/demos.yml", "utf8"))
const product = demos.find(demo => demo.nextChat)
const developer = demos.find(demo => demo.plan)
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
      assert.equal(state.current.question === original, !topic.replaces?.includes(demo.questions[0].label))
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

test("bringing a decision forward keeps the rest of the interview and never asks it twice", () => {
  const { state, type, send } = session()
  const [checkout, signup, , refunds] = product.questions
  type("How do we measure this?")
  assert.equal(state.current.label, "Success measure")
  assert.equal(state.ready, 3)
  send("yes")
  assert.equal(state.current.question, checkout.question)
  assert.deepEqual(state.upcoming, [signup.question, refunds.question])
  send("yes")
  send("yes")
  type("We have no receipt page.")
  assert.deepEqual(state.upcoming, [refunds.question])
  send("yes")
  assert.equal(state.current.question, refunds.question)
  assert.ok(!state.answers.some(card => card.label === signup.label))
})

test("a discussion can settle a decision, keep a custom answer or leave a question open", () => {
  const { state, send, type } = session()
  const [checkout, invitation, measure] = product.questions
  type("Why not require an account?")
  assert.deepEqual(state.current.discussion, [{ question: checkout.question, reply: "Why not require an account?" }])
  assert.equal(state.ready, 0)
  assert.equal(state.current.question, checkout.tradeoff)
  type("Require an account.")
  assert.equal(state.current.question, checkout.otherwise.question)
  type("Actually, let guests pay.")
  assert.equal(state.current.question, invitation.question)
  assert.equal(state.answers.length, 1)
  type("Include an invitation in the shipping notice.")
  send("choice", { index: state.current.choices.indexOf("Use my answer") })
  assert.equal(state.current.question, measure.question)
  type("Do we count returning shoppers?")
  send("choice", { index: state.current.choices.indexOf("Leave this open") })
  send("yes")
  assert.equal(state.current.purpose, "closing")
  send("wrap_up")
  assert.ok(state.setupReview.findings.includes("Include an invitation in the shipping notice."))
  assert.ok(state.setupReview.excluded.includes("Do we count returning shoppers?"))
})

test("the next request uses the final checkout decision and never assumes a skipped answer", () => {
  for (const [kind, expectation] of [["yes", "agree"], ["other", "disagree"], ["skip", "open"]]) {
    const { state, send } = session()
    send(kind, kind === "other" ? { text: "Require an account" } : {})
    while (!state.current.purpose) send("yes")
    send("wrap_up")
    assert.deepEqual(state.setupReview.managed.map(file => file.path), ["PRINCIPLES.md", "GOALS.md", "GLOSSARY.md"])
    assert.equal(state.setupReview.excluded.includes(product.questions[0].question), kind === "skip")
    send("confirm")
    assert.ok(state.done)
    assert.ok(state.summary.includes(product.nextChat.prompt))
    assert.ok(state.summary.includes(product.nextChat[expectation]))
  }
})

test("a change in the support alert replaces the earlier wait time", () => {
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
  for (const _ of product.questions) send("yes")
  send("wrap_up")
  const [checkout, signup, measure, refunds] = state.answers
  type("Could we do something different?", checkout.id)
  assert.equal(state.current.discussion[0].question, checkout.question)
  send("choice", { index: 1 })
  assert.equal(state.current.question, checkout.otherwise.question)
  assert.deepEqual(state.answers.slice(1), [measure, refunds])
  assert.equal(state.upcoming.length, 0)
  send("yes")
  assert.ok(!state.summary.includes(signup.recommendation))
  assert.ok(state.summary.includes(checkout.otherwise.recommendation))
  send("feedback", { text: "What about gifts?" })
  assert.match(state.current.question, /gift/)
  send("yes")
  assert.match(state.summary, /without prices/)
  send("feedback", { text: "Mention our warehouse." })
  assert.ok(state.setupReview.excluded.includes("Mention our warehouse."))
  send("confirm")
  assert.ok(state.summary.includes(product.nextChat.disagree))
  assert.ok(!state.summary.includes(product.nextChat.agree))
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
  assert.match(await page.title(), /BBQ.*product planning.*Codex.*Claude Code/i)
  const description = await page.locator('meta[name="description"]').getAttribute("content")
  assert.match(description, /product decisions.*Markdown.*Codex.*Claude Code/)
  assert.equal(await og("title"), await page.title())
  assert.equal(await og("description"), description)
  assert.equal(await og("image:alt"), await page.locator('meta[name="twitter:image:alt"]').getAttribute("content"))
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
  await page.emulateMedia({ colorScheme: "dark" })
  await page.reload()
  assert.ok(await cover.evaluate(img => img.currentSrc.endsWith("/cover-night.jpg") && img.naturalWidth > 0))
  assert.match(await page.locator(".guidance").evaluate(el => getComputedStyle(el, "::after").backgroundImage), /features-dark\.webp/)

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
  const cover = page.locator("#demos img[alt]")
  assert.ok(await cover.isVisible())
  assert.deepEqual(await cover.evaluate(el => [el.getBoundingClientRect().width, getComputedStyle(el).borderRadius]), [320, "0px"])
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
    assert.equal(example, agent === "codex" ? "$bbq-setup" : agent === "claude" ? "/bbq-setup" : "Use bbq-setup to capture our product decisions.")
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

test("the main links follow the page and the intro goes straight to the demo or setup", async t => {
  const page = await open(t)
  const sections = await page.locator("main > section:not(#interviews)").evaluateAll(items => items.map(el => "#" + el.id))
  assert.deepEqual(sections, ["#demos", "#features", "#install", "#faq"])
  assert.deepEqual(await page.locator('nav a[href^="#"]').evaluateAll(links => links.map(a => a.hash)), ["#top", ...sections])
  assert.equal(await page.locator(".intro + #demos").count(), 1)
  for (const name of ["install", "demos", "features"]) {
    const link = name === "features" ? "nav" : ".intro"
    await page.locator(link + ' a[href="#' + name + '"]').click()
    const section = await page.locator("#" + name).boundingBox()
    assert.ok(section.y >= 0 && section.y < 100)
  }
  await page.locator("nav .brand").click()
  assert.equal(await page.evaluate(() => scrollY), 0)
})

test("the product headline, actions and skill credits fit from phone to desktop", async t => {
  const page = await open(t)
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator(".intro h1").textContent(), "Teach your agents how you build products.")
  assert.equal(await page.locator(".intro br").count(), 0)
  for (const width of [1360, 1008, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    const layout = await page.locator(".intro").evaluate(intro => {
      const lines = el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))
      const [install, demo] = [...intro.querySelectorAll(".actions a")].map(el => el.getBoundingClientRect())
      const sources = [...intro.querySelectorAll(".credit a[data-preview]")].map(el => el.getBoundingClientRect())
      return {
        title: lines(intro.querySelector("h1")), subtitle: lines(intro.querySelector("p")),
        aligned: install.top === demo.top && install.right < demo.left,
        credits: sources.every(el => el.top > demo.bottom && el.bottom < intro.getBoundingClientRect().bottom + 1) &&
          sources[0].top === sources[1].top && sources[1].bottom < sources[2].top,
        fits: document.documentElement.scrollWidth <= innerWidth
      }
    })
    assert.ok(layout.aligned && layout.credits && layout.fits, width + "px")
    assert.equal(layout.title, 2, width + "px")
    if (width >= 768) assert.equal(layout.subtitle, 2)
  }
})

test("the credits distinguish the original interviews, bundled skills and inspirations for setup", async t => {
  const page = await open(t, { javaScriptEnabled: false })
  const readme = readFileSync("README.md", "utf8")
  const links = await page.locator(".credit a, #faq a").evaluateAll(anchors =>
    Object.fromEntries(anchors.map(a => [a.textContent, a.getAttribute("href")])))
  for (const [label, ref] of Object.entries({
    "grill-me": "grill-me-source", "grill-with-docs": "with-docs",
    "grilling": "grilling", "domain-modeling": "domain-modeling"
  })) {
    assert.ok(readme.includes(`[${ref}]: ${links[label]}`), label)
  }
  assert.equal(links["Matt Pocock"], "https://github.com/mattpocock/skills")
  assert.equal(links["Lauren Tan"], "https://x.com/poteto/status/2137630422595231887")
  assert.equal(links["Lauren Tan (@poteto)"], links["Lauren Tan"])
  assert.deepEqual(await page.locator("#faq dt").allTextContents(), ["/design-principles", "/project-goals", "/empirical-research"])
  assert.equal(await page.locator("#faq dd").count(), 3)
  assert.match(await page.locator("#faq details").filter({ hasText: "grill-with-docs" }).textContent(), /bundles both skills unchanged/)
  assert.deepEqual(readFileSync("site/dist/" + links["original MIT notice"]), readFileSync("plugin/assets/Matt-Pocock-skills-LICENSE.txt"))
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
  for (const link of await page.locator(".credit a[data-preview], #setup-guide").all()) {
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

test("product guidance and plan changes get wider previews and larger type than the interview rows", async t => {
  const page = await open(t)
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1360, 1008, 390, 320]) {
    await page.setViewportSize({ width, height: 840 })
    const sizes = await page.evaluate(() => {
      const measure = el => {
        const image = el.querySelector(".feature-art")
        const heading = el.querySelector("h2, h3")
        return {
          row: el.getBoundingClientRect(), image: image.getBoundingClientRect(), title: heading.getBoundingClientRect(),
          heading: parseFloat(getComputedStyle(heading).fontSize), copy: parseFloat(getComputedStyle(el.querySelector("p")).fontSize)
        }
      }
      return {
        wide: Array.from(document.querySelectorAll("#features article"), measure),
        small: measure(document.querySelector(".feature-grid article"))
      }
    })
    assert.equal(sizes.wide.length, 3)
    for (const { row, image, title, heading, copy } of sizes.wide) {
      assert.ok(heading > sizes.small.heading && heading > copy)
      if (width >= 1008) {
        assert.ok(row.width > sizes.small.row.width && image.width > sizes.small.image.width)
        assert.ok(image.right < title.left || title.right < image.left)
      } else {
        assert.ok(image.bottom < title.top && image.left === title.left)
        assert.ok(row.left > 0 && row.right < width)
      }
    }
  }
})

test("the first load requests the saved cover and defers the screenshots until a feature is near", async t => {
  const page = await open(t, { colorScheme: "light", viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true })
  await page.evaluate(() => localStorage.setItem("bbq-theme", "dark"))
  const images = []
  page.on("request", request => {
    if (request.url().endsWith(".webp")) images.push(request.url().split("/").at(-1))
  })
  await page.reload()
  await page.locator('#demo-0[aria-busy="false"]').waitFor()
  assert.deepEqual(images, ["cover-night.webp"])
  const screenshot = page.waitForResponse("**/features-dark.webp")
  await page.locator("#interviews").scrollIntoViewIfNeeded()
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".history"), "::after").backgroundImage.includes("features-dark.webp"))
  assert.ok((await screenshot).ok())
  assert.deepEqual(images, ["cover-night.webp", "features-dark.webp"])
})

test("the cover and all six screenshots follow the theme on separate layers", async t => {
  const page = await open(t, { colorScheme: "dark" })
  await page.locator("nav a[href='#features']").click()
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".guidance"), "::after").backgroundImage !== "none")
  const checkImages = async (mode, landscape, width) => {
    await page.setViewportSize({ width, height: 840 })
    const covers = await page.locator(".stage, .feature-art").evaluateAll(cards => cards.map(el => {
      const style = getComputedStyle(el)
      return [style.backgroundImage, style.outlineStyle]
    }))
    const panels = await page.locator(".feature-art:not(.sources)").evaluateAll(cards => cards.map(el => {
      const style = getComputedStyle(el, "::after")
      return [style.backgroundImage, style.backgroundPosition, style.content]
    }))
    assert.equal(covers.length, 8)
    for (const [url, outline] of covers) {
      assert.ok(url.includes("cover-" + landscape + ".webp"))
      assert.equal(outline, "none")
    }
    assert.equal(panels.length, 6)
    assert.equal(new Set(panels.map(([, position]) => position)).size, 6)
    for (const [url, , content] of panels) {
      assert.ok(url.includes("features-" + mode + ".webp"))
      assert.notEqual(content, "none")
    }
    await page.evaluate(urls => Promise.all(urls.map(url => {
      const image = new Image()
      image.src = url.match(/url\(["']?(.*?)["']?\)/)[1]
      return image.decode()
    })), [covers[0][0], panels[0][0]])
  }
  await checkImages("dark", "night", 1280)
  await page.locator("#theme").click()
  await checkImages("light", "day", 390)
  await page.locator("#theme").click()
  await checkImages("dark", "night", 390)
})

test("the project file preview shows the paths and access from the setup guide", async t => {
  const page = await open(t, { viewport: { width: 320, height: 760 } })
  const source = page.locator("#source-markdown")
  const table = page.locator("#source-table")
  await page.getByRole("button", { name: "View source" }).press("Enter")
  assert.ok(await table.isHidden())
  assert.ok(await source.isVisible())
  assert.ok(readFileSync("docs/setup.md", "utf8").includes(await source.textContent()))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.getByRole("button", { name: "View table" }).click()
  assert.ok(await source.isHidden())
  assert.ok(await table.isVisible())
})

test("feature copy faces the image with a small top inset and stacks left-aligned on phones", async t => {
  const page = await open(t)
  await page.evaluate(() => document.fonts.ready)
  const layout = () => page.locator(".feature-grid article").evaluateAll(rows => rows.map(row => {
    const image = row.querySelector(".feature-art").getBoundingClientRect()
    const heading = row.querySelector("h3")
    const title = heading.getBoundingClientRect()
    const alignment = [heading, row.querySelector("p")].map(el => getComputedStyle(el).textAlign)
    return { image, title, inset: title.top + parseFloat(getComputedStyle(heading).paddingTop) - image.top, alignment }
  }))
  const rows = await layout()
  assert.equal(rows.length, 4)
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

test("the caption and restart button stay put between demos", async t => {
  const page = await open(t, { reducedMotion: "reduce" })
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 840 })
    let first
    for (const [i, demo] of demos.entries()) {
      await page.getByRole("tab").nth(i).click()
      await selected(page, i)
      assert.equal(await page.locator("#demo-note q").textContent(), demo.hint)
      const layout = await page.locator(".caption, .caption p, #demo-note, #restart, #features").evaluateAll(elements =>
        elements.map(el => [el.offsetLeft, el.offsetTop, el.offsetHeight]))
      first ??= layout
      assert.deepEqual(layout, first, demo.persona + " at " + width + "px")
    }
  }
})

for (const phone of [false, true]) {
  test("Engineering follows Product and previews a payment plan on " + (phone ? "a phone" : "desktop"), async t => {
    const page = await open(t, phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {})
    await showDemos(page)
    const personas = ["Product", "Engineering", "Design"]
    assert.deepEqual(await page.getByRole("tab").allTextContents(), personas)
    assert.deepEqual(await page.locator(".track iframe").evaluateAll(frames => frames.map(f => f.title)),
      personas.map(name => name + " interview"))
    if (phone) await page.getByRole("tab", { name: "Engineering" }).tap()
    else await page.locator("#next").click()
    await selected(page, 1)
    assert.equal(await page.locator("#demo-note q").textContent(), developer.hint)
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
    if (phone) await page.getByRole("tab", { name: "Design" }).tap()
    else await page.locator("#next").click()
    await selected(page, 2)
    assert.equal(await page.locator("#demo-note q").textContent(), demos[2].hint)
  })
}

test("the mobile demo fills the screen width with square corners and only the panel’s own inset", async t => {
  const page = await open(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await showDemos(page)
  const stage = page.locator(".stage")
  const card = page.frameLocator("#demo-0 iframe").locator(".interview")
  for (const width of [390, 320, 576, 660]) {
    await page.setViewportSize({ width, height: 844 })
    await selected(page, 0)
    const outer = await stage.boundingBox()
    const frame = await page.locator("#demo-0 iframe").boundingBox()
    assert.deepEqual([outer.x, outer.width, frame.x, frame.width], [0, width, 0, width])
    assert.equal(await stage.evaluate(el => getComputedStyle(el).borderRadius), "0px")
    if (width > 600) continue
    const selector = await page.getByRole("tablist").boundingBox()
    const inner = await card.boundingBox()
    const left = inner.x - outer.x
    const top = inner.y - selector.y - selector.height
    const gaps = [left, top, outer.width - inner.width - left, outer.y + outer.height - inner.y - inner.height]
    assert.ok(gaps.every(gap => Math.abs(gap - 10) <= 1), width + "px gaps " + gaps)
  }
  await page.setViewportSize({ width: 1176, height: 844 })
  assert.ok((await stage.boundingBox()).x > 0)
  assert.ok(await stage.evaluate(el => parseFloat(getComputedStyle(el).borderRadius) > 0))
})

test("the persona pill follows fractional gallery scroll and the first agent change animates", async t => {
  const page = await open(t)
  await page.evaluate(() => document.fonts.ready)
  await page.locator('[data-agent="claude"]').click()
  const moving = await page.locator("#install .agents").evaluate(group => {
    const pill = group.querySelector(".selection-pill")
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
  const page = await open(t, { reducedMotion: "reduce", viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true })
  const script = Promise.withResolvers()
  const panel = Promise.withResolvers()
  await page.route("**/site.js", async route => { await script.promise; await route.fallback() })
  await page.route("**/panel.html", async route => { await panel.promise; await route.fallback() })
  await page.reload({ waitUntil: "commit" })
  const layout = () => page.locator(".intro .actions a, [role=tablist], .track").evaluateAll(nodes =>
    nodes.map(el => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]))
  await page.locator(".demo-placeholder").waitFor()
  // WebKit waits for the blocked script before settling document.fonts.ready.
  await page.waitForFunction(() => document.fonts.check("500 14px Inter"))
  const initial = await layout()
  assert.deepEqual(await page.getByRole("tab").allTextContents(), demos.map(demo => demo.persona))
  script.resolve()
  const frame = page.locator("#demo-0 iframe")
  await frame.waitFor({ state: "attached" })
  assert.deepEqual(await layout(), initial)
  assert.ok(await frame.evaluate(el => el.inert && getComputedStyle(el).opacity === "0"))
  await page.locator("#theme").click()
  await page.locator('nav a[href="#demos"]').click()
  await page.locator("#demo-0 iframe[src]").waitFor({ state: "attached" })
  panel.resolve()
  await page.locator('#demo-0[aria-busy="false"]').waitFor()
  await page.frameLocator("#demo-0 iframe").locator('html[data-theme="dark"] #screen h1').waitFor()
  assert.ok(await frame.evaluate(el => !el.inert && getComputedStyle(el).opacity === "1"))
  assert.deepEqual(await layout(), initial)
  assert.equal(await page.locator(".track iframe[src]").count(), 1)
  await page.getByRole("tab", { name: "Engineering" }).tap()
  await page.locator('#demo-1[aria-busy="false"]').waitFor()
  assert.equal(await page.locator(".track iframe[src]").count(), 2)
})

test("scripted interviews run inside the bundled panel and retain separate progress", async t => {
  const page = await open(t, { reducedMotion: "reduce" })
  await showDemos(page)
  const frame = page.frameLocator("iframe").first()
  const button = name => frame.getByRole("button", { name, exact: true })
  await frame.locator("[data-kind=upcoming]").getByText(demos[0].questions[1].question).waitFor()
  await frame.getByRole("textbox").fill("Require an account.")
  await frame.getByRole("textbox").press("Enter")
  await frame.locator("#screen > .loading").filter({ hasText: /Checking what still applies/ }).waitFor()
  assert.equal(await frame.locator(".loading + .note").textContent(), "Require an account.")
  await frame.getByRole("heading", { name: demos[0].questions[0].otherwise.question, exact: true }).waitFor()
  await button("History").waitFor()
  await page.locator("#next").click()
  await selected(page, 1)
  await page.locator("#prev").click()
  await selected(page, 0)
  await button("Stop").click()
  await button("Wrap up").click()
  await frame.locator(".recap").getByText("Require an account.").waitFor()
  await button("Back to interview").click()
  await frame.getByRole("heading", { name: demos[0].questions[0].otherwise.question, exact: true }).waitFor()
  await button("Stop").click()
  await button("Continue later").click()
  await page.getByRole("button", { name: "Resume demo" }).click()
  for (let i = 1; i < demos[0].questions.length; i++) {
    await frame.locator("#screen :is(.choices button, .actions .primary)").first().click()
  }
  await button("Keep going").click()
  await button("Back").click()
  await button("Wrap up").click()
  const recap = frame.locator(".recap")
  await recap.getByText("Require an account.").waitFor()
  assert.ok(await recap.evaluate(area => {
    area.scrollTop = area.scrollHeight
    const header = document.querySelector("header").getBoundingClientRect()
    const actions = document.querySelector(".actions.review").getBoundingClientRect()
    const box = area.getBoundingClientRect()
    return area.scrollTop > 0 && Math.abs(box.top - header.bottom) < 1 && Math.abs(box.bottom - actions.top) < 1
  }))
  await button("Confirm setup").click()
  await frame.getByRole("heading", { name: "Decisions confirmed" }).waitFor()
  await recap.getByText(product.nextChat.disagree).waitFor()
  await page.locator("#restart").click()
  await frame.locator("#screen").getByText(demos[0].questions[0].question, { exact: true }).waitFor()
  await button("Stop").click()
  await button("Stop and discard").click()
  await button("Discard").click()
  await frame.getByRole("heading", { name: "Interview discarded" }).waitFor()
  assert.equal(await frame.locator(".resume-command").count(), 0)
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
  await type(await page.locator("#demo-note q").textContent())
  await frame.locator("#recommendation").filter({ hasText: "recurring orders" }).waitFor()
  await frame.getByRole("button", { name: "Yes", exact: true }).click()
  await frame.getByRole("heading", { name: product.questions[0].question }).waitFor()
  await type("Why?")
  await frame.locator(".conversation .reply").filter({ hasText: "Why?" }).waitFor()
  await frame.getByRole("button", { name: "Require an account", exact: true }).click()
  await frame.getByRole("heading", { name: product.questions[0].otherwise.question }).waitFor()
  await type("What about gifts?")
  await page.locator("#restart").click()
  await frame.getByRole("heading", { name: product.questions[0].question }).waitFor()
  await page.waitForTimeout(1200)
  assert.equal(await frame.locator("#screen h1").textContent(), demos[0].questions[0].question)
  assert.equal(await page.locator("#demo-note q").textContent(), demos[0].hint)
})

test("skill links, theme and setup commands work on a phone", async t => {
  const page = await open(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const credit = await page.locator(".credit").boundingBox()
  for (const link of await page.locator(".credit a[data-preview]").all()) {
    await link.tap()
    const preview = page.locator(".hovercard:visible a")
    assert.equal(await preview.getAttribute("href"), await link.getAttribute("href"))
    const card = await preview.boundingBox()
    assert.ok(card.x >= 0 && card.x + card.width <= 390 && card.y > credit.y + credit.height)
  }
  await page.keyboard.press("Escape")
  assert.equal(await page.locator(".hovercard:visible").count(), 0)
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
      const answer = el.querySelector(".answer > :first-child")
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
    summary.dispatchEvent(new MouseEvent("click", { detail: 1, cancelable: true }))
    // Reverse during the close without depending on the test runner's frame rate.
    for (const animation of el.getAnimations({ subtree: true })) {
      animation.currentTime = animation.effect.getTiming().duration / 2
    }
    summary.dispatchEvent(new MouseEvent("click", { detail: 1, cancelable: true }))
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
