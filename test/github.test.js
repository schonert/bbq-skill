import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import pkg from "../package.json" with { type: "json" }
import { latestRelease } from "../release.mjs"
import { release } from "./release-fixture.js"

test("the installer only accepts stable releases with a matching uploaded archive", async () => {
  const valid = release("0.9.0")
  for (const info of [
    release("0.9.0-beta.1"), release("99.0.0\nrun something"), release("0.09.0"),
    { ...valid, tag_name: null }, { ...valid, tag_name: "0.9.0" },
    { ...valid, draft: true }, { ...valid, prerelease: true },
    { ...valid, assets: [] }, { ...valid, assets: release("9.0.0").assets },
    { ...valid, assets: [{ ...valid.assets[0], state: "starter" }] },
    { ...valid, assets: [{ ...valid.assets[0], digest: "sha256:invalid" }] }
  ]) await assert.rejects(latestRelease(() => Response.json(info)))
  await assert.rejects(latestRelease(() => new Response(null, { status: 404 })), /404/)
})

test("the release URL is pinned to the BBQ repository, version and package", async () => {
  const info = release("0.9.0")
  info.assets[0].browser_download_url = "https://example.invalid/another-file"
  const { url, version, digest } = await latestRelease((url, options) => {
    assert.equal(url, "https://api.github.com/repos/schonert/bbq-skill/releases/latest")
    assert.equal(options.headers["User-Agent"], "bbq-skill")
    assert.equal(options.redirect, "error")
    return Response.json(info)
  })
  assert.equal(version, "0.9.0")
  assert.equal(url, "https://github.com/schonert/bbq-skill/releases/download/v0.9.0/bbq-skill-0.9.0.tgz")
  assert.equal(digest, info.assets[0].digest)
})

test("Git launchers install verified releases without a build or registry and preserve the last good install", t => {
  const home = mkdtempSync(join(tmpdir(), "bbq-git-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = {
    PATH: [dirname(process.execPath), process.env.PATH].join(delimiter),
    HOME: home, npm_config_cache: join(home, "cache"), npm_config_offline: "true",
    npm_config_audit: "false", npm_config_update_notifier: "false"
  }
  const [pack] = JSON.parse(execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", home], { env }))
  const archive = join(home, pack.filename)
  const info = release(pkg.version)
  info.assets[0].digest = "sha256:" + createHash("sha256").update(readFileSync(archive)).digest("hex")
  const metadata = join(home, "release.json")
  writeFileSync(metadata, JSON.stringify(info))

  // A Git install has no built assets. Give it a different version to catch
  // accidental use of the launcher's version in place of the release.
  const repo = join(home, "source")
  mkdirSync(repo)
  writeFileSync(join(repo, "package.json"), JSON.stringify({ ...pkg, version: "0.0.1" }))
  for (const file of ["cli.mjs", "setup.mjs", "release.mjs", "upstream.mjs"]) copyFileSync(file, join(repo, file))
  const git = (...args) => execFileSync("git", args, { cwd: repo, env })
  git("init", "--quiet")
  git("add", ".")
  git("-c", "user.name=BBQ", "-c", "user.email=bbq@example.invalid", "commit", "-qm", "Git launcher")
  const source = "git+" + pathToFileURL(repo)

  const preload = join(home, "github.mjs")
  writeFileSync(preload, `
    import { readFileSync } from "node:fs"
    globalThis.fetch = async url => {
      if (url === "https://api.github.com/repos/schonert/bbq-skill/releases/latest") {
        return new Response(readFileSync(${JSON.stringify(metadata)}))
      }
      if (url !== "https://github.com/schonert/bbq-skill/releases/download/v${pkg.version}/${pack.filename}") {
        throw new Error("Unexpected request to " + url)
      }
      if (process.env.DOWNLOAD_ERROR) return new Response(null, {status: 503})
      return new Response(readFileSync(${JSON.stringify(archive)}))
    }
  `)
  env.NODE_OPTIONS = "--import=" + pathToFileURL(preload)
  const run = (bin, ...args) => spawnSync(bin, args, { cwd: home, env, encoding: "utf8", timeout: 20000 })
  const npx = (...args) => run("npx", "--yes", source, ...args)
  const first = npx("setup", "--skills-dir", "custom agent/skills")
  assert.equal(first.status, 0, first.stderr)
  const root = join(home, ".local/share/bbq/current")
  const server = join(root, "plugin/dist/bbq.cjs")
  assert.equal(JSON.parse(readFileSync(join(root, "install.json"))).version, pkg.version)
  assert.equal(realpathSync(join(home, "custom agent/skills/bbq")), join(root, "skills/bbq"))

  writeFileSync(server, "last good install")
  env.DOWNLOAD_ERROR = "1"
  assert.match(npx("update").stderr, /503/)
  delete env.DOWNLOAD_ERROR
  writeFileSync(metadata, JSON.stringify(release(pkg.version)))
  assert.match(npx("update").stderr, /checksum/)
  writeFileSync(metadata, JSON.stringify(release("0.0.1")))
  assert.match(npx("update").stderr, /newer than/)
  assert.equal(readFileSync(server, "utf8"), "last good install")

  writeFileSync(metadata, JSON.stringify(info))
  const update = npx("update")
  assert.equal(update.status, 0, update.stderr)
  assert.deepEqual(readFileSync(server), readFileSync("plugin/dist/bbq.cjs"))
  const prefix = join(home, "global")
  const install = run("npm", "install", "-g", "--prefix", prefix, source)
  assert.equal(install.status, 0, install.stderr)
  const setup = run(join(prefix, "bin/bbq-skill"), "setup")
  assert.equal(setup.status, 0, setup.stderr)
  assert.equal(realpathSync(join(home, ".agents/skills/bbq-with-docs")), join(root, "skills/bbq-with-docs"))
})
