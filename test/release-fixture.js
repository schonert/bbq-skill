import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// Check what a host actually discovers after installing either distribution.
export async function checkLocalInterview(client, version) {
  const { tools } = await client.listTools()
  const { resources } = await client.listResources()
  const uri = `ui://bbq/${version}/interview.html`
  assert.deepEqual(resources.map(r => r.uri), [uri])
  assert.equal(tools.find(t => t.name === "show_interview")._meta.ui.resourceUri, uri)
  assert.deepEqual(tools.map(t => t.name).filter(name => /^open_bbq|relay|^return_bbq_code$/.test(name)), [])
  const [panel] = (await client.readResource({ uri })).contents
  assert.equal(panel.text, readFileSync("plugin/dist/panel.html", "utf8"))
  assert.deepEqual(panel._meta.ui.csp, { connectDomains: [], resourceDomains: [] })
  return tools
}

export const originals = {
  "dist/mattpocock/grilling.md": "skills/productivity/grilling/SKILL.md",
  "dist/mattpocock/domain-modeling.md": "skills/engineering/domain-modeling/SKILL.md",
  "dist/mattpocock/GLOSSARY-FORMAT.md": "skills/engineering/domain-modeling/GLOSSARY-FORMAT.md",
  "dist/mattpocock/ADR-FORMAT.md": "skills/engineering/domain-modeling/ADR-FORMAT.md",
  "assets/Matt-Pocock-skills-LICENSE.txt": "LICENSE"
}

export function release(version) {
  return {
    tag_name: "v" + version, draft: false, prerelease: false,
    assets: [{ name: `bbq-skill-${version}.tgz`, state: "uploaded", digest: "sha256:" + "a".repeat(64) }]
  }
}
