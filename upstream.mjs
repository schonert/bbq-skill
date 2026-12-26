import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import pkg from "./package.json" with { type: "json" }

// The two skills share a repository and must come from the same commit.
// Keep their instructions outside skill discovery and preserve relative links.
export const sources = { "assets/Matt-Pocock-skills-LICENSE.txt": "LICENSE" }
for (const [name, skill] of Object.entries(pkg.bbq.externalSkills)) {
  if (skill.version !== "latest") throw new Error("Unsupported skill version for " + name)
  sources[`dist/mattpocock/${name}.md`] = skill.path + "/SKILL.md"
  for (const guide of skill.references ?? []) {
    sources["dist/mattpocock/" + guide] = skill.path + "/" + guide
  }
}

export function lockedCommit(lock) {
  const resolved = lock.packages["node_modules/mattpocock-skills"].resolved
  const match = resolved.match(/^git\+(?:ssh:\/\/git@|https:\/\/)github\.com\/mattpocock\/skills\.git#([0-9a-f]{40})$/)
  if (!match) throw new Error("Expected package-lock.json to resolve mattpocock/skills to a commit.")
  return match[1]
}

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex")

export function buildReferences() {
  const commit = lockedCommit(JSON.parse(readFileSync("package-lock.json", "utf8")))
  const hashes = {}
  rmSync("plugin/dist/mattpocock", { recursive: true, force: true })
  mkdirSync("plugin/dist/mattpocock", { recursive: true })
  for (const [file, source] of Object.entries(sources)) {
    const bytes = readFileSync(join("node_modules/mattpocock-skills", source))
    hashes[file] = sha256(bytes)
    if (source !== "LICENSE") writeFileSync(join("plugin", file), bytes)
  }
  writeFileSync("plugin/dist/upstream.json", JSON.stringify({ commit, hashes }))
  verifyReferences(".")
}

// Check staged files before replacing the current installation. The setup
// process never needs to retrieve or run anything from the upstream project.
export function verifyReferences(dir) {
  const base = join(dir, "plugin")
  const { commit, hashes } = JSON.parse(readFileSync(join(base, "dist/upstream.json"), "utf8"))
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("Missing upstream skill revision.")
  for (const [file, source] of Object.entries(sources)) {
    if (sha256(readFileSync(join(base, file))) !== hashes[file]) {
      throw new Error("Bundled file does not match the checksum for mattpocock/skills/" + source)
    }
  }
}
