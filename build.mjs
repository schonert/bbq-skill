import { build } from "esbuild"
import { mkdir, rm, writeFile } from "node:fs/promises"
import pkg from "./package.json" with { type: "json" }
import plugin from "./plugin/plugin.json" with { type: "json" }
import { buildReferences } from "./upstream.mjs"
import { buildPanel, plugins } from "./build-panel.mjs"

if (pkg.version !== plugin.version) throw new Error("Keep the npm package and plugin versions in sync.")

const out = "plugin/dist"
await mkdir(out, { recursive: true })
buildReferences()
const { content } = await buildPanel("src/local-panel.js")
await writeFile(out + "/panel.html", content)
await build({
  entryPoints: ["src/node.js"], bundle: true, minify: true, plugins,
  platform: "node", target: "node24", outfile: out + "/bbq.cjs"
})
// Don't ship a second, stale server when rebuilding an older checkout.
await rm(out + "/grill.cjs", { force: true })


// Experimental resource for clients that support tools provided by the view.
const hosted = await buildPanel("src/hosted/hosted.js", { hosted: true })
if (hosted.inputs.includes("src/interview.js")) throw new Error("The browser build must not load SQLite.")
const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; font-src data:; img-src data:; connect-src \'none\'; form-action \'none\'; base-uri \'none\'">'
await mkdir("release", { recursive: true })
await writeFile(`release/bbq-panel-${pkg.version}.html`, hosted.content.replace("<head>", "<head>\n  " + csp))
