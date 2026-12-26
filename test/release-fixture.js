import { readFileSync } from "node:fs"
import pkg from "../package.json" with { type: "json" }

const commit = pkg.devDependencies["mattpocock-skills"].split("/").at(-1)
export const upstreamURL = `https://raw.githubusercontent.com/mattpocock/skills/${commit}/`
export const originals = {
  "dist/mattpocock/grilling.md": "skills/productivity/grilling/SKILL.md",
  "dist/mattpocock/domain-modeling.md": "skills/engineering/domain-modeling/SKILL.md",
  "dist/mattpocock/GLOSSARY-FORMAT.md": "skills/engineering/domain-modeling/GLOSSARY-FORMAT.md",
  "dist/mattpocock/ADR-FORMAT.md": "skills/engineering/domain-modeling/ADR-FORMAT.md",
  "assets/Matt-Pocock-skills-LICENSE.txt": "LICENSE"
}

export function upstreamResponse(url) {
  const file = Object.values(originals).find(path => upstreamURL + path === url)
  if (!file) throw new Error("Unexpected request to " + url)
  return new Response(readFileSync(new URL("../node_modules/mattpocock-skills/" + file, import.meta.url)))
}

export function release(version) {
  return {
    tag_name: "v" + version, draft: false, prerelease: false,
    assets: [{ name: `bbq-skill-${version}.tgz`, state: "uploaded", digest: "sha256:" + "a".repeat(64) }]
  }
}
