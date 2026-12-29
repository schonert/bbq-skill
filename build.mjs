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
await writeFile(out + "/panel.html", await buildPanel())
await build({
  entryPoints: ["src/node.js"], bundle: true, minify: true, plugins,
  platform: "node", target: "node24", outfile: out + "/bbq.cjs"
})
// Don't ship a second, stale server when rebuilding an older checkout.
await rm(out + "/grill.cjs", { force: true })
