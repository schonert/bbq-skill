import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadLocales } from "../src/locales.js"

test("locale filenames determine the available languages across JSON and YAML", t => {
  const dir = mkdtempSync(join(tmpdir(), "bbq-locales-"))
  t.after(() => rmSync(dir, { recursive: true }))
  const write = (file, contents) => writeFileSync(join(dir, file), contents)
  write("en.json", JSON.stringify({ saved: "Resume with {skill}." }))
  write("da.yml", "saved: Fortsæt med {skill}.")
  write("fr-CA.yaml", "saved: Reprendre avec {skill}.")
  write("README.md", "Translation notes")
  assert.deepEqual(loadLocales(dir), {
    en: { saved: "Resume with {skill}." },
    da: { saved: "Fortsæt med {skill}." },
    "fr-CA": { saved: "Reprendre avec {skill}." }
  })

  write("da.yml", "saved: Fortsæt med {command}.")
  assert.throws(() => loadLocales(dir), /placeholders.*da\.saved/)
  write("da.yml", "saved: false")
  assert.throws(() => loadLocales(dir), /translation.*da\.saved/)
  write("da.yml", "other: Andet")
  assert.throws(() => loadLocales(dir), /translation.*da\.saved/)
  write("da.json", "{}")
  assert.throws(() => loadLocales(dir), /Duplicate locale.*da/)
})
