import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { checkSkills, skillReleaseNotes } from "../scripts/update-skills.mjs"
import { lockedCommit, sources } from "../upstream.mjs"
import { originals } from "./release-fixture.js"

test("a skill release includes accumulated changes and leaves Unreleased empty", () => {
  const current = "## Unreleased\n\n- Added a feature.\n\n## 1.0.0\n"
  const next = skillReleaseNotes(current, "1.0.1", "a".repeat(40))
  assert.match(next, /^## Unreleased\n\n## 1\.0\.1\n\n- Updated the bundled/)
  assert.ok(next.endsWith("\n\n- Added a feature.\n\n## 1.0.0\n"))
})

test("only changes to the skills, guides or license trigger a release", t => {
  const repo = mkdtempSync(join(tmpdir(), "bbq-upstream-test-"))
  t.after(() => rmSync(repo, { recursive: true, force: true }))
  const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim()
  git("init", "--quiet", "-b", "main")
  const change = (file, contents) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true })
    writeFileSync(join(repo, file), contents)
    git("add", "--", file)
    git("-c", "user.name=BBQ", "-c", "user.email=bbq@example.invalid", "commit", "-qm", "Change " + file)
    return git("rev-parse", "HEAD")
  }
  assert.deepEqual(sources, originals)
  let current = change("README.md", "Baseline")
  assert.deepEqual(checkSkills(current, repo), { latest: current, changed: [] })
  const unrelated = change("skills/productivity/another/SKILL.md", "Another skill")
  assert.deepEqual(checkSkills(current, repo), { latest: unrelated, changed: [] })
  for (const file of Object.values(originals)) {
    const latest = change(file, "New content")
    assert.deepEqual(checkSkills(current, repo), { latest, changed: [file] })
    current = latest
  }
  const guide = originals["dist/mattpocock/ADR-FORMAT.md"]
  change(guide, "Changed")
  change(guide, "New content")
  assert.deepEqual(checkSkills(current, repo).changed, [])
})

test("builds require a locked commit from the original repository", () => {
  const commit = "1".repeat(40)
  const resolve = resolved => lockedCommit({ packages: { "node_modules/mattpocock-skills": { resolved } } })
  assert.equal(resolve("git+https://github.com/mattpocock/skills.git#" + commit), commit)
  assert.throws(() => resolve("git+https://github.com/mattpocock/skills.git#main"))
  assert.throws(() => resolve("git+https://github.com/other/skills.git#" + commit))
})
