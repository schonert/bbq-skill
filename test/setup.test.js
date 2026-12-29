import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { tmpdir } from "node:os"

const skills = ["bbq", "bbq-a-plan-document", "bbq-review", "bbq-setup", "bbq-with-docs"]

function temporaryHome(t) {
  const home = mkdtempSync(join(tmpdir(), "bbq-setup-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}

function assertSkillLinks(profile) {
  for (const name of skills) {
    const skill = realpathSync(join(profile, "skills", name))
    assert.equal(skill, resolve("skills", name))
    assert.equal(realpathSync(join(skill, "../../plugin/skills/interview/SKILL.md")), resolve("plugin/skills/interview/SKILL.md"))
  }
}

test("the panel links to the original skills and their format guides outside skill discovery", () => {
  const links = file => [...readFileSync(file, "utf8").matchAll(/\]\((\.[^)]+\.md)\)/g)]
    .map(([, path]) => realpathSync(resolve(dirname(file), path)))
  const panel = resolve("plugin/skills/interview/SKILL.md")
  for (const name of skills) {
    assert.ok(links(join("skills", name, "SKILL.md")).includes(panel))
  }
  const dir = resolve("plugin/dist/mattpocock")
  const grilling = join(dir, "grilling.md"), docs = join(dir, "domain-modeling.md")
  const product = resolve("plugin/skills/interview/product.md")
  assert.deepEqual(links(panel).sort(), [docs, grilling, product])
  assert.deepEqual(links(product), [join(dir,"GLOSSARY-FORMAT.md")])
  for (const name of skills) assert.ok(links(join("skills",name,"SKILL.md")).includes(product))
  assert.deepEqual(links(docs).sort(), [join(dir,"ADR-FORMAT.md"), join(dir,"GLOSSARY-FORMAT.md")])
  assert.deepEqual(readFileSync("plugin/assets/Matt-Pocock-skills-LICENSE.txt"), readFileSync("node_modules/mattpocock-skills/LICENSE"))
})

test("Codex and Claude point all public skills at the same BBQ server", () => {
  const json = file => JSON.parse(readFileSync(file, "utf8"))
  const marketplace = json(".agents/plugins/marketplace.json")
  const plugin = json("plugin/plugin.json")
  assert.equal(plugin.name, "bbq")
  assert.equal(marketplace.plugins[0].name, plugin.name)
  assertSkillLinks(".claude")
  assert.equal(realpathSync(".claude/plugin"), resolve("plugin"))
  for (const [file, base] of [["plugin/mcp.json", "${PLUGIN_ROOT}"], [".mcp.json", "${CLAUDE_PROJECT_DIR:-.}/plugin"]]) {
    const { mcpServers } = json(file)
    assert.deepEqual(Object.keys(mcpServers), ["bbq"])
    assert.deepEqual(mcpServers.bbq.args, [base + "/dist/bbq.cjs"])
  }
  const icon = realpathSync(join("plugin", plugin.extensions["com.openai"].interface.logo))
  for (const skill of skills) {
    const body = readFileSync(join("skills", skill, "SKILL.md"), "utf8")
    assert.match(body, /^allowed-tools: mcp__bbq__\*$/m)
    assert.match(body, new RegExp("^name: " + skill + "$", "m"))
    assert.match(readFileSync(join("skills", skill, "agents/openai.yaml"), "utf8"), /display_name: "BBQ/)
    assert.equal(realpathSync(join("skills", skill, "assets/bbq.svg")), icon)
  }
})

test("Codex setup registers the BBQ plugin from this checkout", t => {
  const home = temporaryHome(t)
  const log = join(home,"commands")
  writeFileSync(join(home,"codex"), `#!${process.execPath}
require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n")
`, {mode:0o755})
  const result = spawnSync(process.execPath, ["setup.mjs"], {
    env:{HOME:home, CODEX_HOME:home, PATH:home}, encoding:"utf8"
  })
  assert.equal(result.status,0,result.stderr)
  assertSkillLinks(home)
  assert.deepEqual(readFileSync(log,"utf8").trim().split("\n").map(line=>JSON.parse(line)),[
    ["plugin","marketplace","add",resolve(".")],
    ["plugin","add","bbq@bbq-skill"]
  ])
})

test("setup leaves a conflicting skill untouched and avoids a partial installation", t => {
  const home = temporaryHome(t)
  for (const name of skills) {
    const profile = join(home, name)
    const dir = join(profile, "skills", name)
    const existing = join(dir, "SKILL.md")
    mkdirSync(dir, {recursive:true})
    writeFileSync(existing, "My own skill")
    const result = spawnSync(process.execPath, ["setup.mjs"], {
      env:{HOME:home, CODEX_HOME:profile, PATH:""}, encoding:"utf8"
    })
    assert.equal(result.status,1)
    assert.ok(result.stderr.includes(dir))
    assert.equal(readFileSync(existing,"utf8"),"My own skill")
    for (const other of skills.filter(skill => skill !== name)) assert.equal(existsSync(join(profile,"skills",other)),false)
  }
})

test("Claude setup uses the user profile, registers once and rejects lookalike servers", t => {
  const home = temporaryHome(t)
  // A stand-in for the claude CLI that remembers the registered command.
  const bin = join(home,"bin"), config = join(bin,"config")
  const saved = join(config,"server"), adds = join(home,"adds")
  mkdirSync(bin)
  mkdirSync(config)
  writeFileSync(join(bin,"claude"), `#!${process.execPath}
const fs = require("fs"), args = process.argv.slice(2)
const saved = require("node:path").join(process.env.CLAUDE_CONFIG_DIR,"server")
if (args.includes("get")) {
  if (process.env.LOOKUP_ERROR) { console.error("Configuration error"); process.exit(1) }
  if (args.join(" ") !== "--setting-sources user mcp get bbq") {
    console.log("  Scope: Project config\\n  Args: ./plugin/dist/bbq.cjs")
  } else if (fs.existsSync(saved)) console.log(fs.readFileSync(saved,"utf8"))
  else { console.error('No MCP server named "bbq".'); process.exit(1) }
} else if (args[1] === "add") {
  fs.writeFileSync(saved,"  Scope: User config\\n  Command: " + args.at(-2) + "\\n  Args: " + args.at(-1))
  fs.appendFileSync(${JSON.stringify(adds)},JSON.stringify(args))
}
`, {mode:0o755})
  const run = (extra = {}) => spawnSync(process.execPath, [resolve("setup.mjs"),"claude"], {
    cwd:bin, env:{HOME:home, CLAUDE_CONFIG_DIR:"config", PATH:bin, ...extra}, encoding:"utf8"
  })
  assert.equal(run({LOOKUP_ERROR:"1"}).status,1)
  assert.equal(existsSync(adds),false)
  assert.equal(existsSync(join(config,"skills")),false)
  for (let i = 0; i < 2; i++) assert.equal(run().status,0)
  const server = resolve("plugin/dist/bbq.cjs")
  const expected = ["mcp","add","--scope","user","bbq","--","node",server]
  assert.deepEqual(JSON.parse(readFileSync(adds,"utf8")),expected)
  assertSkillLinks(config)
  rmSync(join(config,"skills"),{recursive:true})
  for (const [command, path] of [["node","/somewhere/else.cjs"],["node",server + ".bak"],["other",server]]) {
    const existing = "  Scope: User config\n  Command: " + command + "\n  Args: " + path
    writeFileSync(saved,existing)
    assert.equal(run().status,1)
    assert.equal(readFileSync(saved,"utf8"),existing)
    assert.equal(existsSync(join(config,"skills")),false)
  }
})
