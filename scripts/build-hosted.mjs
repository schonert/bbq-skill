// Pipe the standalone Worker module to a private Site's worker/index.js.
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { build } from "esbuild"
import { compact } from "../build-panel.mjs"
import pkg from "../plugin/plugin.json" with { type: "json" }

const { version } = pkg
// ChatGPT caches each panel by URI, separately from the launcher result.
// Fingerprint the bundled HTML before filling in its own build label.
const fingerprint = text => createHash("sha256").update(text).digest("hex").slice(0, 8)
async function card(template, entry) {
  const script = await build({
    entryPoints: [`src/hosted/${entry}.js`], target: "es2020", bundle: true, minify: true, write: false,
    plugins: [compact]
  })
  const html = (await readFile(`src/hosted/${template}.html`, "utf8"))
    .replace(`/*${template}*/`, () => script.outputFiles[0].text.replaceAll("</script", "<\\/script"))
  const id = fingerprint(html)
  return { build: id, text: html.replace(template.toUpperCase() + "_BUILD", id) }
}
const interview = await readFile(`release/bbq-panel-${version}.html`, "utf8")
const panels = {
  connection: await card("check", "connection"),
  relay: await card("relay", "relay-panel"),
  interview: { build: fingerprint(interview), text: interview }
}

const { outputFiles } = await build({
  stdin: {
    contents: `import { createLauncher } from "./src/hosted/launcher.js"
      import home from "./src/hosted/index.html"
      import encodedIcon from "./plugin/assets/bbq.svg"
      export default createLauncher({
        panels: ${JSON.stringify(panels)}, version: "${version}",
        home: home.replace("CHECK_BUILD", "${panels.connection.build}").replace("RELAY_BUILD", "${panels.relay.build}")
          .replace("BBQ_ICON", () => "data:image/svg+xml;base64," + encodedIcon)
      })`,
    resolveDir: process.cwd()
  },
  bundle: true, format: "esm", write: false, loader: { ".html": "text", ".svg": "base64" }
})
process.stdout.write(outputFiles[0].contents)
