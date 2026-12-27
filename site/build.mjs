import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { build } from "esbuild"
import { parse } from "yaml"
import { z } from "zod"
import { start, discuss } from "../src/interview.js"

// Validate the script against the same fields used by the real interview.
const question = start.shape.questions.element
const choice = question.pick({ question: true }).extend({ choices: discuss.shape.choices.unwrap() })
const card = z.union([question, choice])
const demos = z.array(z.strictObject({
  persona: z.string().trim().min(1),
  title: start.shape.title,
  questions: z.array(z.union([question.extend({ otherwise: card.optional() }), choice])).min(1).max(6),
  more: z.array(question).min(1).max(3)
})).min(1).parse(parse(await readFile("site/demos.yml", "utf8")))
if (new Set(demos.map(d => d.persona)).size !== demos.length) throw Error("Use unique demo personas")
for (const demo of demos) {
  if (demo.questions.at(-1).otherwise) throw Error(demo.persona + " needs a question after otherwise")
}

const out = "site/dist"
await mkdir(out, { recursive: true })
for (const file of [
  "site/index.html", "site/site.css", "site/features.css",
  "site/features-light.png", "site/features-dark.png", "site/meadow.webp",
  "docs/cover.jpg", "plugin/assets/Inter-OFL.txt", "plugin/assets/Lucide-LICENSE.txt"
]) {
  await copyFile(file, out + "/" + file.split("/").at(-1))
}
await copyFile("node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", out + "/inter.woff2")
// Allow scroll gestures at the edge of the embedded panel to reach the page.
const panel = await readFile("plugin/dist/panel.html", "utf8")
await writeFile(out + "/panel.html", panel.replace("</head>", "<style>*{overscroll-behavior:auto!important}</style></head>"))
await build({
  entryPoints: ["site/site.js"], bundle: true, minify: true, target: "es2022",
  define: { DEMOS: JSON.stringify(demos) }, outfile: out + "/site.js"
})
