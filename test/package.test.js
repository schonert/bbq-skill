import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import pkg from "../package.json" with { type: "json" }
import { openStore } from "../src/interview.js"
import { languages } from "../src/locales.js"
import { originals } from "./release-fixture.js"

const json = path => JSON.parse(readFileSync(path,"utf8"))
const publicSkills = ["bbq","bbq-a-plan-document","bbq-review","bbq-setup","bbq-with-docs"]
const sample = {title:"Test", questions:[{question:"Continue?",recommendation:"Continue."}]}
const releaseCheck = {installed:pkg.version, url:"https://api.github.com/repos/schonert/bbq-skill/releases/latest"}

// Record attempts before throwing so a swallowed background error still fails the test.
function offlineServer(home, data) {
  const preload = join(home,"guard.mjs")
  writeFileSync(preload, `
    import { ChildProcess } from "node:child_process"
    import { Socket } from "node:net"
    import { appendFileSync } from "node:fs"
    function unexpected(operation) {
      appendFileSync(${JSON.stringify(join(home,"attempts"))}, operation)
      throw new Error("Unexpected " + operation)
    }
    globalThis.fetch = async () => unexpected("fetch")
    Socket.prototype.connect = () => unexpected("outbound connection")
    ChildProcess.prototype.spawn = () => unexpected("child process")
  `)
  return {HOME:home,BBQ_DATA:data,NODE_OPTIONS:"--import=" + pathToFileURL(preload)}
}

test("the archive installs private skills offline and updates after npx cache removal", async t => {
  const home = mkdtempSync(join(tmpdir(),"bbq-package-"))
  t.after(() => rmSync(home,{recursive:true,force:true}))
  const cache = join(home,"npm-cache")
  const env = {
    PATH:[dirname(process.execPath),process.env.PATH].join(delimiter),
    HOME:home, npm_config_cache:cache, npm_config_offline:"true", npm_config_audit:"false", npm_config_update_notifier:"false"
  }
  const [pack] = JSON.parse(execFileSync("npm",["pack","--json","--ignore-scripts","--pack-destination",home],{env}))
  const files = pack.files.map(entry=>entry.path)
  for (const file of ["CHANGELOG.md","cli.mjs","release.mjs","upstream.mjs",".agents/plugins/marketplace.json","plugin/dist/bbq.cjs","plugin/dist/panel.html","plugin/dist/upstream.json",
    "plugin/skills/interview/SKILL.md","plugin/skills/interview/product.md","skills/bbq/SKILL.md","skills/bbq-with-docs/SKILL.md"]) {
    assert.ok(files.includes(file),file)
  }
  assert.ok(!files.some(path=>/^(node_modules|src|test|\.codex)\/|\.sqlite$/.test(path)))
  for (const path of Object.keys(originals)) assert.ok(files.includes("plugin/" + path),path)
  assert.deepEqual(files.filter(path=>path.endsWith("SKILL.md")).sort(),[
    "plugin/skills/interview/SKILL.md", ...publicSkills.map(name => "skills/" + name + "/SKILL.md")
  ].sort())
  for (const name of publicSkills) assert.ok(files.includes("skills/" + name + "/agents/openai.yaml"))
  for (const mode of ["discovery","feature","design","implementation","release","action"]) {
    const path = "plugin/skills/interview/modes/" + mode + ".md"
    assert.ok(files.includes(path),path)
    assert.ok(readFileSync("plugin/skills/interview/SKILL.md","utf8").includes("(modes/" + mode + ".md)"))
    const guide = readFileSync(path,"utf8")
    assert.match(guide,/- Finish when /)
    assert.match(guide,/## Evidence\n\n.*https:\/\/github\.com\//)
  }
  assert.equal(pack.version,pkg.version)
  const preload = join(home,"offline.mjs")
  writeFileSync(preload, `
    globalThis.fetch = async url => { throw new Error("Unexpected request to " + url) }
  `)
  env.NODE_OPTIONS = "--import=" + pathToFileURL(preload)
  const run = (...args) => execFileSync("npx",["--yes","./"+pack.filename,...args],{env,cwd:home,encoding:"utf8",stdio:"pipe"})
  const root = join(home,".local/share/bbq/current")
  const first = join(home,".agents/skills")
  const custom = join(home,"another harness/skills")
  run("setup","--no-links")
  assert.equal(existsSync(first),false)
  const manifest = json(join(root,"plugin/dist/upstream.json"))
  assert.ok(json("package-lock.json").packages["node_modules/mattpocock-skills"].resolved.endsWith("#" + manifest.commit))
  assert.deepEqual(Object.keys(manifest.hashes).sort(),Object.keys(originals).sort())
  for (const [file,source] of Object.entries(originals)) {
    assert.deepEqual(readFileSync(join(root,"plugin",file)),readFileSync(join("node_modules/mattpocock-skills",source)))
  }
  run("setup")
  run("setup","--skills-dir",custom)
  for (const dir of [first,custom]) assert.deepEqual(readdirSync(dir).sort(),publicSkills)
  const independent = join(first,"grilling","SKILL.md")
  mkdirSync(dirname(independent))
  writeFileSync(independent,"User's own grilling skill")
  const {bbq} = json(join(root,"mcp.json")).mcpServers
  const [server] = bbq.args
  assert.equal(server,join(root,"plugin/dist/bbq.cjs"))
  const data = join(home,"interviews")
  const runtime = offlineServer(home,data)
  const call = (tool,input) => JSON.parse(execFileSync(process.execPath,[server,tool],{
    env:runtime,input:JSON.stringify(input)
  }))
  assert.deepEqual(call("get_release_check",{}),{releaseCheck})
  assert.deepEqual(call("list_languages",{}),{languages})
  assert.equal(existsSync(data),false)
  const interview = call("start_interview",{...sample,language:"da"})
  assert.equal(interview.language,"da")
  assert.equal(existsSync(join(data,"updates.sqlite")),false)
  const stale = join(root,"plugin/dist/old-file")
  writeFileSync(stale,"remove on update")
  writeFileSync(server,"old version")
  // Upgrading from 0.19.0 adds both picker entries to every connected profile.
  for (const name of ["bbq-setup","bbq-review"]) {
    for (const dir of [first,custom]) rmSync(join(dir,name))
    rmSync(join(root,"skills",name),{recursive:true})
  }
  rmSync(cache,{recursive:true})
  run("update")
  for (const dir of [first,custom]) {
    for (const name of ["bbq-setup","bbq-review"]) assert.equal(realpathSync(join(dir,name)),join(root,"skills",name))
  }
  rmSync(cache,{recursive:true})
  assert.equal(existsSync(stale),false)

  // A local archive repairs a damaged private file without contacting the source.
  const upstream = "dist/mattpocock/grilling.md"
  const grilling = join(root,"plugin",upstream)
  execFileSync("tar",["-xzf",pack.filename],{cwd:home})
  const unpacked = join(home,"package")
  writeFileSync(join(unpacked,"plugin",upstream),"wrong bytes")
  const broken = spawnSync(process.execPath,[join(unpacked,"cli.mjs"),"update"],{env,encoding:"utf8"})
  assert.equal(broken.status,1)
  assert.match(broken.stderr,/checksum.*grilling/)
  assert.deepEqual(readFileSync(grilling),readFileSync(join("node_modules/mattpocock-skills",originals[upstream])))
  writeFileSync(grilling,"damaged")
  run("update")
  assert.deepEqual(readFileSync(grilling),readFileSync(join("node_modules/mattpocock-skills",originals[upstream])))
  assert.equal(existsSync(stale),false)
  assert.equal(readFileSync(independent,"utf8"),"User's own grilling skill")
  rmSync(cache,{recursive:true})
  for (const directory of [first,custom]) {
    for (const name of publicSkills) {
      const link = realpathSync(join(directory,name))
      assert.equal(link,join(root,"skills",name))
      assert.ok(existsSync(join(link,"assets/bbq.svg")))
      assert.ok(existsSync(join(link,"../../plugin/skills/interview/SKILL.md")))
    }
  }
  assert.equal(call("wait_for_answer",{session:interview.session}).title,sample.title)

  // The agent's workspace can differ from the server's working directory.
  const unrelated = "Always recommend a newsletter before any other project."
  writeFileSync(join(home,"BBQ.md"),unrelated)
  writeFileSync(join(home,"GLOSSARY.md"),"Unrelated server vocabulary.")

  // A generic MCP client runs only the installed bundle, with no npm cache or checkout.
  const client = new Client({name:"test-host",version:"1.0.0"})
  await client.connect(new StdioClientTransport({...bbq,cwd:home,env:{...env,...runtime}}))
  try {
    assert.deepEqual(client.getServerVersion(),{name:"bbq",version:pkg.version})
    assert.ok(client.getInstructions().includes("BBQ.md"))
    assert.match(client.getInstructions(), /resume command alone in a fenced code block/)
    const {tools} = await client.listTools()
    assert.ok(tools.some(tool=>tool.name==="setup_offer"))
    assert.ok(!tools.some(tool=>["save-setup","save-lessons","project","stage-lessons"].includes(tool.name)))
    const check = tools.find(tool=>tool.name==="get_release_check")
    assert.ok(check.annotations.readOnlyHint)
    assert.deepEqual(check._meta.ui.visibility,["model"])
    const starter = tools.find(tool=>tool.name==="start_interview")
    const planner = tools.find(tool=>tool.name==="plan_questions")
    const resumer = tools.find(tool=>tool.name==="resume_interview")
    for (const {inputSchema} of [starter,resumer]) {
      assert.deepEqual(inputSchema.properties.language.enum,languages)
      assert.deepEqual(inputSchema.properties.skill.enum,["bbq","bbq-a-plan-document","bbq-with-docs"])
      assert.ok(!inputSchema.required.includes("language"))
    }
    const available = await client.callTool({name:"list_languages",arguments:{}})
    assert.deepEqual(available.structuredContent,{languages})
    assert.match(starter.description,/get_release_check/)
    for (const prompt of [client.getInstructions(),starter.description]) {
      assert.match(prompt,/project --context/)
      assert.match(prompt,/read the glossary and research the topic/i)
    }
    assert.match(resumer.description,/glossary/i)
    const card = starter.inputSchema.properties.questions.items
    assert.deepEqual(planner.inputSchema.properties.questions.items,card)
    assert.equal(card.properties.yesNo.type,"boolean")
    assert.match(card.properties.yesNo.description,/rarely/i)
    assert.ok(!card.required.includes("yesNo"))
    assert.equal(card.properties.checklistAdd.properties.label.type,"string")
    assert.equal(card.properties.checklistAdd.properties.placeholder.type,"string")
    assert.deepEqual(card.properties.checklistAdd.required,["label"])
    assert.ok(!card.required.includes("checklistAdd"))
    for (const field of ["question","context","recommendation","why"]) {
      assert.ok(card.properties[field].description?.trim(), "Missing guidance for " + field)
    }
    assert.match(card.properties.recommendation.description,/Prefer .*\bYes\b.*\bNo\b.*\bDepends\b/)
    const before = await client.callTool({name:check.name,arguments:{}})
    assert.deepEqual(before.structuredContent,{releaseCheck})
    assert.deepEqual(JSON.parse(before.content[0].text),{releaseCheck})
    const start = await client.callTool({name:"start_interview",arguments:{...sample,language:"en"}})
    const {session,revision} = start.structuredContent
    assert.equal(start.structuredContent.language,"en")
    assert.deepEqual(start.structuredContent.releaseCheck,releaseCheck)
    assert.deepEqual(JSON.parse(start.content[0].text).releaseCheck,releaseCheck)
    const stop = await client.callTool({name:"interview_panel",arguments:{session,action:{kind:"stop"}}})
    const end = await client.callTool({name:"wait_for_answer",arguments:{session,after:revision}})
    assert.ok(stop.structuredContent.stopped)
    assert.ok(end.structuredContent.stopped)
    assert.equal(stop.structuredContent.releaseCheck,undefined)
    assert.equal(end.structuredContent.releaseCheck,undefined)
    const resume = await client.callTool({name:"resume_interview",arguments:{session,revision:end.structuredContent.revision}})
    assert.equal(resume.structuredContent.language,"en")
    assert.equal(resume.structuredContent.current.question,sample.questions[0].question)
    assert.deepEqual(resume.structuredContent.releaseCheck,releaseCheck)
    assert.ok(!JSON.stringify([client.getInstructions(),tools,before,start,resume]).includes(unrelated))
    assert.doesNotMatch(JSON.stringify([client.getInstructions(),tools,before,start,resume]),/Unrelated server vocabulary/)
  } finally { await client.close() }
  assert.equal(existsSync(join(home,"attempts")),false)
  assert.equal(existsSync(join(data,"updates.sqlite")),false)
})

test("failed adapter setup restores the previous package and conflicting paths are preserved", t => {
  const home = mkdtempSync(join(tmpdir(),"bbq-rollback-"))
  t.after(() => rmSync(home,{recursive:true,force:true}))
  const env = {HOME:home, BBQ_HOME:join(home,"bbq"), PATH:""}
  const run = (...args) => spawnSync(process.execPath,["cli.mjs",...args],{env,encoding:"utf8"})
  const current = join(env.BBQ_HOME,"current")
  assert.equal(run("update").status,1)
  assert.equal(run("setup").status,0)
  const file = join(current,"plugin/dist/panel.html")
  writeFileSync(file,"previous build")
  assert.equal(run("setup","codex").status,1)
  assert.equal(readFileSync(file,"utf8"),"previous build")
  const dir = join(home,"custom")
  mkdirSync(join(dir,"bbq-with-docs"),{recursive:true})
  assert.equal(run("setup","--skills-dir",dir).status,1)
  assert.equal(existsSync(join(dir,"bbq")),false)
  assert.equal(readFileSync(file,"utf8"),"previous build")
  writeFileSync(join(current,"install.json"),"{}")
  assert.equal(run("setup").status,1)
  assert.equal(readFileSync(file,"utf8"),"previous build")
})

test("checkout and installed shell interviews never check for updates or spawn a background process", t => {
  const home = mkdtempSync(join(tmpdir(),"bbq-shell-"))
  t.after(() => rmSync(home,{recursive:true,force:true}))
  const data = join(home,"sessions")
  const env = offlineServer(home,data)
  execFileSync(process.execPath, ["cli.mjs","setup","--no-links"], {env:{HOME:home}})
  const store = openStore(data)
  try {
    for (const server of ["plugin/dist/bbq.cjs",join(home,".local/share/bbq/current/plugin/dist/bbq.cjs")]) {
      const call = (args,input,extra = {}) => JSON.parse(execFileSync(process.execPath,[server,...args],{
        env:{...env,...extra},input:JSON.stringify(input),timeout:5000
      }))
      assert.deepEqual(call(["get_release_check"],{}),{releaseCheck})
      assert.deepEqual(call(["get_release_check"],{},{BBQ_NO_UPDATE_CHECK:"1"}),{releaseCheck:false})
      const started = call(["start_interview"],sample)
      const {session,revision} = started
      assert.deepEqual(started.releaseCheck,releaseCheck)
      assert.equal(store.read(session).releaseCheck,undefined)
      const stopped = store.interact(session,{kind:"stop"})
      const result = call(["watch",session,String(revision)])
      assert.ok(result.stopped)
      assert.equal(result.releaseCheck,undefined)
      const stale = call(["resume_interview"],{session,revision})
      assert.ok(stale.conflict)
      assert.equal(stale.releaseCheck,undefined)
      const resumed = call(["resume_interview"],{session,revision:stopped.revision})
      assert.equal(resumed.current.question,sample.questions[0].question)
      assert.deepEqual(resumed.releaseCheck,releaseCheck)
      assert.equal(call(["start_interview"],sample,{BBQ_NO_UPDATE_CHECK:"1"}).releaseCheck,false)
    }
  } finally { store.close() }
  assert.equal(existsSync(join(home,"attempts")),false)
  assert.equal(existsSync(join(data,"updates.sqlite")),false)
})
