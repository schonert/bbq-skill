import { build } from "esbuild"
import { readFile } from "node:fs/promises"
import { languages, locales } from "./src/locales.js"

// Inline the same catalog in both builds without shipping the filesystem loader or YAML parser.
export const plugins = [{
  name: "locales",
  setup(build) {
    build.onLoad({ filter: /[/\\]src[/\\]locales\.js$/ }, () => ({
      contents: JSON.stringify({ languages, locales }), loader: "json"
    }))
  }
}]

// The hosted interview travels in one MCP response. Use system fonts and
// Zod's default error language. BBQ's own translations stay in the panel.
export const compact = {
  name: "hosted-panel",
  setup(build) {
    build.onLoad({ filter: /[/\\]zod[/\\]v4[/\\]locales[/\\]index\.js$/ }, () => ({
      contents: 'export { default as en } from "./en.js"'
    }))
    build.onLoad({ filter: /[/\\]src[/\\]panel\.css$/ }, async ({ path }) => ({
      contents: (await readFile(path, "utf8")).replace(/@font-face\s*\{[^}]*\}/g, ""), loader: "css"
    }))
  }
}

export async function buildPanel(entry, { hosted = false } = {}) {
  const browser = await build({
    entryPoints: [entry], metafile: true, bundle: true, minify: true, plugins: hosted ? [...plugins, compact] : plugins,
    write: false, loader: { ".woff2": "dataurl" }, target: "es2022", outfile: "panel.js"
  })
  const html = await readFile("src/panel.html", "utf8")
  const content = html.replace("/*styles*/", () => browser.outputFiles.find(file => file.path.endsWith(".css")).text)
    .replace("/*script*/", () => browser.outputFiles.find(file => file.path.endsWith(".js")).text.replaceAll("</script", "<\\/script"))
  return { content, inputs: Object.keys(browser.metafile.inputs) }
}
