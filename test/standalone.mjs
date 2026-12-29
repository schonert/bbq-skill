// Run after pack:standalone. Exercise the exact executable built by each release runner.
import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import pkg from "../package.json" with { type: "json" }
import { standaloneTarget } from "../release.mjs"

const binary = resolve("release/bbq")
const name = `bbq-${pkg.version}-${standaloneTarget()}.gz`
const archive = resolve("release", name)
const sha = createHash("sha256").update(readFileSync(archive)).digest("hex")
const checksums = sha + "  " + name + "\n"
const script = readFileSync("install.sh", "utf8")
const json = file => JSON.parse(readFileSync(file, "utf8"))

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "bbq standalone "))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const root = join(home, ".local/share/bbq/current")
  const bin = join(home, ".local/bin/bbq")
  const env = { HOME: home, PATH: home + ":/usr/bin:/bin", BBQ_ASSET: archive, BBQ_DATA: join(home, "sessions") }
  const opts = { cwd: home, env, encoding: "utf8", timeout: 20000, stdio: "pipe" }
  const manifest = join(home, "SHA256SUMS")
  writeFileSync(manifest, checksums)
  const fake = (name, body) => writeFileSync(join(home, name), "#!/bin/bash\nset -eu\n" + body, { mode: 0o755 })
  // No network access. Only the exact release URLs can succeed.
  fake("curl", `while [[ $# -gt 0 ]]; do
  case "$1" in
    https://github.com/schonert/bbq-skill/releases/latest/download/SHA256SUMS) cat "$HOME/SHA256SUMS"; exit ;;
    https://github.com/schonert/bbq-skill/releases/download/v${pkg.version}/${name}) test "$2" = -o; cp "$BBQ_ASSET" "$3"; exit ;;
  esac
  shift
done
exit 9`)
  const run = (file, ...args) => execFileSync(file, args, opts)
  const install = (...args) => execFileSync("bash", ["-s", "--", ...args], { ...opts, input: script })
  const tool = (file, name, args) => JSON.parse(execFileSync(file, [name], {
    ...opts, input: JSON.stringify(args), env: { ...env, PATH: "" }
  }))
  return { home, root, bin, manifest, opts, env, run, fake, tool, install }
}

test("Bash installs a complete package, validates updates and serves the panel with no Node on PATH", async t => {
  const { home, root, bin, manifest, env, run, tool, install } = fixture(t)
  for (const bad of ["", checksums.repeat(2), checksums.replace(pkg.version, "0.1.0-beta.1"), "0".repeat(64) + checksums.slice(64)]) {
    writeFileSync(manifest, bad)
    assert.throws(() => install())
    assert(!existsSync(root))
  }
  writeFileSync(manifest, checksums)
  install()
  assert.match(run(bin, "doctor"), /passed/)
  assert.equal(run(bin, "--version").trim(), pkg.version)
  const { bbq } = json(join(root, "mcp.json")).mcpServers
  assert.equal(bbq.command, join(root, "plugin/dist/bbq"))
  assert.equal(readlinkSync(bin), bbq.command)
  const skills = ["bbq-a-plan-document", "bbq-setup", "bbq-review", "bbq-with-docs"]
  for (const name of skills) {
    assert.equal(readlinkSync(join(home, ".agents/skills", name)), join(root, "skills", name))
    assert.ok(existsSync(join(root, "skills", name, "agents/openai.yaml")))
  }
  assert.deepEqual(json(join(root, "plugin/mcp.json")).mcpServers.bbq, bbq)
  assert.equal(json(join(root, "plugin/dist/release.json")).command, bbq.command)
  assert.ok(existsSync(join(root, "plugin/skills/interview/product.md")))
  const context = tool(bin, "project", {})
  assert.equal(context.hasLocalMap, false)
  const setup = tool(bin, "start_interview", { skill:"bbq", title:"Product", setup:{}, questions:[], project:context.project })
  const proposal = tool(bin, "review-setup", { session:setup.session, revision:1, findings:[], sources:[] })
  assert.equal(proposal.done,false)
  assert.throws(() => run(bin,"save-setup",setup.session), /not been approved/)
  const { session } = tool(bin, "start_interview", {
    title: "Keep me", questions: [{ question: "Where?", recommendation: "Outside" }]
  })
  const client = new Client({ name: "standalone", version: "1.0" })
  await client.connect(new StdioClientTransport({ ...bbq, cwd: home, env: { ...env, PATH: "" } }))
  try {
    const { tools } = await client.listTools()
    const uri = tools.find(t => t.name === "show_interview")._meta.ui.resourceUri
    assert.equal(uri, `ui://bbq/${pkg.version}/interview.html`)
    assert.equal((await client.readResource({ uri })).contents[0].text, readFileSync("plugin/dist/panel.html", "utf8"))
  } finally { await client.close() }
  const skill = join(root, "plugin/dist/mattpocock/grilling.md")
  writeFileSync(skill, "damaged")
  writeFileSync(manifest, "0".repeat(64) + checksums.slice(64))
  assert.throws(() => run(bin, "update"), /checksum/)
  assert.equal(readFileSync(skill, "utf8"), "damaged")
  writeFileSync(manifest, checksums)
  run(bin, "update")
  assert.equal(readFileSync(skill, "utf8"), readFileSync("plugin/dist/mattpocock/grilling.md", "utf8"))
  assert.equal(tool(bin, "wait_for_answer", { session }).title, "Keep me")
  assert.throws(() => run(bin, "rollback"), /No earlier/)
  const other = join(home, ".agents/skills/bbq")
  rmSync(other)
  mkdirSync(other)
  run(bin, "uninstall")
  assert(existsSync(other))
  assert(!existsSync(bin))
  for (const name of skills) {
    assert.throws(() => readlinkSync(join(home, ".agents/skills", name)), { code: "ENOENT" })
  }
  assert(!existsSync(root))
  assert(existsSync(join(env.BBQ_DATA, "sessions.sqlite")))
})

test("offline setup honors conflicts, remembers Codex and migrates only its own Claude registration", t => {
  const { home, root, bin, run, fake } = fixture(t)
  // Codex can report the physical marketplace path even when setup used an alias.
  mkdirSync(join(home, ".local"))
  mkdirSync(join(home, "storage"))
  symlinkSync(join(home, "storage"), join(home, ".local/share"))
  const registered = join(home, "registered")
  fake("claude", `case "$*" in
  *"mcp get bbq") cat "$HOME/registered" ;;
  "mcp remove bbq -s user") rm "$HOME/registered" ;;
  "mcp add --scope user bbq -- "*) printf "Command: %s\\nArgs: %s\\n" "$7" "$8" > "$HOME/registered" ;;
  *) exit 9 ;;
esac`)
  fake("codex", `echo "$*" >> "$HOME/codex-log"
if [[ "$*" == "plugin list"* ]]; then
  printf '{"installed":[{"pluginId":"bbq@bbq-skill","enabled":true,"source":{"path":"%s/plugin"}}]}' "$(pwd -P)"
fi`)
  writeFileSync(registered, "Command: node\nArgs: unrelated.cjs")
  assert.throws(() => run(binary, "setup", "claude"), /another MCP server/)
  assert(!existsSync(root))
  run(process.execPath, resolve("cli.mjs"), "setup", "codex")
  const legacy = join(root, "plugin/dist/bbq.cjs")
  writeFileSync(registered, "Command: node\nArgs: " + legacy)
  run(binary, "setup", "claude")
  assert.equal(readFileSync(registered, "utf8").trim(), "Command: " + join(root, "plugin/dist/bbq") + "\nArgs: mcp")
  assert.equal(readFileSync(join(home, "codex-log"), "utf8").split("plugin add bbq@bbq-skill").length, 3)
  run(bin, "setup", "claude")
  const response = execFileSync(process.execPath, [legacy, "list_languages"], { input: "{}", env: { HOME: home } })
  assert(JSON.parse(response).languages.includes("en"))
  assert.throws(() => run(process.execPath, resolve("cli.mjs"), "update"), /standalone/)
})

test("GitHub launcher selects the native asset, verifies the digest, and keeps Node migrations explicit", t => {
  const { home, root, bin, opts, run } = fixture(t)
  for (const file of ["cli.mjs", "release.mjs", "upstream.mjs", "setup.mjs", "package.json"]) copyFileSync(file, join(home, file))
  const preload = join(home, "github.mjs")
  writeFileSync(preload, `import { readFileSync } from "node:fs"
globalThis.fetch = async url => {
  if (url === "https://api.github.com/repos/schonert/bbq-skill/releases/latest") {
    return Response.json({ tag_name:"v${pkg.version}", draft:false, prerelease:false,
      assets:[{ name:"${name}", state:"uploaded", digest:"sha256:" + (process.env.BAD || "${sha}") }] })
  }
  if (url === "https://github.com/schonert/bbq-skill/releases/download/v${pkg.version}/${name}") return new Response(readFileSync(process.env.BBQ_ASSET))
  throw new Error("Unrecognized URL " + url)
}`)
  const git = (...args) => run(process.execPath, "--import", pathToFileURL(preload).href, "cli.mjs", ...args)
  opts.env.BAD = "0".repeat(64)
  assert.throws(() => git("setup"), /checksum/)
  delete opts.env.BAD
  git("setup", "--skills-dir", "custom skills")
  assert(existsSync(join(home, "custom skills/bbq/SKILL.md")))
  git("update")
  assert.match(run(bin, "doctor"), /passed/)
  run(bin, "uninstall")
  run(process.execPath, resolve("cli.mjs"), "setup")
  assert.throws(() => git("update"), /archive or checksum/)
  assert.equal(json(join(root, "install.json")).standalone, false)
  git("update", "--standalone")
  assert.equal(json(join(root, "install.json")).standalone, true)
})

test("the notification preference throttles checks, honors opt-out and never auto-updates by default", t => {
  const { home, bin, manifest, run, fake, env } = fixture(t)
  run(binary, "setup")
  const log = join(home, "log")
  fake("curl", `echo called >> "$HOME/log"
case "$*" in
  *SHA256SUMS*) cat "$HOME/SHA256SUMS" ;;
  *) exit 9 ;;
esac`)
  writeFileSync(manifest, checksums.replace(pkg.version, "99.1.0"))
  assert.match(run(bin, "updates"), /notify/)
  env.BBQ_NO_UPDATE_CHECK = "1"
  assert.equal(run(bin, "check-update"), "")
  delete env.BBQ_NO_UPDATE_CHECK
  run(bin, "updates", "manual")
  run(bin, "check-update")
  assert(!existsSync(log))
  run(bin, "updates", "notify")
  assert.match(run(bin, "check-update"), /99.1.0 is available/)
  assert.equal(run(bin, "check-update"), "")
  assert.equal(readFileSync(log, "utf8"), "called\n")
  run(bin, "updates", "automatic")
  assert.throws(() => run(bin, "check-update"))
  assert.match(run(bin, "doctor"), /passed/)
  assert.throws(() => run(bin, "updates", "unrecognized"))
})

test("rollback rechecks the previous installation and leaves other files alone", t => {
  const { home, root, bin, run } = fixture(t)
  run(binary, "setup")
  const previous = join(root, "../previous")
  mkdirSync(previous)
  writeFileSync(join(previous, "other"), "untouched")
  assert.throws(() => run(bin, "rollback"), /unrecognized/)
  assert.equal(readFileSync(join(previous, "other"), "utf8"), "untouched")
  rmSync(previous, { recursive: true })
  // An older executable fixture implements the two offline preflight commands.
  const info = json(join(root, "install.json"))
  const planLink = join(home, ".agents/skills/bbq-a-plan-document")
  rmSync(planLink)
  rmSync(join(root, "skills/bbq-a-plan-document"), { recursive: true })
  writeFileSync(join(root, "install.json"), JSON.stringify({ ...info, version: "0.0.1" }))
  writeFileSync(join(root, "plugin/dist/bbq"), `#!/bin/bash
case "$1" in
  --version) echo 0.0.1 ;;
  list_languages) echo '{"languages":["en"]}' ;;
  *) exit 1 ;;
esac`)
  run(binary, "apply-update")
  assert.equal(readlinkSync(planLink), join(root, "skills/bbq-a-plan-document"))
  const skill = join(previous, "plugin/dist/mattpocock/grilling.md")
  const original = readFileSync(skill)
  writeFileSync(skill, "broken")
  assert.throws(() => run(bin, "rollback"), /checksum/)
  assert.equal(run(bin, "--version").trim(), pkg.version)
  writeFileSync(skill, original)
  run(bin, "rollback")
  assert.throws(() => readlinkSync(planLink), { code: "ENOENT" })
  assert.equal(run(bin, "--version").trim(), "0.0.1")
  assert.equal(json(join(root, "install.json")).version, "0.0.1")
  assert.equal(json(join(previous, "install.json")).version, pkg.version)
})

test("custom homes, concurrent changes and misplaced session data are handled safely", t => {
  const { home, bin, run, env } = fixture(t)
  mkdirSync(join(home, "storage"))
  symlinkSync(join(home, "storage"), join(home, "alias"))
  const custom = join(home, "alias", "custom location")
  env.BBQ_HOME = custom
  run(binary, "setup")
  delete env.BBQ_HOME
  assert.match(run(bin, "doctor"), /custom location/)
  const lock = join(custom, ".install-lock")
  mkdirSync(lock)
  assert.throws(() => run(bin, "uninstall"), /in progress/)
  assert(existsSync(lock))
  rmSync(lock, { recursive: true })
  env.BBQ_DATA = join(custom, "current", "sessions")
  assert.throws(() => run(bin, "apply-update"), /session directory/)
  assert.throws(() => run(bin, "uninstall"), /session directory/)
  delete env.BBQ_DATA
  run(bin, "update")
  assert.match(run(bin, "doctor"), /custom location/)
  run(bin, "uninstall")
})
