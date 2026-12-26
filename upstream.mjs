import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import pkg from "./package.json" with { type: "json" }

// Keep the two SKILL.md files outside skill discovery. The format guides
// must stay next to domain-modeling so its relative links still work.
const files = {
  "dist/mattpocock/grilling.md": "skills/productivity/grilling/SKILL.md",
  "dist/mattpocock/domain-modeling.md": "skills/engineering/domain-modeling/SKILL.md",
  "dist/mattpocock/GLOSSARY-FORMAT.md": "skills/engineering/domain-modeling/GLOSSARY-FORMAT.md",
  "dist/mattpocock/ADR-FORMAT.md": "skills/engineering/domain-modeling/ADR-FORMAT.md",
  "assets/Matt-Pocock-skills-LICENSE.txt": "LICENSE"
}
const archive = pkg.devDependencies["mattpocock-skills"]
const commit = archive.split("/").at(-1)
if (!/^[0-9a-f]{40}$/.test(commit) || archive !== "https://codeload.github.com/mattpocock/skills/tar.gz/" + commit) {
  throw new Error("Pin mattpocock-skills to a full GitHub commit in package.json.")
}
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex")

// npm ci verifies the upstream archive against package-lock.json. The
// checkout uses its files locally. npm pack includes just the pin and hashes.
export function buildReferences() {
  const hashes = {}
  mkdirSync("plugin/dist/mattpocock", { recursive: true })
  for (const [file, source] of Object.entries(files)) {
    const bytes = readFileSync(join("node_modules/mattpocock-skills", source))
    hashes[file] = sha256(bytes)
    if (source !== "LICENSE") writeFileSync(join("plugin", file), bytes)
  }
  writeFileSync("plugin/dist/upstream.json", JSON.stringify({ commit, hashes }))
}

function verifiedFile(path, hash) {
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return
  const bytes = readFileSync(path)
  if (sha256(bytes) === hash) return bytes
}

export async function installReferences(dir, previous) {
  const manifest = JSON.parse(readFileSync(join(dir, "plugin/dist/upstream.json"), "utf8"))
  if (manifest.commit !== commit) throw new Error("The BBQ build and mattpocock-skills pin do not match.")

  const pending = []
  for (const [file, source] of Object.entries(files)) {
    const hash = manifest.hashes[file]
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Missing checksum for " + source)
    const target = join(dir, "plugin", file)
    if (verifiedFile(target, hash)) continue
    const local = previous && verifiedFile(join(previous, "plugin", file), hash)
    mkdirSync(dirname(target), { recursive: true })
    if (local) writeFileSync(target, local)
    else pending.push({ target, source, hash })
  }
  if (!pending.length) return
  console.log("Fetching private BBQ dependencies from mattpocock/skills at " + commit)
  const downloads = await Promise.all(pending.map(async ({ target, source, hash }) => {
    const url = `https://raw.githubusercontent.com/mattpocock/skills/${commit}/${source}`
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: "error" })
      if (!response.ok) throw new Error("HTTP " + response.status)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (sha256(bytes) !== hash) throw new Error("checksum mismatch")
      return { target, bytes }
    } catch (error) {
      throw new Error(`Cannot install mattpocock/skills/${source} (${error.message}). Retry with access to raw.githubusercontent.com.`)
    }
  }))
  for (const { target, bytes } of downloads) writeFileSync(target, bytes)
}
