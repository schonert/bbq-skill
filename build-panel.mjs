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

export async function buildPanel() {
  const licenses = await Promise.all(["diff", "marked", "sugar-high"].map(name => readFile(`node_modules/${name}/LICENSE`, "utf8")))
  const browser = await build({
    entryPoints: ["src/panel.js"], bundle: true, minify: true, plugins,
    banner: { js: "/* " + licenses.join("\n") + " */" },
    write: false, loader: { ".woff2": "dataurl", ".webp": "dataurl" }, target: "es2022", outfile: "panel.js"
  })
  const html = await readFile("src/panel.html", "utf8")
  return html.replace("/*styles*/", () => browser.outputFiles.find(file => file.path.endsWith(".css")).text)
    .replace("/*script*/", () => browser.outputFiles.find(file => file.path.endsWith(".js")).text.replaceAll("</script", "<\\/script"))
}
