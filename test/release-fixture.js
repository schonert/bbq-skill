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
