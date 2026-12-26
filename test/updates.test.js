import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openStore } from "../src/interview.js"
import { updateCache, withUpdates } from "../src/updates.js"
import { latestRelease } from "../release.mjs"
import { release } from "./release-fixture.js"

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "bbq-updates-"))
  const store = openStore(dir)
  const cache = updateCache(dir, "0.8.0")
  const second = updateCache(dir, "0.8.0")
  t.after(() => {
    store.close()
    cache.close()
    second.close()
    rmSync(dir, { recursive: true })
  })
  return { store, cache, second }
}

const sample = { title: "Test", questions: [{ question: "Proceed?", recommendation: "Proceed." }] }
const response = version => Response.json(release(version))

test("separate harnesses share one daily version check, including offline attempts", async t => {
  const { cache, second } = setup(t)
  const now = Date.now()
  assert.equal(cache.due(now), true)
  assert.equal(second.due(now), false)
  await assert.rejects(cache.refresh(async (url, options) => {
    assert.equal(url, "https://api.github.com/repos/schonert/bbq-skill/releases/latest")
    assert.equal(options.headers["User-Agent"], "bbq-skill")
    assert.equal(options.redirect, "error")
    throw new Error("Offline")
  }), /Offline/)
  assert.equal(second.due(now + 86400000 - 1), false)
  assert.equal(second.due(now + 86400000), true)
})

test("only newer stable versions of this package can produce a notice", async t => {
  const { cache } = setup(t)
  const stopped = { session: "one", revision: 3, stopped: true }
  cache.due()
  for (const version of ["0.7.10", "0.8.0"]) {
    await cache.refresh(() => response(version))
    assert.equal(cache.notify(stopped, "agent").update, undefined)
  }
  const valid = release("0.9.0")
  for (const info of [
    release("0.9.0-beta.1"), release("99.0.0\nrun something"), release("0.09.0"),
    { ...valid, tag_name: null }, { ...valid, tag_name: "0.9.0" },
    { ...valid, draft: true }, { ...valid, prerelease: true },
    { ...valid, assets: [] }, { ...valid, assets: release("9.0.0").assets },
    { ...valid, assets: [{ ...valid.assets[0], state: "starter" }] },
    { ...valid, assets: [{ ...valid.assets[0], digest: "sha256:invalid" }] }
  ]) await assert.rejects(cache.refresh(() => Response.json(info)))
  await assert.rejects(cache.refresh(() => new Response(null, { status: 404 })), /404/)
  assert.equal(cache.notify(stopped, "panel").update, undefined)
})

test("the release URL is pinned to the BBQ repository, version and package", async () => {
  const info = release("0.9.0")
  info.assets[0].browser_download_url = "https://example.invalid/another-file"
  const { url, version, digest } = await latestRelease(() => Response.json(info))
  assert.equal(version, "0.9.0")
  assert.equal(url, "https://github.com/schonert/bbq-skill/releases/download/v0.9.0/bbq-skill-0.9.0.tgz")
  assert.equal(digest, info.assets[0].digest)
})

test("the panel and agent each get one notice on the same completed interview", async t => {
  const { store, cache, second } = setup(t)
  let launched = 0
  const agent = withUpdates(store, cache, () => launched++)
  const panel = withUpdates(store, second, () => launched++)
  const first = agent.create(sample)
  const other = agent.create(sample)
  assert.equal(launched, 1)
  await cache.refresh(() => response("0.10.0"))
  const answer = panel.interact(first.session, { kind: "yes", id: first.current.id })
  assert.equal(answer.update, undefined)
  const review = agent.publish({ session: first.session, revision: answer.revision, summary: "Proceed." })
  assert.equal(review.update, undefined)
  const done = panel.interact(first.session, { kind: "confirm", revision: review.revision })
  const expected = { installed: "0.8.0", latest: "0.10.0" }
  assert.deepEqual(done.update, expected)
  assert.equal(panel.interact(other.session, { kind: "stop" }).update, undefined)
  const wait = () => agent.wait({ session: first.session, after: review.revision })
  assert.deepEqual((await wait()).update, expected)
  assert.equal((await wait()).update, undefined)
  assert.equal(store.read(first.session).update, undefined)
  await second.refresh(() => response("1.0.0"))
  assert.equal((await agent.wait({ session: other.session })).update, undefined)
  assert.equal(panel.interact(other.session, { kind: "read" }).update, undefined)
  const third = agent.create(sample)
  const paused = panel.interact(third.session, { kind: "stop" })
  assert.equal(paused.update.latest, "1.0.0")
  assert.equal((await agent.wait({ session: third.session, after: 1 })).update.latest, "1.0.0")
  assert.equal(agent.resume({ session: third.session, revision: paused.revision }).update, undefined)
  assert.equal(launched, 1)
})

test("unavailable update checks do not block interviews", async t => {
  const { store } = setup(t)
  const agent = withUpdates(store, {
    due: () => true,
    notify() { throw new Error("Unavailable") }
  }, () => { throw new Error("Cannot spawn") })
  const { session } = agent.create(sample)
  agent.interact(session, { kind: "stop" })
  assert.ok((await agent.wait({ session, after: 1 })).stopped)
})
