import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { openStore, review, start } from "../src/interview.js"
import { changedLines, changedWords } from "../src/plan-diff.js"

const cli = join(import.meta.dirname, "../plugin/dist/bbq.cjs")
const path = "plans/staff checkout.md"
const original = [
  "\uFEFF# Staff checkout", "", "## Decisions", "",
  "- Keep **existing** orders on the original gateway.  ",
  "- Escalate after 30 minutes.",
  "- Never switch providers after a timeout.", "", "## Checks", "",
  "Use a fake clock for 30 minutes.", "Do not switch providers."
].join("\r\n")
const options = {
  skill: "bbq-a-plan-document", title: "Escalation deadline",
  questions: [{ question: "When should the pilot alert support?", recommendation: "After 15 minutes." }]
}
const topics = ["Repeated alerts", "Support handoff", "Escalation during a restart"]
const changes = n => [
  { before: "- Escalate after 30 minutes.", after: "- Escalate after " + n + " minutes." },
  { before: "a fake clock for 30 minutes.", after: "a fake clock for " + n + " minutes." }
]

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "bbq-plans-"))
  const cwd = join(dir, "shop")
  mkdirSync(join(cwd, "plans"), { recursive: true })
  const file = join(cwd, path)
  writeFileSync(file, original, { mode: 0o640 })
  const store = openStore(dir)
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  const env = { BBQ_DATA: dir, BBQ_NO_UPDATE_CHECK: "1" }
  function run(args, input, root = cwd) {
    return execFileSync(process.execPath, [cli, ...args], { cwd: root, env, stdio: "pipe", encoding: "utf8", input: JSON.stringify(input) })
  }
  const begin = () => JSON.parse(run(["start_interview", "--plan", path], options))
  return { cwd, env, file, store, run, begin }
}

test("the diff separates edits around unchanged decisions and counts only changed lines", () => {
  const before = "- Unchanged\r\n- Web only\r\n- Keep this decision\r\n- Wait"
  const after = "- Unchanged\r\n- Web and mobile\r\n- Keep this decision\r\n- Send now\r\n- Check again"
  assert.deepEqual(changedLines({before,after}),[
    {removed:["- Web only"],added:["- Web and mobile"]},
    {removed:["- Wait"],added:["- Send now","- Check again"]}
  ])
  assert.deepEqual(changedLines({before:"- Wait\r\n",after:""}),[{removed:["- Wait"],added:[]}])
  assert.deepEqual(changedLines({before,after:before + "\r\n"}),[{removed:[],added:[""]}])
})

test("word highlights preserve exact text and keep adjacent replacements together", () => {
  assert.deepEqual(changedWords("- Keep the first gateway.", "- Keep our current gateway."),[
    "- Keep ", {removed:"the first",added:"our current"}, " gateway."
  ])
  assert.equal(changedWords("- Send now.", "- Skip alerts."),undefined)
  const pair = {removed:"\tSend  👩‍💻  €30 to A.\t",added:"\tSend 👩‍🚀 €15 to B.  "}
  const parts = changedWords(pair.removed,pair.added)
  for (const kind of ["removed","added"]) {
    assert.equal(parts.map(part => typeof part === "string" ? part : part[kind]).join(""),pair[kind])
  }
})

test("edits use the original file across feedback and resume, preserving unrelated decision bytes and permissions", t => {
  const { store, run, begin, file, cwd } = setup(t)
  const { session, current, existingPlan } = begin()
  assert.equal(existingPlan.markdown, original)
  const save = () => run(["save-plan", session])
  const answered = store.interact(session, {kind:"yes", id:current.id})
  assert.equal(answered.existingPlan, undefined)
  const draft = { session, revision:answered.revision, planPath:path, planEdits:changes(15).reverse(), topics }
  const first = JSON.parse(run(["review_interview"], draft))
  assert.deepEqual(first.existingPlan, { path })
  assert.equal(store.interact(session, {kind:"read"}).planEdits, undefined)
  const preview = store.interact(session, {kind:"wrap_up", id:first.current.id})
  assert.deepEqual(preview.planEdits, changes(15))
  assert.equal(preview.summary, original.replaceAll("30", "15"))
  assert.throws(save, /Confirm the plan/)
  const feedback = store.interact(session, {kind:"feedback",revision:preview.revision,text:"Use 12 minutes."})
  assert.equal(feedback.planEdits, undefined)
  const stopped = store.interact(session, {kind:"stop"})
  assert.throws(save, /Confirm the plan/)
  const resumed = JSON.parse(run(["resume_interview"], { session, revision:stopped.revision, skill:options.skill }))
  assert.deepEqual(resumed.existingPlan, existingPlan)
  assert.deepEqual(resumed.planDraft.planEdits, changes(15))
  const final = JSON.parse(run(["review_interview"], {...draft,revision:resumed.revision,planEdits:changes(12)}))
  assert.equal(final.summary, original.replaceAll("30", "12"))
  assert.deepEqual(final.planEdits, changes(12))
  assert.ok(store.interact(session, {kind:"confirm",revision:preview.revision}).conflict)
  assert.ok(store.interact(session, {kind:"confirm",revision:final.revision}).done)
  assert.equal(readFileSync(file,"utf8"), original)
  const mode = statSync(file).mode
  assert.equal(save().trim(), path)
  assert.deepEqual(readFileSync(file), Buffer.from(final.summary))
  assert.equal(statSync(file).mode, mode)
  assert.deepEqual(readdirSync(join(cwd, "plans")), ["staff checkout.md"])
  assert.throws(save, /plan changed/)
})

test("a confirmed update cannot overwrite a concurrent edit, a missing file, a link or a different workspace", t => {
  const { store, run, begin, file, cwd } = setup(t)
  const { session, current } = begin()
  const { revision } = store.interact(session, {kind:"yes",id:current.id})
  const closing = store.publish({session,revision,planPath:path,planEdits:changes(15),topics})
  const preview = store.interact(session,{kind:"wrap_up",id:closing.current.id})
  store.interact(session,{kind:"confirm",revision:preview.revision})
  const save = root => run(["save-plan", session], undefined, root)
  const other = join(cwd, "other")
  mkdirSync(join(other, "plans"), {recursive:true})
  const copy = join(other, path)
  writeFileSync(copy, original)
  assert.throws(() => save(other), /original working directory/)
  writeFileSync(file, original + "\nEdited elsewhere")
  assert.throws(() => save(), /plan changed/)
  assert.equal(readFileSync(file, "utf8"), original + "\nEdited elsewhere")
  rmSync(file)
  assert.throws(() => save(), /regular Markdown file/)
  symlinkSync(copy, file)
  assert.throws(begin, /regular Markdown file/)
  assert.throws(() => save(), /regular Markdown file/)
  rmSync(file)
  rmSync(join(cwd,"plans"),{recursive:true})
  symlinkSync(join(other,"plans"),join(cwd,"plans"),"dir")
  assert.throws(begin, /Expected a directory/)
  assert.throws(() => save(), /Expected a directory/)
  assert.equal(readFileSync(copy, "utf8"), original)
})

test("plan updates reject ambiguous, overlapping, stale or wholesale edits before changing the review state", t => {
  const { store, begin } = setup(t)
  const { session, current } = begin()
  const { revision } = store.interact(session, {kind:"yes",id:current.id})
  const send = input => store.publish(review.parse({session,revision,planPath:path,topics,...input}))
  const [change] = changes(15)
  assert.throws(() => send({planEdits:[change],planPath:"other.md"}), /original plan path/)
  assert.throws(() => send({summary:original}), /planEdits/)
  assert.throws(() => send({summary:original,planEdits:[change]}))
  assert.throws(() => send({planEdits:[]}))
  assert.throws(() => send({planEdits:[{before:original,after:"new plan"}]}), /focused edits/)
  assert.throws(() => send({planEdits:[{before:"30 minutes",after:"15 minutes"}]}), /match once/)
  assert.throws(() => send({planEdits:[change,{before:change.after,after:"changed again"}]}), /match once/)
  assert.throws(() => send({planEdits:[change,{before:"Escalate after 30",after:"Escalate after 20"}]}), /overlap/)
  assert.throws(() => send({planEdits:[{before:change.before,after:change.before}]}), /unchanged/)
  assert.throws(() => send({planEdits:[{before:"## Decisions",after:"## Notes"}]}), /## Decisions/)
  assert.equal(store.read(session).revision, revision)
  const added = change.after + "\n- Keep the original deadline on worker restart."
  const closing = send({planEdits:[{before:change.before,after:added}]})
  const opened = store.interact(session, {kind:"wrap_up",id:closing.current.id})
  assert.equal(opened.summary,original.replace(change.before,added.replace("\n","\r\n")))
  const edited = store.interact(session,{kind:"skip",id:opened.answers[0].id})
  assert.equal(edited.summary,null)
  assert.equal(edited.planEdits,undefined)
  assert.deepEqual(store.read(session).existingPlan.markdown, original)
})

test("only plan interviews with a named original can update an existing plan", t => {
  const { store } = setup(t)
  const existingPlan = {path,markdown:original}
  for (const skill of ["bbq", "bbq-with-docs"]) {
    assert.throws(() => store.create({...options,skill,existingPlan}), /only for bbq-a-plan-document/)
  }
  for (const path of ["../out.md", "/tmp/file.md", "payment.js", ".cursor/rules/test.mdc"]) {
    assert.throws(() => start.parse({...options,existingPlan:{path,markdown:original}}))
  }
  const { session, current } = store.create(options)
  const { revision } = store.interact(session,{kind:"yes",id:current.id})
  assert.throws(() => store.publish({session,revision,planPath:path,planEdits:changes(15),topics}),/only for an interview/)
})

test("MCP can revise a legacy plan without reformatting the existing decisions or touching the project", async t => {
  const { cwd, env, file, run } = setup(t)
  const markdown = "# Pilot\n\n## Decisions\n\nKeep this wording,  spacing & punctuation.\n\n## Timeline\n\nLaunch Tuesday.\n"
  writeFileSync(file, markdown)
  const client = new Client({name:"test-agent",version:"1"})
  await client.connect(new StdioClientTransport({command:process.execPath,args:[cli],cwd,env}))
  t.after(() => client.close())
  async function call(name, args) {
    const reply = await client.callTool({name, arguments:args})
    assert.ok(!reply.isError,JSON.stringify(reply.content))
    return reply.structuredContent
  }
  const { session,current } = await call("start_interview", {...options,existingPlan:{path,markdown}})
  const act = action => call("interview_panel",{session,action})
  const { revision } = await act({kind:"other",id:current.id,text:"Delay launch to Friday."})
  const planEdits = [{before:"Launch Tuesday.",after:"Launch Friday."}]
  const closing = await call("review_interview",{session,revision,planPath:path,planEdits,topics})
  const preview = await act({kind:"wrap_up",id:closing.current.id})
  assert.deepEqual(preview.planEdits,planEdits)
  const final = await act({kind:"confirm",revision:preview.revision})
  assert.equal(final.summary, markdown.replace("Tuesday","Friday"))
  assert.equal(readFileSync(file,"utf8"), markdown)
  run(["save-plan",session])
  assert.equal(readFileSync(file,"utf8"),final.summary)
})
