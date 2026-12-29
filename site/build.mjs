import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { build, transform } from "esbuild"
import { parse } from "yaml"
import { z } from "zod"
import { start, discuss } from "../src/interview.js"
import { planPath } from "../src/plans.js"

// Validate the script against the same fields used by the real interview.
const phrase = z.string().trim().min(1)
const phrases = z.array(phrase).min(1)
const question = start.shape.questions.element.extend({
  label: phrase.optional(),
  step: phrase.optional(),
  alternateStep: phrase.optional(),
  exclusion: z.boolean().optional(),
  after: z.record(phrase, phrase).optional(),
  tradeoff: phrase.optional(),
  options: discuss.shape.choices.unwrap().refine(labels => labels.length === 2, "Use two directions").optional(),
  agree: phrases.optional(),
  disagree: phrases.optional()
})
const choice = z.strictObject({
  question: question.shape.question,
  label: question.shape.label,
  choices: discuss.shape.choices.unwrap()
})
const card = z.union([question, choice])
const topic = match => question.extend({
  match,
  adapt: z.literal("alert").optional(),
  open: phrase.optional(),
  replaces: phrases.optional()
})
const demos = z.array(z.strictObject({
  persona: z.string().trim().min(1),
  title: start.shape.title,
  hint: phrase.optional(),
  nextChat: z.strictObject({ prompt: phrase, agree: phrase, disagree: phrase, open: phrase }).optional(),
  plan: z.strictObject({ path: planPath, intro: phrase, rollout: phrase }).optional(),
  questions: z.array(z.union([question.extend({ otherwise: card.optional(), match: phrases.optional() }), choice])).min(1).max(6),
  more: z.array(topic(phrases.optional())).min(1).max(3),
  detours: z.array(topic(phrases)).optional()
})).min(1).parse(parse(await readFile("site/demos.yml", "utf8")))
if (new Set(demos.map(d => d.persona)).size !== demos.length) throw Error("Use unique demo personas")
for (const demo of demos) {
  if (demo.plan && demo.nextChat) throw Error(demo.persona + " needs either a plan or product setup")
  if (demo.questions.at(-1).otherwise) throw Error(demo.persona + " needs a question after otherwise")
  if (demo.questions.some((card, i) => card.match && demo.questions[i - 1]?.otherwise)) {
    throw Error(demo.persona + " can only bring independent questions forward")
  }
  const cards = [...demo.questions.flatMap(card => card.otherwise ? [card, card.otherwise] : [card]), ...demo.more, ...(demo.detours ?? [])]
  if (new Set(cards.map(card => card.question)).size !== cards.length) throw Error(demo.persona + " needs unique questions")
  for (const label of cards.flatMap(card => Object.keys(card.after ?? {}))) {
    if (!cards.some(q => q.label === label)) throw Error(demo.persona + " has no decision labeled " + label)
  }
  for (const label of cards.flatMap(card => card.replaces ?? [])) {
    if (!demo.questions.some(q => q.label === label)) throw Error(demo.persona + " has no question labeled " + label)
  }
}

const out = "site/dist"
await mkdir(out, { recursive: true })
for (const file of [
  "site/sitemap.xml", "site/favicon.svg", "install.sh",
  "site/features-light.webp", "site/features-dark.webp", "site/cover-day.webp", "site/cover-night.webp",
  "docs/cover.jpg", "docs/cover-night.jpg", "plugin/assets/Inter-OFL.txt", "plugin/assets/Lucide-LICENSE.txt",
  "plugin/assets/Matt-Pocock-skills-LICENSE.txt"
]) {
  await copyFile(file, out + "/" + file.split("/").at(-1))
}
await copyFile("node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", out + "/inter.woff2")

// Render the controls at their final size before the interactive gallery starts.
const tabIcons = new Map([["Product", "Layers"], ["Engineering", "CodeXml"], ["Design", "PenTool"]])
const tabs = demos.map(({ persona }, index) => {
  const icon = tabIcons.get(persona)
  const label = persona.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  return `<button role="tab" aria-selected="${index === 0}" tabindex="${index ? -1 : 0}">${icon ? `<i data-icon="${icon}"></i>` : ""}${label}</button>`
})
const [html, styles, features] = await Promise.all(["index.html", "site.css", "features.css"].map(file => readFile("site/" + file, "utf8")))
const css = await transform(styles + "\n" + features, { loader: "css", minify: true })
await writeFile(out + "/index.html", html
  .replace("/* styles */", () => css.code)
  .replace("<!-- demo tabs -->", () => tabs.join("")))

// Only the sandbox can see when its first question is actually laid out.
// The iframe load event fires before the host and the panel finish connecting.
function demoReady() {
  const screen = document.querySelector("#screen")
  let session
  const observer = new MutationObserver(async () => {
    if (!screen.querySelector(":scope > .response")) return
    observer.disconnect()
    const current = session
    // Finish the old card's exit on restart while the frame is still covered.
    for (const animation of document.getAnimations()) {
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish()
    }
    await document.fonts.ready
    if (session !== current) return
    parent.postMessage({ jsonrpc: "2.0", method: "demo/ready", params: { session } }, "*")
  })
  window.addEventListener("message", ({ source, data }) => {
    if (source !== parent || data?.method !== "ui/notifications/tool-result") return
    session = data.params.structuredContent.session
    observer.observe(screen, { childList: true })
  })
}

const panel = await readFile("plugin/dist/panel.html", "utf8")
const demoStyles = await readFile("site/panel.css", "utf8")
await writeFile(out + "/panel.html", panel
  .replace("<head>", '<head>\n  <meta name="robots" content="noindex">')
  // The English scripts use Inter Latin. Keep system fallbacks for typed replies
  // instead of embedding the extra Latin Extended font in every sandbox.
  .replace(/@font-face\{font-family:Inter;[^}]*unicode-range:U\+0100-[^}]*\}/, "")
  // The sandbox cannot autofocus the installed panel's stop confirmation.
  .replace('<button type="button" autofocus>', '<button type="button">')
  .replace("</head>", `<style>${demoStyles}</style></head>`)
  .replace("</body>", `<script>(${demoReady})()</script></body>`))
await build({
  entryPoints: ["site/site.js"], bundle: true, minify: true, target: "es2022",
  define: { DEMOS: JSON.stringify(demos) }, outfile: out + "/site.js"
})
