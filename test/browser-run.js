import { readFileSync } from "node:fs"
import { join } from "node:path"
import { scenario } from "../.agents/skills/a2a/scripts/scenario.mjs"

export function browserRun(run, browser) {
  let page
  const visibleScreen = () => page.locator("body").ariaSnapshot()
  async function snapshot() {
    // Playwright can finish a click while the panel is still submitting the answer.
    await page.locator('#screen[aria-busy="true"]').waitFor({ state: "hidden" })
    return visibleScreen()
  }

  async function show(id, before) {
    const url = readFileSync(join(run, "panel.url"), "utf8").trim()
    if (!/^http:\/\/127\.0\.0\.1:\d+\/#[-\w]+$/.test(url)) throw new Error("Wait for the local BBQ link.")
    page = await browser.newPage()
    page.setDefaultTimeout(7500)
    page.on("pageerror", error => console.error(error.message))
    // Capture keyboard actions and History edits before they reach the server.
    await page.route("**/action", async route => {
      try {
        const action = route.request().postDataJSON()
        if (action.kind !== "read") await before(action, await visibleScreen())
      } catch {
        console.error("Could not record browser evidence. Submission blocked.")
        return route.abort()
      }
      await route.continue()
    })

    // Navigation errors can include the private fragment. Never echo the link.
    const first = await Promise.all([
      page.waitForResponse("**/action").then(response => response.json()),
      page.goto(url)
    ]).then(([state]) => state).catch(() => null)
    if (first?.session !== id) {
      await page.close()
      throw new Error("Cannot open the expected local BBQ panel. Check the server.")
    }
    await page.locator("#stop:visible, .welcome").waitFor()
    return snapshot()
  }

  const runSteps = scenario(run, { show, hide: () => page?.close() })
  return { ...runSteps, snapshot, get page() { return page } }
}
