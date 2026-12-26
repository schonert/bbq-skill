import { build } from "esbuild"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import pkg from "./package.json" with { type: "json" }
import plugin from "./plugin/plugin.json" with { type: "json" }
import { buildReferences } from "./upstream.mjs"

if (pkg.version !== plugin.version) throw new Error("Keep the npm package and plugin versions in sync.")

const out = "plugin/dist"
await mkdir(out, { recursive: true })
buildReferences()
const browser = await build({
  entryPoints: ["src/panel.js"], bundle: true, minify: true,
  write: false, loader: { ".woff2": "dataurl" }, target: "es2022", outfile: "panel.js"
})
const html = await readFile("src/panel.html", "utf8")
const content = html.replace("/*styles*/", () => browser.outputFiles.find(file => file.path.endsWith(".css")).text)
  .replace("/*script*/", () => browser.outputFiles.find(file => file.path.endsWith(".js")).text.replaceAll("</script", "<\\/script"))
await writeFile(out + "/panel.html", content)
await build({
  entryPoints: ["src/server.js"], bundle: true, minify: true,
  platform: "node", target: "node24", outfile: out + "/bbq.cjs"
})
// Don't ship a second, stale server when rebuilding an older checkout.
await rm(out + "/grill.cjs", { force: true })
