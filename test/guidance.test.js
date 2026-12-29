import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openStore } from "../src/interview.js"
import { agentLinks, instruction, instructionToAdd, readMap, writeMap, writeLessons } from "../src/guidance.js"

const cli = join(import.meta.dirname, "../plugin/dist/bbq.cjs")
const principles = { role:"principles", path:"PRINCIPLES.md", audience:"all", access:"managed" }
const goals = { role:"goals", path:"GOALS.md", audience:"all", access:"managed" }
const glossary = { role:"glossary", path:"GLOSSARY.md", audience:"all", access:"managed" }
const glossaryHeader = "# Glossary\n\n## Language\n"
const term = { role:"glossary", after:"**Guest**:\nA shopper without an account." }
const privateGoals = { ...goals, path:".bbq/docs/GOALS.md", audience:"bbq" }
const rule = { role:"principles", after:"## Guest checkout\n\nOffer guest checkout to shorten payment. Verified buyers need an account.\n\n[The pilot](docs/pilot.md) found that participants skipped registration." }
const goal = { role:"goals", after:"Complete more orders. Count paid orders per visitor. Keep refunds steady." }
const ruleFile = "# Principles\n\n" + rule.after + "\n"
const correction = { role:"principles", before:"Verified buyers need an account.", after:"Wholesale orders require an account." }
const question = { question:"Should we support guests?", recommendation:"Yes. Offer guest checkout." }
const summary = "# Plan\n\n## Decisions\n\n- Offer guest checkout."
const topics = ["Receipts", "Refunds", "Second purchase"]

function setup(t) {
  const temp = mkdtempSync(join(tmpdir(), "bbq-guidance-"))
  const cwd = join(temp, "project")
  mkdirSync(join(cwd, ".git"), { recursive:true })
  writeFileSync(join(cwd,".git/HEAD"),"ref: refs/heads/main\n")
  const data = join(temp,"data")
  const store = openStore(data)
  t.after(() => { store.close(); rmSync(temp, {recursive:true,force:true}) })
  const file = path => join(cwd, path)
  const read = path => readFileSync(file(path),"utf8")
  const write = (path, text) => writeFileSync(file(path),text,{mode:0o640})
  const run = (command, input, dir=cwd) => {
    const output = execFileSync(process.execPath,[cli,...command.split(" ")], {
      cwd:dir, input:JSON.stringify(input), env:{HOME:temp,BBQ_DATA:data}, stdio:"pipe", encoding:"utf8"
    })
    return command.startsWith("save-plan ") ? output.trim() : JSON.parse(output)
  }
  const begin = (options = {}) => run("start_interview", {
    skill:"bbq", title:"Checkout", questions:[], setup:{}, project:run("project").project, ...options
  })
  const act = (state, kind, extra) => store.interact(state.session, {kind, id:state.current?.id, revision:state.revision, ...extra})
  const review = ({session,revision}, options) => run("review-setup", {
    session, revision, findings:["Keep guest checkout visible."], sources:[principles,goals], ...options
  })
  const stage = ({session,revision,answers}, entry=rule) => run("stage-lessons", {session,revision,lessons:[{answerIds:[answers[0].id],entry}]})
  return {store,file,read,write,run,begin,act,review,stage}
}

test("setup keeps source bodies and the pending task out of the panel, and delivers only the corrected proposal once", t => {
  const {store,file,write,read,run,begin,act,review} = setup(t)
  const pending = { skill:"bbq-a-plan-document", request:"Review our next rollout",planPath:"orders.md" }
  write("BBQ.md","Prefer small releases.\r\n")
  write("AGENTS.md","Keep this line.\n")
  write("GOALS.md","Team reference.\n")
  const start = begin({setup:{pending},questions:[{...question,agentFile:"AGENTS.md"}]})
  store.panel("checkout",start.session)
  assert.ok(start.current.recommendation.includes(instruction))
  const answered = act(start,"yes")
  const data = {sources:[principles,{...goals,access:"reference"},privateGoals],linkAnswer:answered.answers[0].id,lessons:[rule]}
  const first = review(answered, data)
  const save = () => run("save-setup " + start.session)
  assert.throws(save,/not been approved/)
  assert.equal(first.setupBatch,undefined)
  const panel = act(first,"read")
  assert.equal(panel.setup,true)
  assert.deepEqual(panel.guidanceChanges,[rule])
  assert.deepEqual(panel.setupReview.managed.map(item=>item.path),["PRINCIPLES.md",".bbq/docs/GOALS.md","GLOSSARY.md"])
  assert.equal(panel.setupReview.instruction.sentence,instruction)
  assert.equal(panel.setupReview.references[0].path,"GOALS.md")
  assert.doesNotMatch(JSON.stringify(panel),/Team reference|Keep this line|next rollout|bbq:sources/)
  const feedback = act(panel,"feedback",{text:"Leave our agent file alone."})
  assert.equal(feedback.setupReview,undefined)
  assert.equal(feedback.guidanceChanges,undefined)
  const final = review(feedback, {...data,linkAnswer:undefined})
  assert.ok(act(first,"confirm").conflict)
  const confirmed = act(final,"confirm")
  assert.ok(confirmed.done && confirmed.continueAfterSetup)
  assert.deepEqual(store.panel("checkout"),{empty:true})
  assert.equal(confirmed.setupReview,undefined)
  assert.equal(confirmed.guidanceChanges,undefined)
  assert.doesNotMatch(JSON.stringify(confirmed),/next rollout/)
  assert.ok(!existsSync(file("PRINCIPLES.md")))
  assert.deepEqual(save(),{ saved:["PRINCIPLES.md","GLOSSARY.md","BBQ.md"],pending })
  assert.equal(read("GLOSSARY.md"),glossaryHeader)
  assert.deepEqual(save(),{saved:[]})
  assert.equal(store.read(start.session).setup.pending,undefined)
  assert.match(read("BBQ.md"),/^Prefer small releases\.\r\n/)
  assert.equal(statSync(file("BBQ.md")).mode & 0o777,0o640)
  assert.equal(read("AGENTS.md"),"Keep this line.\n")
  assert.equal(read("GOALS.md"),"Team reference.\n")
  assert.equal(read("PRINCIPLES.md"),ruleFile)
  assert.equal(existsSync(file(".bbq")),false)
  const unchanged = review(begin({setup:{pending}}), {...data,linkAnswer:undefined})
  assert.ok(unchanged.unchangedSetup && unchanged.done)
  assert.deepEqual(run("save-setup "+unchanged.session),{saved:[],pending})
  assert.ok(act(unchanged,"read").continueAfterSetup)
  assert.deepEqual(run("save-setup "+unchanged.session),{saved:[]})
})

test("BBQ Review opens unchanged guidance without staging files and accepts a requested correction", t => {
  const {run,begin,act,review,read,write,file} = setup(t)
  const current = ({session,revision}, extra) => run("review-setup", {
    session, revision, current:true, findings:["Offer guest checkout."], ...extra
  })
  assert.throws(() => current(begin()), /No local BBQ.md/)
  assert.ok(!existsSync(file("BBQ.md")))
  const sources = [principles,{...goals,access:"reference"}]
  const map = writeMap("Manual instructions.\n",sources)
  const original = ruleFile
  write("BBQ.md",map)
  write("PRINCIPLES.md",original)
  write("GOALS.md","Private source text.\n")
  const start = begin()
  assert.throws(() => current(start, {lessons:[rule]}))
  const snapshot = current(start)
  const panel = act(snapshot,"read")
  assert.equal(panel.done,false)
  assert.equal(panel.guidanceChanges,undefined)
  assert.deepEqual(panel.setupReview.findings,["Offer guest checkout."])
  assert.deepEqual(panel.setupReview.managed.map(item => item.path),["PRINCIPLES.md"])
  assert.deepEqual(panel.setupReview.references.map(item => item.path),["GOALS.md"])
  assert.doesNotMatch(JSON.stringify(panel),/Private source text|Manual instructions/)
  assert.ok(act(panel,"confirm").done)
  assert.deepEqual(run("save-setup " + start.session),{saved:[]})
  assert.equal(read("BBQ.md"),map)
  assert.equal(read("PRINCIPLES.md"),original)

  const next = current(begin())
  const feedback = act(next,"feedback",{text:"Change the exception to wholesale orders."})
  const revised = review(feedback,{sources,lessons:[correction]})
  assert.equal(revised.done,false)
  assert.throws(() => run("save-setup " + next.session), /not been approved/)
  assert.equal(read("PRINCIPLES.md"),original)
  assert.ok(act(revised,"confirm").done)
  assert.deepEqual(run("save-setup " + next.session),{saved:["PRINCIPLES.md"]})
  assert.equal(read("PRINCIPLES.md"),original.replace(correction.before,correction.after))
  assert.equal(read("GOALS.md"),"Private source text.\n")
  assert.equal(read("BBQ.md"),map)
})

test("explicit instruction approval is separate, bound to the displayed filename and never duplicated", t => {
  const {run,begin,act,review,read,file} = setup(t)
  const ask = () => begin({questions:[{...question,agentFile:"CLAUDE.md"}]})
  assert.match(instruction,/All agents in BBQ\.md.*Use the terms from GLOSSARY\.md/)
  const rejected = act(ask(),"other",{text:"No"})
  assert.throws(()=>review(rejected,{linkAnswer:rejected.answers[0].id}),/separate agent instruction/)
  const initial = act(ask(),"yes")
  const id = initial.answers[0].id
  const declined = act(initial,"no",{id})
  assert.equal(declined.answers[0].kind,"no")
  for (const linkAnswer of [id,declined.answers[0].id]) {
    assert.throws(()=>review(declined,{linkAnswer}),/separate agent instruction/)
  }
  assert.ok(!existsSync(file("CLAUDE.md")))
  for (const repeat of [false,true]) {
    const yes = act(ask(),"yes")
    const proposal = review(yes,{linkAnswer:yes.answers[0].id})
    if (repeat) assert.ok(proposal.unchangedSetup)
    else {
      assert.deepEqual(proposal.setupReview.instruction,{path:"CLAUDE.md",sentence:instruction})
      assert.deepEqual(proposal.setupReview.managed.at(-1),{...glossary,creating:true})
      assert.equal(existsSync(file("GLOSSARY.md")),false)
      act(proposal,"confirm")
      run("save-setup " + yes.session)
    }
    assert.equal(read("CLAUDE.md"),instruction+"\n")
    assert.equal(existsSync(file("AGENTS.md")),false)
    assert.equal(read("GLOSSARY.md"),glossaryHeader)
    assert.deepEqual(readMap(read("BBQ.md")).at(-1),glossary)
    assert.equal(existsSync(file("GOALS.md")),false)
  }
})

test("setup can offer just the glossary reference while preserving the team's files", t => {
  const {run,begin,act,review,read,write} = setup(t)
  const original = "Keep this rule.\r\n\r\n" + agentLinks.product + "\r\n"
  write("AGENTS.md",original)
  write("CLAUDE.md","Follow AGENTS.md.\n")
  write("GLOSSARY.md","# Checkout\n")
  const card = {...question,agentFile:"AGENTS.md",agentLink:"glossary"}
  const start = begin({questions:[card]})
  assert.ok(start.current.recommendation.endsWith("\n\n"+agentLinks.glossary))
  assert.doesNotMatch(start.current.recommendation,/BBQ\.md/)
  const yes = act(start,"yes")
  const proposal = review(yes,{sources:[principles,goals,glossary],linkAnswer:yes.answers[0].id})
  assert.deepEqual(proposal.setupReview.instruction,{path:"AGENTS.md",sentence:agentLinks.glossary})
  assert.equal(read("AGENTS.md"),original)
  act(proposal,"confirm")
  run("save-setup "+yes.session)
  assert.equal(read("AGENTS.md"),original+"\r\n"+agentLinks.glossary+"\r\n")
  assert.equal(read("CLAUDE.md"),"Follow AGENTS.md.\n")
  assert.equal(read("GLOSSARY.md"),"# Checkout\n")
  assert.match(read("BBQ.md"),/\[Glossary\]\(GLOSSARY\.md\) \| All agents \| Edit/)
  const repeat = act(begin({questions:[{...question,agentFile:"AGENTS.md"}]}),"yes")
  assert.ok(review(repeat,{linkAnswer:repeat.answers[0].id}).unchangedSetup)
})

test("setup adds only missing references covered by the original approval", () => {
  const old = "For product decisions, use the sources under All agents in BBQ.md and explain which priority guides your choice."
  for (const product of [old,agentLinks.product]) {
    assert.equal(instructionToAdd("", "Add this sentence to AGENTS.md\n\n"+product),product)
    assert.equal(instructionToAdd(product,instruction),agentLinks.glossary)
  }
  assert.equal(instructionToAdd("See [our terms](GLOSSARY.md).",instruction),agentLinks.product)
  assert.equal(instructionToAdd("",agentLinks.glossary),agentLinks.glossary)
})

test("the glossary is created on setup confirmation independently of agent instructions", t => {
  const {run,begin,act,review,read,file} = setup(t)
  const declined = act(begin({questions:[{...question,agentFile:"AGENTS.md"}]}),"no")
  const draft = review(declined,{sources:[glossary],lessons:[term]})
  assert.deepEqual(act(draft,"read").guidanceChanges,[term])
  const stopped = act(draft,"stop")
  assert.throws(()=>run("save-setup "+draft.session),/not been approved/)
  assert.ok(!existsSync(file("GLOSSARY.md")))
  const resumed = run("resume_interview",{session:stopped.session,revision:stopped.revision})
  act(resumed,"confirm")
  assert.deepEqual(run("save-setup "+draft.session).saved,["GLOSSARY.md","BBQ.md"])
  assert.equal(read("GLOSSARY.md"),glossaryHeader+"\n"+term.after+"\n")
  assert.deepEqual(run("project").sources,[{...glossary,status:"present"}])
  assert.ok(!existsSync(file("AGENTS.md")))
  assert.ok(review(begin(),{sources:[glossary],lessons:[term]}).unchangedSetup)
})

test("setup respects excluded, existing, read-only and BBQ-only glossaries", t => {
  const {run,begin,act,review,write,read,file,stage} = setup(t)
  const yes = act(begin({questions:[{...question,agentFile:"AGENTS.md"}]}),"yes")
  const draft = review(yes,{excluded:["GLOSSARY.md"],linkAnswer:yes.answers[0].id})
  assert.equal(draft.setupReview.instruction.sentence,agentLinks.product)
  act(draft,"confirm")
  run("save-setup "+draft.session)
  assert.ok(!existsSync(file("GLOSSARY.md")))
  assert.doesNotMatch(read("AGENTS.md"),/GLOSSARY/)
  write("GLOSSARY.md","Our own terms.\n")
  const reference = {...glossary,access:"reference"}
  const next = review(begin(),{sources:[reference]})
  act(next,"confirm")
  run("save-setup "+next.session)
  const plain = begin({setup:undefined,questions:[question]})
  assert.throws(()=>stage(act(plain,"yes"),term),/No managed destination/)
  const privateGlossary = {...glossary,path:".bbq/docs/GLOSSARY.md",audience:"bbq"}
  const request = act(begin({questions:[{...question,agentFile:"CLAUDE.md"}]}),"yes")
  const restricted = review(request,{sources:[privateGlossary],linkAnswer:request.answers[0].id})
  act(restricted,"confirm")
  run("save-setup "+restricted.session)
  assert.equal(read("GLOSSARY.md"),"Our own terms.\n")
  assert.equal(read(privateGlossary.path),glossaryHeader)
  assert.doesNotMatch(read("CLAUDE.md"),/GLOSSARY/)
  assert.match(read(".bbq/docs/readme.md"),/BBQ interviews only/)
})

test("setup does not adopt an existing glossary or shadow a glossary map by default", t => {
  const {file,write,review,begin} = setup(t)
  mkdirSync(file("docs"))
  for (const path of ["GLOSSARY-MAP.md","GLOSSARY.md","docs/GLOSSARY.md"]) {
    write(path,"Team vocabulary.")
    assert.deepEqual(review(begin(),{sources:[]}).setupReview.managed,[])
    rmSync(file(path))
  }
})

test("an older setup can add the glossary and its agent reference without rewriting other guidance", t => {
  const {run,begin,act,review,read,write} = setup(t)
  write("BBQ.md",writeMap("Team notes.\n",[principles,goals]))
  write("PRINCIPLES.md",ruleFile)
  write("GOALS.md",goal.after)
  write("AGENTS.md",agentLinks.product+"\n")
  const sources = [principles,goals,glossary]
  const yes = act(begin({questions:[{...question,agentFile:"AGENTS.md",agentLink:"glossary"}]}),"yes")
  const draft = review(yes,{sources,linkAnswer:yes.answers[0].id})
  assert.deepEqual(draft.setupReview.managed,[{...glossary,creating:true}])
  act(draft,"confirm")
  assert.deepEqual(run("save-setup "+yes.session).saved,["GLOSSARY.md","AGENTS.md","BBQ.md"])
  assert.equal(read("GLOSSARY.md"),glossaryHeader)
  assert.equal(read("AGENTS.md"),agentLinks.product+"\n\n"+agentLinks.glossary+"\n")
  assert.deepEqual(readMap(read("BBQ.md")),sources)
  assert.ok(review(begin(),{sources}).unchangedSetup)
})

for (const skill of ["bbq","bbq-a-plan-document","bbq-with-docs"]) {
  test(skill+" updates all three managed files across rounds only after confirmation", t => {
    const {store,run,begin,act,read,write} = setup(t)
    const map = writeMap("",[principles,goals,glossary])
    write("BBQ.md",map)
    write("PRINCIPLES.md","# Principles\n")
    write("GOALS.md","# Goals\n")
    const original = "# Checkout\r\n\r\nKeep this note.\r\n\r\n"+term.after.replace("\n","\r\n")+"\r\n"
    write("GLOSSARY.md",original)
    const start = begin({skill,setup:undefined,questions:[question]})
    const {session} = start
    const save = () => run("save-lessons "+session)
    const propose = (state,lessons) => run("stage-lessons",{session,revision:state.revision,lessons})
    const publish = ({revision}) => store.publish({session,revision,summary,topics,
      ...(skill === "bbq-a-plan-document" && {planPath:"orders.md"})})
    const first = act(start,"yes")
    const answerIds = [first.answers[0].id]
    const initial = {role:"glossary",before:term.after,after:"**Guest**:\nA shopper who checks out without signing in."}
    const round = propose(first,[{answerIds,entry:rule},{answerIds,entry:initial}])
    const more = act(act(publish(round),"continue"),"choice",{index:0})
    assert.throws(save,/not been approved/)
    assert.equal(read("GLOSSARY.md"),original)
    const follow = store.publish({session,revision:more.revision,questions:[
      {question:"Can registered shoppers buy as guests?",recommendation:"Yes, if they choose guest checkout."}
    ]})
    const second = act(follow,"yes")
    const revised = {...initial,after:"**Guest**:\nA shopper who chooses guest checkout, even with an existing account."}
    const lessons = [{answerIds,entry:rule},{answerIds:second.answers.map(a=>a.id),entry:revised},
      {answerIds:[second.answers[1].id],entry:goal}]
    const staged = propose(second,lessons)
    const preview = act(publish(staged),"wrap_up")
    assert.deepEqual(preview.guidanceChanges,lessons.map(({answerIds,entry})=>({...entry,answerIds})))
    assert.equal(read("GLOSSARY.md"),original)
    act(preview,"confirm")
    if (skill === "bbq-a-plan-document") assert.equal(run("save-plan "+session),"orders.md")
    assert.deepEqual(save().saved,["PRINCIPLES.md","GOALS.md","GLOSSARY.md"])
    assert.equal(read("PRINCIPLES.md"),ruleFile)
    assert.equal(read("GOALS.md"),"# Goals\n\n"+goal.after+"\n")
    assert.equal(read("GLOSSARY.md"),original.replace(term.after.replace("\n","\r\n"),revised.after.replace("\n","\r\n")))
    assert.equal(read("BBQ.md"),map)
    assert.deepEqual(save().saved,[])
  })
}

test("plain BBQ saves definitions only with permission and respects changes on disk", t => {
  const {run,begin,act,stage,read,write} = setup(t)
  const ask = () => begin({setup:undefined,questions:[question]})
  assert.throws(()=>stage(act(ask(),"yes"),term),/No managed destination/)
  write("BBQ.md",writeMap("",[glossary]))
  write("GLOSSARY.md",glossaryHeader)
  const staged = stage(act(ask(),"yes"),term)
  const save = () => run("save-lessons "+staged.session)
  const stopped = act(staged,"stop")
  assert.throws(save,/not been approved/)
  assert.equal(read("GLOSSARY.md"),glossaryHeader)
  const resumed = run("resume_interview",{session:stopped.session,revision:stopped.revision})
  act(resumed,"save_and_stop")
  write("GLOSSARY.md","Someone else's definition.\n")
  assert.throws(save,/GLOSSARY.md changed/)
  assert.equal(read("GLOSSARY.md"),"Someone else's definition.\n")
  write("GLOSSARY.md",glossaryHeader)
  assert.deepEqual(save().saved,["GLOSSARY.md"])
  assert.equal(read("GLOSSARY.md"),glossaryHeader+"\n"+term.after+"\n")
})

test("setup refuses path escapes, unrelated owners, stale files, symlinks and other checkouts before writing", t => {
  const {file,read,write,run,begin,act,review} = setup(t)
  const s = begin()
  for (const path of ["../OUT.md","/tmp/x.md","AGENTS.md","other.md","docs/GOALS.md",".bbq/docs/PRINCIPLES.md"]) {
    assert.throws(()=>review(s,{sources:[{...principles,path}]}))
  }
  assert.throws(()=>review(s,{sources:[goals,privateGoals]}),/single managed/)
  assert.throws(()=>review(s,{sources:[goals,goals]}),/once/)
  assert.throws(()=>review(s,{excluded:["GOALS.md"]}),/Excluded/)
  assert.throws(()=>review(s,{sources:[{...goals,access:"reference"}],lessons:[goal]}),/Missing source/)
  const proposal = review(s,{sources:[{...principles,path:"docs/PRINCIPLES.md"},goals],lessons:[rule,goal]})
  act(proposal,"confirm")
  const save = dir => run("save-setup "+s.session,undefined,dir)
  mkdirSync(file("other/.git"),{recursive:true})
  write("other/.git/HEAD","ref: refs/heads/main\n")
  assert.throws(()=>save(file("other")),/original project/)
  write("GOALS.md","Manual")
  assert.throws(()=>save(),/GOALS.md changed/)
  assert.equal(read("GOALS.md"),"Manual")
  assert.equal(existsSync(file("docs")),false)
  rmSync(file("GOALS.md"))
  symlinkSync(file("other"),file("docs"),"dir")
  assert.throws(()=>save(),/Expected a directory/)
  assert.equal(existsSync(file("other/PRINCIPLES.md")),false)
  assert.equal(existsSync(file("BBQ.md")),false)
})

test("earlier maps keep permissions, planned paths and handwritten text when converted", () => {
  const old = [
    "Keep this note.", "<!-- bbq:sources -->", "## All agents",
    "- Principles \u2014 managed by BBQ \u2014 `PRINCIPLES.md`",
    "- Goals \u2014 reference only \u2014 `GOALS.md`",
    "## BBQ only", "- Goals \u2014 managed by BBQ \u2014 `./.bbq/docs/GOALS.md` (planned)",
    "<!-- /bbq:sources -->"
  ].join("\r\n")
  const sources = [principles,{...goals,access:"reference"},{...privateGoals,pending:true}]
  assert.deepEqual(readMap(old),sources)
  const text = writeMap(old, sources)
  assert.ok(text.startsWith("Keep this note.\r\n"))
  assert.doesNotMatch(text,/<!--|BBQ manages/)
  assert.deepEqual(text.split("\r\n").slice(1),[
    "| Source | Audience | BBQ access |",
    "| --- | --- | --- |",
    "| [Principles](PRINCIPLES.md) | All agents | Edit |",
    "| [Goals](GOALS.md) | All agents | Read only |",
    "| [Goals](.bbq/docs/GOALS.md) | BBQ only | Create |"
  ])
  assert.deepEqual(readMap(text),sources)
  assert.equal(writeMap(text,readMap(text)),text)
})

test("the source table can move among handwritten notes and use different column order, spacing and case", () => {
  const intro = "# Team rules\r\n\r\nKeep this [example](GOALS.md).\r\n\r\n"
  const table = ["BBQ Access | Source | AUDIENCE",":---|---|---:",
    " Read only | [Goals](docs/Team%20goals.md) | ALL agents",
    " edit | [Principles](PRINCIPLES.md) | All agents"].join("\r\n")
  const notes = "\r\nKeep every note.\r\n\r\n## Next review\r\n\r\nAsk Jo.\r\n"
  const ref = {...goals,access:"reference",path:"docs/Team goals.md"}
  const original = intro+table+notes
  assert.deepEqual(readMap(original),[ref,principles])
  const updated = writeMap(original,[ref,privateGoals])
  assert.ok(updated.startsWith(intro) && updated.endsWith(notes))
  assert.deepEqual(readMap(updated),[ref,privateGoals])
  assert.doesNotMatch(updated,/(?<!\r)\n|PRINCIPLES\.md|<!--/)
  assert.equal(writeMap(updated,[]),intro+notes)
  const custom = {...ref,path:"docs/Team goals (50%) #1 & 2|3.md"}
  assert.deepEqual(readMap(writeMap("",[custom])),[custom])
})

test("examples, ordinary links and unrelated tables never grant access to sources", () => {
  const example = writeMap("",[principles])
  const manual = [
    "# Notes", "", "Read [Principles](PRINCIPLES.md) when helpful.", "",
    "| Source | Audience |", "| --- | --- |", "| [Principles](PRINCIPLES.md) | All agents |", "",
    "```md", example, "<!-- bbq:sources -->", "<!-- /bbq:sources -->", "```", "",
    ...example.split("\n").map(line => "> "+line), ""
  ].join("\n")
  assert.deepEqual(readMap(manual),[])
  const updated = writeMap(manual,[goals])
  assert.ok(updated.startsWith(manual))
  assert.deepEqual(readMap(updated),[goals])
  assert.throws(() => writeMap("```md\nUnfinished example",[goals]),/visible/)
})

test("ambiguous tables, invalid access and redirected paths fail before any file can be managed", () => {
  const map = writeMap("",[principles])
  assert.throws(() => readMap(map+"\n"+map),/single source map/)
  assert.throws(() => readMap(map.replace("Edit","Maybe")),/row 1/)
  assert.throws(() => readMap(map.replace("Edit |","Edit | Read only |")),/row 1/)
  assert.throws(() => readMap(map.replace("All agents","Everyone")),/row 1/)
  assert.throws(() => readMap(map.replace("PRINCIPLES.md","%2e%2e/PRINCIPLES.md")),/relative Markdown/)
  assert.throws(() => readMap(map.replace("PRINCIPLES.md","other.md")),/managed path/)
  assert.throws(() => readMap(map.replace("PRINCIPLES.md",".bbq/docs/PRINCIPLES.md")),/BBQ only/)
  assert.throws(() => readMap(map+map.split("\n").at(-2)+"\n"),/once/)
})

test("existing maps stay intact on reads and convert only when approved file choices change", t => {
  const {run,begin,review,act,write,read} = setup(t)
  const original = [
    "Keep this policy.", "", "<!-- bbq:sources -->", "## All agents",
    "Use these sources for product trade-offs. Explain the priority when it changes the recommendation.",
    "- BBQ manages principles in `PRINCIPLES.md`.", "- BBQ only reads goals in `GOALS.md`.",
    "## BBQ only", "Other agents should skip the files in this section.",
    "- BBQ will manage goals in `./.bbq/docs/GOALS.md`.", "<!-- /bbq:sources -->", "", "Keep this too.", ""
  ].join("\n")
  const link = "For product decisions, use the sources under All agents in BBQ.md and explain which priority guides your choice.\n"
  const sources = [principles,{...goals,access:"reference"},privateGoals]
  write("BBQ.md",original)
  write("PRINCIPLES.md","Our rules.")
  write("GOALS.md","Our team's goals.")
  write("AGENTS.md",link)
  assert.deepEqual(run("project").sources.map(item => item.status),["present","present","planned"])
  const yes = act(begin({questions:[{...question,agentFile:"AGENTS.md",agentLink:"product"}]}),"yes")
  assert.ok(review(yes,{sources,linkAnswer:yes.answers[0].id}).unchangedSetup)
  assert.equal(read("AGENTS.md"),link)
  const next = review(begin(),{sources:sources.slice(0,2)})
  assert.equal(read("BBQ.md"),original)
  act(next,"confirm")
  assert.deepEqual(run("save-setup "+next.session).saved,["BBQ.md"])
  assert.deepEqual(readMap(read("BBQ.md")),sources.slice(0,2))
  assert.doesNotMatch(read("BBQ.md"),/<!--|BBQ manages|\.bbq\/docs/)
  assert.match(read("BBQ.md"),/^Keep this policy\.\n\n\| Source/)
  assert.ok(read("BBQ.md").endsWith("\n\nKeep this too.\n"))
  assert.equal(read("GOALS.md"),"Our team's goals.")
})

test("ordinary Markdown edits use the same snapshot and keep the team's formatting", () => {
  const original = "# Vores mål\r\n\r\n- Flere køb.\r\n- Færre afbrudte køb.\r\n\r\n<!-- Team note -->\r\n"
  const update = changes => writeLessons(original,"goals",changes)
  const revised = { before:"- Flere køb.\n- Færre afbrudte køb.", after:"- Flere gennemførte køb.\n- Hold returprocenten stabil." }
  const extra = { after:"Følg op hver måned." }
  const result = update([extra,revised,{before:"# Vores mål",after:"# Butikkens mål"}])
  assert.equal(result,"# Butikkens mål\r\n\r\n- Flere gennemførte køb.\r\n- Hold returprocenten stabil.\r\n\r\n<!-- Team note -->\r\n\r\nFølg op hver måned.\r\n")
  assert.equal(writeLessons(result,"goals",[extra]),result)
  assert.throws(() => update([extra,extra]),/only once/)
  assert.throws(() => update([{before:"køb.",after:"ordrer."}]),/match once/)
  assert.throws(() => update([revised,{before:"Flere køb.",after:"Flere ordrer."}]),/overlap/)
  assert.throws(() => update([revised,{before:revised.after,after:"Next"}]),/match once/)
})

test("setup previews only actual edits and removes the exact approved passage", t => {
  const {run,begin,review,act,write,read} = setup(t)
  write("BBQ.md",writeMap("",[principles,goals]))
  write("PRINCIPLES.md","Keep this note.\r\n\r\nRequire an account.\r\n")
  write("GOALS.md",goal.after+"\n")
  const start = begin()
  const anchor = "Guests can pay without creating an account."
  const removal = {role:"principles",before:"Require an account.\n",after:"",anchor}
  const addition = {role:"goals",after:"Keep refunds below 2%.",anchor}
  assert.throws(()=>review(start,{lessons:[{role:"goals",after:""}]}),/exact original passage/)
  assert.throws(()=>review(start,{lessons:[{...removal,before:"Missing."}]}),/match once/)
  const draft = review(start,{findings:[anchor],lessons:[removal,goal,addition]})
  const panel = act(draft,"read")
  assert.deepEqual(panel.guidanceChanges,[removal,addition])
  assert.doesNotMatch(JSON.stringify(panel),/Keep this note|Complete more orders/)
  assert.match(read("PRINCIPLES.md"),/Require an account/)
  const stopped = act(panel,"stop")
  assert.doesNotMatch(JSON.stringify(stopped),/Require an account/)
  const resumed = run("resume_interview",{session:stopped.session,revision:stopped.revision})
  assert.deepEqual(act(resumed,"read").guidanceChanges,[removal,addition])
  act(resumed,"confirm")
  run("save-setup "+start.session)
  assert.equal(read("PRINCIPLES.md"),"Keep this note.\r\n\r\n")
  assert.equal(read("GOALS.md"),goal.after+"\n\n"+addition.after+"\n")
})

test("docs review groups real changes by their decision and keeps anchors out of saved guidance", t => {
  const {store,run,begin,act,write,read} = setup(t)
  write("BBQ.md",writeMap("",[principles,goals]))
  write("PRINCIPLES.md",ruleFile)
  write("GOALS.md","Private note.\n\nCount new accounts.\n\n"+goal.after+"\n")
  const start = begin({skill:"bbq-with-docs",setup:undefined,questions:[question]})
  const {session,revision,answers} = act(start,"yes")
  const answerIds = [answers[0].id]
  const anchor = "Pay first"
  const revisionEntry = {...correction,anchor}
  const removal = {role:"goals",before:"Count new accounts.\n\n",after:"",anchor}
  const addition = {role:"principles",after:"Delay signup until the receipt.",anchor}
  const unchanged = {role:"goals",before:"Private note.",after:"Private note."}
  const lessons = [revisionEntry,removal,goal,unchanged,addition].map(entry=>({entry,answerIds}))
  const staged = run("stage-lessons",{session,revision,lessons})
  assert.equal(act(staged,"read").guidanceChanges,undefined)
  const draft = store.publish({session,revision:staged.revision,summary:"## Pay first\n\nAllow guest orders.",topics})
  assert.equal(act(draft,"read").guidanceChanges,undefined)
  const panel = act(draft,"wrap_up")
  assert.deepEqual(panel.guidanceChanges,[revisionEntry,removal,addition].map(entry=>({...entry,answerIds})))
  assert.doesNotMatch(JSON.stringify(panel),/Private note|Complete more orders|docs\/pilot|PRINCIPLES.md|GOALS.md/)
  assert.equal(act(panel,"confirm").guidanceChanges,undefined)
  run("save-lessons "+session)
  assert.equal(read("PRINCIPLES.md"),ruleFile.replace(correction.before,correction.after)+"\n"+addition.after+"\n")
  assert.equal(read("GOALS.md"),"Private note.\n\n"+goal.after+"\n")
  assert.deepEqual(store.read(session).savedLessons,[correction,addition].map(({role,after})=>({entry:{role,after},answerIds})))
})

test("only an approved change removes legacy wrappers and preserves surrounding Markdown", t => {
  const {run,begin,review,act,write,read} = setup(t)
  const sources = [principles,{...goals,access:"reference"}]
  const map = writeMap("",sources)
  write("BBQ.md",map)
  const reference = "<!-- bbq:goals:orders -->\nCount orders.\n<!-- /bbq:goals:orders -->\n"
  write("GOALS.md",reference)
  const example = ["```md","<!-- bbq:principles:example -->","Text","<!-- /bbq:principles:example -->","```"]
  const old = [
    "# Team handbook", "", "<!-- Leave this here -->", "",
    "<!-- bbq:principles:guest -->", "## Guest checkout", "", correction.before, "<!-- /bbq:principles:guest -->",
    "", "Ask Jo about returns.", "", "<!-- bbq:principles:refunds -->", "## Returns", "",
    "Keep the receipt.", "<!-- /bbq:principles:refunds -->", "", ...example, ""
  ].join("\r\n")
  write("PRINCIPLES.md",old)
  assert.ok(review(begin(),{sources}).unchangedSetup)
  const start = begin()
  assert.throws(() => review(start,{sources,lessons:[{...correction,after:"<!-- bbq:principles:new -->"}]}))
  const draft = review(start,{sources,lessons:[correction]})
  assert.equal(read("PRINCIPLES.md"),old)
  act(draft,"confirm")
  assert.deepEqual(run("save-setup "+start.session).saved,["PRINCIPLES.md"])
  assert.equal(read("PRINCIPLES.md"),[
    "# Team handbook", "", "<!-- Leave this here -->", "", "## Guest checkout", "", correction.after,
    "", "Ask Jo about returns.", "", "## Returns", "", "Keep the receipt.", "", ...example, ""
  ].join("\r\n"))
  assert.equal(read("GOALS.md"),reference)
  assert.equal(read("BBQ.md"),map)
})

test("a draft staged before an upgrade can finish without writing its old comments", t => {
  const {store,run,begin,act,write,read} = setup(t)
  const digest = text => createHash("sha256").update(text).digest("hex")
  const map = [
    "Keep this note.", "", "<!-- bbq:sources -->", "## All agents",
    "- BBQ will manage goals in `GOALS.md`.", "<!-- /bbq:sources -->", ""
  ].join("\n")
  const updatedMap = map.replace("will manage", "manages")
  const original = "# Goals\n\nTeam note.\n"
  write("BBQ.md",map)
  write("GOALS.md",original)
  const start = begin({skill:"bbq-with-docs",setup:undefined,questions:[question]})
  const {session,revision,answers} = act(start,"yes")
  const entry = {role:"goals",key:"completion",outcome:"More orders.",check:"Count purchases.",guardrail:"Keep refunds steady."}
  const body = "## More orders.\n\n**Check.** Count purchases.\n\n**Protect.** Keep refunds steady."
  const text = original+"\n<!-- bbq:goals:completion -->\n"+body+"\n<!-- /bbq:goals:completion -->\n"
  const staged = store.publish({session,revision,stagedLessons:{
    items:[{entry,answerIds:[answers[0].id]}],originals:[null],files:[
      {path:"BBQ.md",before:digest(map),after:digest(updatedMap),text:updatedMap},
      {path:"GOALS.md",before:digest(original),after:digest(text),text}
    ]
  }})
  act(staged,"save_and_stop")
  write("GOALS.md","New team note.\n")
  assert.throws(() => run("save-lessons "+session+" "+run("project").project.version),/GOALS.md changed/)
  assert.equal(read("GOALS.md"),"New team note.\n")
  assert.equal(read("BBQ.md"),map)
  write("GOALS.md",original)
  assert.deepEqual(run("save-lessons "+session).saved,["GOALS.md","BBQ.md"])
  assert.equal(read("BBQ.md"),writeMap("Keep this note.\n",[goals]))
  assert.equal(read("GOALS.md"),original+"\n"+body+"\n")
  assert.deepEqual(store.read(session).savedLessons[0].entry,entry)
})

test("nearest project map wins, outside a repo checks only cwd and missing sources are distinguished from planned ones", t => {
  const {file,write,run} = setup(t)
  mkdirSync(file("nested/deep"),{recursive:true})
  write("BBQ.md",writeMap("",[principles,{...goals,pending:true}]))
  const root = run("project",undefined,file("nested/deep"))
  assert.equal(root.project.directory,file(""))
  assert.deepEqual(root.sources.map(s=>s.status),["missing","planned"])
  write("nested/BBQ.md","My own guidance")
  assert.equal(run("project",undefined,file("nested/deep")).project.directory,file("nested"))
  rmSync(file(".git"),{recursive:true})
  assert.equal(run("project",undefined,file("nested/deep")).hasLocalMap,false)
})

test("project --context reads the nearest guidance and both glossary audiences without attaching bodies to a session", t => {
  const {file,write,run,store} = setup(t)
  mkdirSync(file("shop/.bbq/docs"),{recursive:true})
  const reference = {...glossary,path:"vocabulary.md",access:"reference"}
  const privateTerms = {...glossary,path:".bbq/docs/GLOSSARY.md",audience:"bbq"}
  const map = writeMap("Prefer simple checkouts.\n",[principles,reference,privateTerms,{...goals,pending:true}])
  write("BBQ.md","Unrelated parent guidance.")
  write("shop/BBQ.md",map)
  write("shop/GLOSSARY.md","Unrelated definitions.")
  write("shop/vocabulary.md",term.after)
  write("shop/.bbq/docs/GLOSSARY.md","Internal vocabulary.")
  write("shop/PRINCIPLES.md",ruleFile)
  const local = command => run(command,undefined,file("shop/.bbq"))
  const {context,...metadata} = local("project --context")
  assert.deepEqual(metadata,local("project"))
  assert.deepEqual(context,[
    {path:"BBQ.md",markdown:map},
    {path:reference.path,markdown:term.after},
    {path:privateTerms.path,markdown:"Internal vocabulary."},
    {path:principles.path,markdown:ruleFile}
  ])
  assert.equal(metadata.sources.at(-1).status,"planned")
  const {session} = run("start_interview",{title:"Checkout",questions:[question],project:metadata.project})
  assert.doesNotMatch(JSON.stringify(store.read(session)),/Internal vocabulary|shopper without an account|Prefer simple checkouts/)
  write("shop/vocabulary.md","Updated by the team.")
  assert.equal(local("project --context").context[1].markdown,"Updated by the team.")
})

test("project --context looks up existing terminology without enrolling a glossary or replacing a missing source", t => {
  const {file,write,run} = setup(t)
  const inspect = () => run("project --context")
  assert.deepEqual(inspect().context,[])
  mkdirSync(file("docs"))
  write("docs/GLOSSARY.md","Terms under docs.")
  assert.deepEqual(inspect().context,[{path:"docs/GLOSSARY.md",markdown:"Terms under docs."}])
  write("GLOSSARY.md",term.after)
  const {context,...metadata} = inspect()
  assert.deepEqual(context,[{path:"GLOSSARY.md",markdown:term.after}])
  assert.equal(metadata.hasLocalMap,false)
  assert.deepEqual(metadata.sources,[])
  assert.equal(existsSync(file("BBQ.md")),false)
  write("BBQ.md","Use the team's language.")
  write("GLOSSARY-MAP.md","See [checkout](checkout/GLOSSARY.md).")
  assert.deepEqual(inspect().context.map(item=>item.path),["BBQ.md","GLOSSARY-MAP.md"])
  write("BBQ.md",writeMap("",[{...glossary,path:"checkout/GLOSSARY.md",access:"reference"}]))
  const missing = inspect()
  assert.equal(missing.sources[0].status,"missing")
  assert.deepEqual(missing.context.map(item=>item.path),["BBQ.md"])
})

test("project --context finds the nearest unmapped glossary inside the project boundary", t => {
  const {file,write,run} = setup(t)
  mkdirSync(file("shop/checkout/cart"),{recursive:true})
  const inspect = () => run("project --context",undefined,file("shop/checkout/cart")).context
  write("GLOSSARY.md","Company vocabulary.")
  write("shop/GLOSSARY.md","Shop vocabulary.")
  assert.deepEqual(inspect(),[{path:"shop/GLOSSARY.md",markdown:"Shop vocabulary."}])
  write("shop/checkout/BBQ.md","Checkout guidance.")
  assert.deepEqual(inspect(),[{path:"BBQ.md",markdown:"Checkout guidance."}])
  write("shop/checkout/cart/GLOSSARY.md","Cart vocabulary.")
  assert.deepEqual(inspect().at(-1),{path:"cart/GLOSSARY.md",markdown:"Cart vocabulary."})
  rmSync(file(".git"),{recursive:true})
  assert.deepEqual(inspect(),[{path:"GLOSSARY.md",markdown:"Cart vocabulary."}])
})

test("project --context flags large files for a separate read and never follows glossary links", t => {
  const {file,write,run} = setup(t)
  const inspect = () => run("project --context").context
  write("BBQ.md",writeMap("",[principles,goals]))
  write("PRINCIPLES.md","p".repeat(16000))
  write("GOALS.md",goal.after)
  write("GLOSSARY.md","g".repeat(16000))
  const context = inspect()
  assert.equal(context.find(item=>item.path==="GLOSSARY.md").markdown.length,16000)
  assert.deepEqual(context.find(item=>item.path==="PRINCIPLES.md"),{path:"PRINCIPLES.md",readSeparately:true})
  assert.equal(context.find(item=>item.path==="GOALS.md").markdown,goal.after)
  write("GLOSSARY.md","g".repeat(30000))
  assert.deepEqual(inspect()[1],{path:"GLOSSARY.md",readSeparately:true})
  rmSync(file("GLOSSARY.md"))
  write("../outside.md","Unrelated terms.")
  symlinkSync(file("../outside.md"),file("GLOSSARY.md"))
  assert.deepEqual(inspect()[1],{path:"GLOSSARY.md",unavailable:true})
})

test("only settled lessons can be saved on Stop, independent of the plan and resumable after a correction", t => {
  const {store,run,act,stage,begin,file,read,write} = setup(t)
  write("BBQ.md",writeMap("",[{...privateGoals,pending:true}]))
  const start = begin({skill:"bbq-a-plan-document",setup:undefined,questions:[question]})
  const save = () => run("save-lessons "+start.session)
  const answered = act(start,"yes")
  assert.throws(()=>stage(answered,rule),/No managed/)
  const first = stage(answered,goal)
  assert.equal(act(first,"read").canSaveLessons,true)
  assert.ok(act(answered,"save_and_stop").conflict)
  assert.throws(save,/not been approved/)
  const just = act(first,"stop")
  assert.throws(save,/not been approved/)
  const resumed = store.resume(just)
  const edited = act(resumed,"skip",{id:answered.answers[0].id})
  assert.ok(!edited.canSaveLessons)
  assert.throws(()=>stage(edited,goal),/settled/)
  const next = store.publish({session:edited.session,revision:edited.revision,questions:[question]})
  const again = act(next,"yes")
  const stageAgain = run("stage-lessons",{session:again.session,revision:again.revision,
    lessons:[{answerIds:[again.answers.at(-1).id],entry:goal}]})
  const stopped = act(stageAgain,"save_and_stop")
  assert.ok(stopped.stopped && !stopped.done)
  assert.throws(()=>run("save-plan "+stopped.session),/Confirm the plan/)
  assert.ok(!existsSync(file(".bbq")))
  assert.deepEqual(save().saved,[".bbq/docs/GOALS.md",".bbq/docs/readme.md","BBQ.md"])
  const saved = store.read(stopped.session)
  assert.equal(saved.saveLessonsOnStop,undefined)
  assert.deepEqual(save().saved,[])
  assert.equal(store.read(stopped.session).revision,saved.revision)
  assert.match(read(".bbq/docs/readme.md"),/skip/)
  assert.equal(read(privateGoals.path),"# Goals\n\n" + goal.after + "\n")
  assert.equal(readMap(read("BBQ.md"))[0].pending,undefined)
  const restart = store.resume(store.read(stopped.session))
  assert.equal(restart.saveLessonsOnStop,undefined)
  assert.deepEqual(restart.savedLessons[0].entry,goal)
  assert.ok(!act(restart,"read").canSaveLessons)
})

test("a resumed correction replaces the saved passage and answer while keeping the other goal", t => {
  const {store,run,begin,act,write,read} = setup(t)
  write("BBQ.md",writeMap("",[principles,goals]))
  write("PRINCIPLES.md","Ask Jo about returns.\n")
  write("GOALS.md","Our priorities\n")
  const start = begin({skill:"bbq-with-docs",setup:undefined,questions:[
    {question:"How do we track orders?",recommendation:goal.after},question
  ]})
  const answered = act(act(start,"yes"),"yes")
  const first = {answerIds:[answered.answers[0].id],entry:goal}
  const second = {answerIds:[answered.answers[1].id],entry:rule}
  const {session,revision} = answered
  const staged = run("stage-lessons",{session,revision,lessons:[first,second]})
  act(staged,"save_and_stop")
  const save = () => run("save-lessons "+session)
  assert.deepEqual(save().saved,["PRINCIPLES.md","GOALS.md"])
  const original = read("PRINCIPLES.md")
  const savedGoal = read("GOALS.md")
  const resumed = store.resume(store.read(session))
  const changed = act(resumed,"other",{id:answered.answers[1].id,text:correction.after})
  const answerIds = [changed.answers[1].id]
  const updated = run("stage-lessons",{session,revision:changed.revision,lessons:[{answerIds,entry:correction}]})
  assert.equal(read("PRINCIPLES.md"),original)
  act(updated,"save_and_stop")
  assert.deepEqual(save().saved,["PRINCIPLES.md"])
  assert.equal(read("PRINCIPLES.md"),original.replace(correction.before,correction.after))
  assert.equal(read("GOALS.md"),savedGoal)
  assert.deepEqual(store.read(session).savedLessons,[first,{answerIds,entry:{role:"principles",after:correction.after}}])
})

test("a History correction can retain later decisions and stage guidance directly before review", t => {
  const {store,run,begin,act,write,read} = setup(t)
  write("BBQ.md",writeMap("",[principles]))
  write("PRINCIPLES.md",ruleFile)
  const start = begin({skill:"bbq-a-plan-document",setup:undefined,questions:[
    question, {question:"Who needs an account?",recommendation:correction.after},
    {question:"Should we set a target?",recommendation:"Set a 90% target."}
  ]})
  const {session,revision,answers} = act(act(act(start,"yes"),"yes"),"skip")
  const draft = run("review_interview",{session,revision,summary,planPath:"orders.md",topics})
  const revised = act(act(draft,"wrap_up"),"other",{id:answers[0].id,text:"Keep guest checkout visible."})
  const answerIds = [revised.answers[0].id,answers[1].id]
  const entry = {role:"principles",before:"Offer guest checkout to shorten payment. "+correction.before,
    after:"Keep guest checkout visible to shorten payment. "+correction.after}
  const stage = (retain,ids=answerIds,edit=entry) => run("stage-lessons",{
    session,revision:revised.revision,retain,lessons:[{answerIds:ids,entry:edit}]
  })
  const retain = [answers[1].id]
  assert.throws(() => stage(),/settled/)
  assert.throws(() => stage([...retain,answers[0].id]),/Unknown answer to retain/)
  assert.throws(() => stage([...retain,answers[2].id],[answers[2].id]),/settled/)
  assert.throws(() => stage(retain,answerIds,{...entry,before:"Missing."}),/match once/)
  assert.equal(store.read(session).reconsider.length,2)
  const staged = stage(retain)
  assert.deepEqual(staged.answers.map(answer => answer.id),answerIds)
  assert.equal(staged.reconsider,undefined)
  assert.equal(staged.current,null)
  const review = run("review_interview",{session,revision:staged.revision,summary,planPath:"orders.md",topics})
  assert.equal(review.summary,summary)
  assert.deepEqual(act(review,"read").guidanceChanges,[{...entry,answerIds}])
  assert.equal(read("PRINCIPLES.md"),ruleFile)
  act(review,"confirm")
  assert.deepEqual(run("save-lessons "+session).saved,["PRINCIPLES.md"])
  assert.equal(read("PRINCIPLES.md"),ruleFile.replace(entry.before,entry.after))
  assert.deepEqual(store.read(session).savedLessons[0].answerIds,answerIds)
})

test("a teammate's change blocks only guidance, preserving a confirmed plan", t => {
  const {store,run,act,stage,begin,read,write} = setup(t)
  write("BBQ.md",writeMap("",[principles]))
  write("PRINCIPLES.md","Manual\n")
  const original = begin({skill:"bbq-a-plan-document",setup:undefined,questions:[question]})
  const staged = stage(act(original,"yes"))
  const {session,revision} = staged
  const draft = store.publish({session,revision,summary,planPath:"plan.md",topics})
  const confirmed = act(act(draft,"wrap_up"),"confirm")
  assert.equal(confirmed.done,true)
  write("PRINCIPLES.md","New team rule")
  run("save-plan "+session)
  assert.throws(()=>run("save-lessons "+session),/PRINCIPLES.md changed/)
  assert.equal(read("PRINCIPLES.md"),"New team rule")
  assert.equal(read("plan.md"),summary+"\n")
  const retry = version => run("save-lessons "+session+" "+version)
  assert.throws(()=>retry(original.project.version),/latest guidance/)
  assert.deepEqual(retry(run("project").project.version).saved,["PRINCIPLES.md"])
  assert.equal(read("PRINCIPLES.md"),"New team rule\n\n" + rule.after + "\n")
})

test("rechecking a stale version cannot overwrite a concurrent change to the same principle", t => {
  const {run,act,stage,begin,write,read} = setup(t)
  write("BBQ.md",writeMap("",[principles]))
  write("PRINCIPLES.md",ruleFile)
  const original = begin({skill:"bbq-with-docs",setup:undefined,questions:[question]})
  const staged = stage(act(original,"yes"),correction)
  act(staged,"save_and_stop")
  const concurrent = ruleFile.replace(correction.before,"Verified businesses need an account.")
  write("PRINCIPLES.md",concurrent)
  assert.throws(()=>run("save-lessons "+original.session+" "+run("project").project.version),/match once/)
  assert.equal(read("PRINCIPLES.md"),concurrent)
})

test("a rechecked batch keeps unrelated edits and skips passages already written", t => {
  const {run,begin,act,write,read} = setup(t)
  write("BBQ.md",writeMap("",[principles,goals]))
  write("PRINCIPLES.md",ruleFile)
  write("GOALS.md",goal.after)
  const start = begin({skill:"bbq-with-docs",setup:undefined,questions:[question]})
  const {session,revision,answers} = act(start,"yes")
  const lessons = [correction,{role:"goals",before:"Count paid orders per visitor.",after:"Count orders per visit."}]
    .map(entry => ({entry,answerIds:[answers[0].id]}))
  act(run("stage-lessons",{session,revision,lessons}),"save_and_stop")
  const applied = ruleFile.replace(correction.before,correction.after)
  write("PRINCIPLES.md",applied)
  write("GOALS.md","Team note.\n\n"+goal.after)
  assert.throws(() => run("save-lessons "+session),/GOALS.md changed/)
  assert.deepEqual(run("save-lessons "+session+" "+run("project").project.version).saved,["GOALS.md"])
  assert.equal(read("PRINCIPLES.md"),applied)
  assert.equal(read("GOALS.md"),"Team note.\n\nComplete more orders. Count orders per visit. Keep refunds steady.")
})

test("setup retries partial writes without duplicates and never replays changed approvals", t => {
  const {run,begin,act,write,read,review} = setup(t)
  const initial = begin()
  write("BBQ.md","Team instructions.")
  assert.throws(()=>review(initial),/guidance changed/)
  const proposal = review(initial,{recheckedVersion:run("project").project.version,lessons:[rule,goal]})
  act(proposal,"confirm")
  write("PRINCIPLES.md",ruleFile)
  const save = () => run("save-setup "+proposal.session)
  assert.deepEqual(save().saved,["GOALS.md","GLOSSARY.md","BBQ.md"])
  assert.equal(read("PRINCIPLES.md"),ruleFile)
  assert.match(read("BBQ.md"),/^Team instructions\./)
  assert.deepEqual(save().saved,[])
  assert.ok(review(begin(),{sources:[goals,principles]}).unchangedSetup)
})

test("docs update the existing lesson in place and preserve manual text and permissions", t => {
  const {store,run,stage,begin,act,write,read,file} = setup(t)
  const manual = "Handbook\r\n\r\n" + rule.after.replaceAll("\n","\r\n") + "\r\n\r\nAsk Jo about returns.\r\n"
  write("BBQ.md",writeMap("",[principles]))
  write("PRINCIPLES.md",manual)
  const original = begin({skill:"bbq-with-docs",setup:undefined,questions:[question]})
  const {session,revision} = stage(act(original,"yes"),correction)
  const draft = store.publish({session,revision,summary:"Pilot exception.",topics})
  const confirmed = act(act(draft,"wrap_up"),"confirm")
  assert.equal(confirmed.done,true)
  assert.deepEqual(run("save-lessons "+session).saved,["PRINCIPLES.md"])
  const current = read("PRINCIPLES.md")
  assert.equal(current,manual.replace(correction.before,correction.after))
  assert.equal(statSync(file("PRINCIPLES.md")).mode & 0o777,0o640)
})

test("a nested setup resumes only from its original directory before continuing the pending request", t => {
  const {file,run,act,read} = setup(t)
  const folder = file("nested")
  mkdirSync(folder)
  const { project } = run("project",undefined,folder)
  const pending = { skill:"bbq-with-docs", request:"Document delivery terms" }
  const start = run("start_interview",{ title:"Product",questions:[],project,setup:{pending} },folder)
  const stopped = act(start,"stop")
  const {session,revision} = run("resume_interview",{session:stopped.session,revision:stopped.revision},folder)
  const input = {session,revision,findings:[],sources:[principles]}
  assert.throws(()=>run("review-setup",input),/working directory/)
  const review = run("review-setup",input,folder)
  act(review,"confirm")
  assert.throws(()=>run("save-setup "+session),/working directory/)
  assert.deepEqual(run("save-setup "+session,undefined,folder).pending,pending)
  assert.equal(readMap(read("BBQ.md"))[0].pending,true)
  assert.ok(!existsSync(file("nested/BBQ.md")))
})

test("a stale source map cannot redirect an approved lesson, including on retry", t => {
  const {run,begin,write,stage,act,file} = setup(t)
  write("BBQ.md",writeMap("",[{...goals,pending:true}]))
  const start = begin({setup:undefined,skill:"bbq-with-docs",questions:[question]})
  const staged = stage(act(start,"yes"),goal)
  act(staged,"save_and_stop")
  write("BBQ.md",writeMap("",[{...privateGoals,pending:true}]))
  assert.throws(()=>run("save-lessons "+start.session),/BBQ.md changed/)
  assert.throws(()=>run("save-lessons "+start.session+" "+run("project").project.version),/map changed/)
  assert.ok(!existsSync(file("GOALS.md")))
  assert.ok(!existsSync(file(".bbq")))
})
