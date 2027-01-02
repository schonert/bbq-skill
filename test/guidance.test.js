import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { action, openStore } from "../src/interview.js"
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
const digest = text => createHash("sha256").update(text).digest("hex")

function assertChanges({guidanceChanges}, expected) {
  const ids = guidanceChanges.map(change => change.id)
  assert.equal(new Set(ids).size,expected.length)
  for (const id of ids) assert.match(id,/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i)
  assert.deepEqual(guidanceChanges,expected.map((entry,i) => ({id:ids[i],selected:true,saved:false,...entry})))
  return guidanceChanges
}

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
  const run = (command, input, dir=cwd, nodeArgs=[]) => {
    const output = execFileSync(process.execPath,[...nodeArgs,cli,...command.split(" ")], {
      cwd:dir, input:JSON.stringify(input), env:{HOME:temp,BBQ_DATA:data}, stdio:"pipe", encoding:"utf8"
    })
    return command.startsWith("save-plan ") ? output.trim() : JSON.parse(output)
  }
  const open = (options = {}) => run("start_interview", {
    skill:"bbq", title:"Checkout", questions:[], setup:{}, project:run("project").project, ...options
  })
  const act = (state, kind, extra) => store.interact(state.session, {kind, id:state.current?.id, revision:state.revision, ...extra})
  const select = ({session,revision},selected) => store.interact(session,action.parse({kind:"select_guidance",revision,selected}))
  const begin = options => {
    const state = open(options)
    return state.setup ? act(state,"start_setup") : state
  }
  const review = ({session,revision}, options) => run("review-setup", {
    session, revision, findings:["Keep guest checkout visible."], sources:[principles,goals], ...options
  })
  const stage = ({session,revision,answers}, first=rule, ...more) => run("stage-lessons", {
    session, revision, lessons:[first,...more].map(entry => ({answerIds:[answers[0].id],entry}))
  })
  return {store,file,read,write,run,open,begin,act,select,review,stage}
}

test("Set up later drops a prepared proposal and returns the pending request once without writing files", t => {
  const {store,file,run,open,act,review} = setup(t)
  const pending = {skill:"bbq-a-plan-document",request:"Simplify checkout",planPath:"orders.md"}
  const draft = review(open({setup:{pending}}),{lessons:[rule]})
  const welcome = act(draft,"read")
  assert.ok(welcome.setupWelcome)
  assert.doesNotMatch(JSON.stringify(welcome),/Simplify checkout|Keep guest checkout|PRINCIPLES|guidanceChanges/)
  assert.ok(act(welcome,"confirm").conflict)
  assert.ok(act(welcome,"feedback",{text:"Change this."}).conflict)
  const deferred = act(welcome,"setup_later")
  assert.ok(deferred.setupDeferred && deferred.done && deferred.continueAfterSetup)
  assert.equal(store.read(draft.session).setupBatch,undefined)
  assert.ok(act(welcome,"start_setup").conflict)
  assert.deepEqual(run("save-setup "+draft.session),{saved:[],pending})
  assert.deepEqual(run("save-setup "+draft.session),{saved:[]})
  for (const path of ["BBQ.md","PRINCIPLES.md","GOALS.md","GLOSSARY.md"]) assert.ok(!existsSync(file(path)))
})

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
  assertChanges(panel,[rule])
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

test("skipping every setup entry keeps approved access, the empty glossary and the pending request", t => {
  const {run,begin,act,select,review,read,write,file} = setup(t)
  const pending = {skill:"bbq-with-docs",request:"Document checkout."}
  const reference = {...goals,access:"reference"}
  write("GOALS.md","Private team goals.\n")
  const yes = act(begin({setup:{pending},questions:[{...question,agentFile:"AGENTS.md"}]}),"yes")
  const choices = {sources:[principles,reference,privateGoals,glossary],linkAnswer:yes.answers[0].id}
  const first = act(review(yes,{...choices,lessons:[rule,goal,term]}),"read")
  const [,target] = assertChanges(first,[rule,goal,term])
  assert.equal(first.setupReview.advisory,".bbq/docs/readme.md")
  const feedback = act(select(first,[]),"feedback",{text:"Measure paid orders per week."})
  const revised = {...goal,after:"Measure paid orders per week."}
  const next = review(feedback,{...choices,lessons:[term,{...revised,previousId:target.id},rule]})
  const panel = act(next,"read")
  assertChanges(panel,[term,{...revised,id:target.id},rule].map(entry=>({...entry,selected:false})))
  assert.equal(panel.setupReview.advisory,undefined)
  assert.deepEqual(panel.setupReview.managed.filter(item=>item.pending).map(item=>item.path),[principles.path,privateGoals.path])
  assert.doesNotMatch(JSON.stringify([next,panel]),/Private team goals|setupBatch|bbq:sources/)
  assert.ok(act(panel,"confirm").continueAfterSetup)
  const save = () => run("save-setup "+yes.session)
  assert.deepEqual(save(),{saved:["GLOSSARY.md","AGENTS.md","BBQ.md"],skipped:3,pending})
  assert.deepEqual(save(),{saved:[]})
  assert.deepEqual(readMap(read("BBQ.md")),[{...principles,pending:true},reference,{...privateGoals,pending:true},glossary])
  assert.equal(read("GLOSSARY.md"),glossaryHeader)
  assert.equal(read("AGENTS.md"),instruction+"\n")
  assert.equal(read("GOALS.md"),"Private team goals.\n")
  for (const path of ["PRINCIPLES.md",".bbq"]) assert.ok(!existsSync(file(path)))
})

test("BBQ Review opens unchanged guidance without staging files and accepts a requested correction", t => {
  const {run,open,act,review,read,write,file} = setup(t)
  const current = ({session,revision}, extra) => run("review-setup", {
    session, revision, current:true, findings:["Offer guest checkout."], ...extra
  })
  assert.throws(() => current(open()), /No local BBQ.md/)
  assert.ok(!existsSync(file("BBQ.md")))
  const sources = [principles,{...goals,access:"reference"}]
  const map = writeMap("Manual instructions.\n",sources)
  const original = ruleFile
  write("BBQ.md",map)
  write("PRINCIPLES.md",original)
  write("GOALS.md","Private source text.\n")
  const start = open()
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

  const next = current(open())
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

test("BBQ Review can skip its only requested edit without writing any files", t => {
  const {run,open,act,select,review,read,write} = setup(t)
  const pending = {skill:"bbq-with-docs",request:"Document checkout."}
  const map = writeMap("",[principles])
  write("BBQ.md",map)
  write("PRINCIPLES.md",ruleFile)
  const {session,revision} = open({setup:{pending}})
  const current = run("review-setup",{session,revision,current:true,findings:[]})
  const revise = act(current,"feedback",{text:correction.after})
  const proposal = review(revise,{sources:[principles],lessons:[correction]})
  assert.ok(act(select(proposal,[]),"confirm").done)
  assert.deepEqual(run("save-setup "+session),{saved:[],pending,skipped:1})
  assert.deepEqual(run("save-setup "+session),{saved:[]})
  assert.equal(read("PRINCIPLES.md"),ruleFile)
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
  assertChanges(act(draft,"read"),[term])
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
    assertChanges(preview,lessons.map(({answerIds,entry})=>({...entry,answerIds})))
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

for (const update of [false,true]) {
  test(update ? "a plan update still saves with both goals unchecked" : "one decision can save just its second goal and the full plan", t => {
    const {store,run,begin,act,select,stage,file,write,read} = setup(t)
    const map = writeMap("Team notes.\n",[{...goals,pending:true}])
    write("BBQ.md",map)
    const planPath = "orders.md"
    const markdown = "# Checkout\r\n\r\nRequire signup.\r\n"
    const planEdits = [{before:"Require signup.",after:"Offer guest checkout."}]
    if (update) write(planPath,markdown)
    const start = begin({setup:undefined,skill:"bbq-a-plan-document",questions:[question],
      ...(update && {existingPlan:{path:planPath,markdown}})})
    const other = {role:"goals",after:"Keep refunds below 2%."}
    const {session,revision,answers} = stage(act(start,"yes"),goal,other)
    const answerIds = [answers[0].id]
    const draft = store.publish({session,revision,topics,planPath,...(update?{planEdits}:{summary})})
    assert.ok(select(draft,[]).conflict)
    const panel = act(draft,"wrap_up")
    const [first,second] = assertChanges(panel,[goal,other].map(entry=>({...entry,answerIds})))
    assert.ok(select(panel,[session]).conflict)
    assert.ok(act(panel,"select_guidance",{selected:[first.id,first.id]}).conflict)
    const chosen = select(panel,update?[]:[second.id])
    assert.deepEqual(chosen.guidanceChanges,[{...first,selected:false},{...second,selected:!update}])
    assert.equal(chosen.reviewRevision,panel.reviewRevision ?? panel.revision)
    assert.equal(chosen.summary,panel.summary)
    assert.deepEqual(chosen.planEdits,panel.planEdits)
    assert.deepEqual(chosen.answers,answers)
    assert.ok(select(panel,[first.id]).conflict)
    assert.ok(act(panel,"confirm").conflict)
    const save = () => run("save-lessons "+session)
    assert.throws(save,/not been approved/)
    if (update) assert.ok(act(chosen,"save_and_stop").conflict)
    const paused = act(chosen,"stop")
    assert.equal(paused.guidanceChanges,undefined)
    assert.throws(save,/not been approved/)
    const resumed = act(store.resume(paused),"read")
    assert.deepEqual(resumed.guidanceChanges,chosen.guidanceChanges)
    assert.ok(act(resumed,"confirm").done)
    assert.equal(run("save-plan "+session),planPath)
    assert.equal(read(planPath),update?markdown.replace("Require signup.","Offer guest checkout."):summary+"\n")
    assert.deepEqual(save(),update?{saved:[],skipped:2}:{saved:["GOALS.md","BBQ.md"],skipped:1})
    assert.equal(read("BBQ.md"),update?map:writeMap("Team notes.\n",[goals]))
    if (update) assert.ok(!existsSync(file("GOALS.md")))
    else assert.equal(read("GOALS.md"),"# Goals\n\n"+other.after+"\n")
    assert.deepEqual(store.read(session).savedLessons ?? [],update?[]:[{answerIds,entry:other}])
    assert.deepEqual(save(),{saved:[]})
  })
}

test("unchecked additions and revisions survive Back, feedback, reordered cards and new wording", t => {
  const {store,run,begin,act,select,stage,write,read} = setup(t)
  write("BBQ.md",writeMap("",[principles,goals]))
  write("PRINCIPLES.md",ruleFile)
  write("GOALS.md","Private team goals.\n")
  const target = {role:"goals",after:"Complete 90% of orders.",anchor:"Checkout"}
  const start = begin({setup:undefined,questions:[question]})
  const {session,revision,answers} = stage(act(start,"yes"),target,correction,goal)
  const closing = store.publish({session,revision,summary,topics})
  const early = act(closing,"wrap_now")
  const [orders,account,steady] = early.guidanceChanges
  const back = act(select(early,[]),"back_to_interview")
  assert.equal(back.guidanceChanges,undefined)
  assert.ok(act(back,"save_and_stop").conflict)
  const panel = act(back,"wrap_up")
  assert.deepEqual(panel.guidanceChanges,early.guidanceChanges.map(change=>({...change,selected:false})))
  const feedback = act(panel,"feedback",{text:"Use 80% and revise the account exception."})
  assert.equal(feedback.guidanceChanges,undefined)
  const agent = run("wait_for_answer",{session,after:panel.revision})
  assert.deepEqual(agent.previousGuidance.map(item=>item.id),[orders.id,account.id,steady.id])
  assert.doesNotMatch(JSON.stringify(agent),/Private team goals|docs\/pilot|\.bbq-|setupBatch/)
  const revised = {...target,after:"Complete 80% of orders.",anchor:"Decisions"}
  const exception = {...correction,after:"Wholesale buyers must sign in."}
  assert.throws(()=>stage(feedback,revised),/previousId/)
  for (const previousId of [session,account.id]) assert.throws(()=>stage(feedback,{...revised,previousId}),/previousId/)
  const fresh = {role:"goals",after:"Keep refunds under 2%."}
  const moved = {...goal,anchor:"Decisions"}
  const staged = stage(feedback,{...fresh,previousId:null},moved,exception,{...revised,previousId:orders.id})
  const review = act(store.publish({session,revision:staged.revision,summary,topics}),"read")
  const answerIds = [answers[0].id]
  const [added] = assertChanges(review,[fresh,{...moved,id:steady.id,selected:false},
    {...exception,id:account.id,selected:false},{...revised,id:orders.id,selected:false}].map(entry=>({...entry,answerIds})))
  assert.ok(!early.guidanceChanges.some(change=>change.id===added.id))
  assert.ok(act(review,"confirm").done)
  assert.deepEqual(run("save-lessons "+session),{saved:["GOALS.md"],skipped:3})
  assert.equal(read("GOALS.md"),"Private team goals.\n\n"+fresh.after+"\n")
  assert.equal(read("PRINCIPLES.md"),ruleFile)
})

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
  assertChanges(panel,[removal,addition])
  assert.doesNotMatch(JSON.stringify(panel),/Keep this note|Complete more orders/)
  assert.match(read("PRINCIPLES.md"),/Require an account/)
  const stopped = act(panel,"stop")
  assert.doesNotMatch(JSON.stringify(stopped),/Require an account/)
  const resumed = run("resume_interview",{session:stopped.session,revision:stopped.revision})
  assert.deepEqual(act(resumed,"read").guidanceChanges,panel.guidanceChanges)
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
  assertChanges(panel,[revisionEntry,removal,addition].map(entry=>({...entry,answerIds})))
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

test("resuming a review staged before selection was available can save just one passage", t => {
  const {store,run,begin,act,select,write,read} = setup(t)
  const map = writeMap("",[goals])
  const original = "# Goals\n\nTeam note.\n"
  write("BBQ.md",map)
  write("GOALS.md",original)
  const {session,revision,answers} = act(begin({setup:undefined,questions:[question]}),"yes")
  const answerIds = [answers[0].id]
  const other = {role:"goals",after:"Keep refunds below 2%."}
  const text = original+"\n"+goal.after+"\n\n"+other.after+"\n"
  const staged = store.publish({session,revision,stagedLessons:{
    items:[goal,other].map(entry=>({answerIds,entry})),
    files:[{path:"BBQ.md",before:digest(map),after:digest(map)},
      {path:"GOALS.md",before:digest(original),after:digest(text),text}]
  }})
  const closing = store.publish({session,revision:staged.revision,summary,topics})
  const paused = act(act(closing,"wrap_up"),"stop")
  const resumed = run("resume_interview",{session,revision:paused.revision})
  const panel = act(resumed,"read")
  const cards = assertChanges(panel,[goal,other].map(entry=>({...entry,answerIds})))
  assert.deepEqual(act(panel,"read").guidanceChanges,cards)
  assert.ok(act(select(panel,[cards[1].id]),"confirm").done)
  assert.deepEqual(run("save-lessons "+session),{saved:["GOALS.md"],skipped:1})
  assert.equal(read("GOALS.md"),original+"\n"+other.after+"\n")
  assert.equal(read("BBQ.md"),map)
  assert.deepEqual(store.read(session).savedLessons,[{answerIds,entry:other}])
})

test("a draft staged before an upgrade can finish without writing its old comments", t => {
  const {store,run,begin,act,write,read} = setup(t)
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

const ruleSource = (path, access = "managed") => ({ role:"rules", path, audience:"all", access })
const cursor = ruleSource(".cursor/rules/access.mdc")
const agents = ruleSource("AGENTS.md")
const claude = ruleSource(".claude/rules/access.md", "reference")
const scope = "---\nglobs: src/access/**\nalwaysApply: false\n---"
const denial = "Test denied access on permission changes."
const projectRule = ({path}, after = denial) => ({role:"rules",path,after})

test("project rules are local context without implied access and do not cross a map or a symlink", t => {
  const {file,write,run,begin,act,stage,open} = setup(t)
  mkdirSync(file("shop/.cursor/rules/api"),{recursive:true})
  mkdirSync(file("shop/cart"),{recursive:true})
  write("AGENTS.md","Parent")
  write("shop/BBQ.md","Local guidance")
  write("shop/AGENTS.md","Shop")
  write("shop/cart/CLAUDE.md","Cart")
  write("shop/.cursor/rules/api/access.mdc",scope+"\n"+denial)
  write("shop/.cursor/rules/api/ignored.txt","Not a rule")
  symlinkSync(file("AGENTS.md"),file("shop/.cursor/rules/link.mdc"))
  symlinkSync(file("shop"),file("shop/.claude"),"dir")
  const local = run("project --context",undefined,file("shop/cart"))
  assert.deepEqual(local.sources,[])
  assert.deepEqual(local.context,[
    {path:"BBQ.md",markdown:"Local guidance"},
    {path:".cursor/rules/api/access.mdc",role:"rules",markdown:scope+"\n"+denial},
    {path:"AGENTS.md",role:"rules",markdown:"Shop"},
    {path:"cart/CLAUDE.md",role:"rules",markdown:"Cart"}
  ])
  const {session,revision} = open({project:local.project})
  const review = run("review-setup",{session,revision,current:true,findings:[]},file("shop/cart"))
  assert.deepEqual(review.setupReview.discoveredRules,local.context.slice(1).map(item=>item.path))
  assert.deepEqual(review.setupReview.managed,[])
  const answer = act(begin({setup:undefined,questions:[question]}),"yes")
  assert.throws(()=>stage(answer,projectRule(agents)),/No managed destination/)
})

test("project rules discover supported tools once and keep mapped references out of the candidate list", t => {
  const {file,run,write} = setup(t)
  const paths = ["AGENTS.override.md",".claude/CLAUDE.md","GEMINI.md",".github/copilot-instructions.md",
    ".github/instructions/web.instructions.md",".windsurf/rules/tests.md"]
  for (const dir of [".claude",".github/instructions",".windsurf/rules"]) mkdirSync(file(dir),{recursive:true})
  for (const path of paths) write(path,path)
  write(".github/instructions/draft.md","Unrelated note")
  write("AGENTS.md","x".repeat(100000))
  const reference = ruleSource("GEMINI.md","reference")
  write("BBQ.md",writeMap("",[reference]))
  const {context} = run("project --context",undefined,file(".claude"))
  assert.deepEqual(context.filter(item=>item.role === "rules").map(item=>item.path),
    [...paths.filter(path=>path!==reference.path),"AGENTS.md"].sort())
  assert.deepEqual(context.find(item=>item.path==="AGENTS.md"),{path:"AGENTS.md",role:"rules",readSeparately:true})
  assert.equal(context.filter(item=>item.path===reference.path).length,1)
  const sources = paths.map(path=>ruleSource(path))
  assert.deepEqual(readMap(writeMap("",sources)),sources)
})

test("project rules reach each managed file once and keep read-only text, scope and line endings", t => {
  const {store,file,run,begin,act,review,stage,write,read} = setup(t)
  for (const dir of [".cursor/rules",".claude/rules"]) mkdirSync(file(dir),{recursive:true})
  const original = scope.replaceAll("\n","\r\n")+"\r\n\r\nKeep this.\r\n"
  write(cursor.path,original)
  write(agents.path,"Keep the team note.\n")
  write(claude.path,"Claude only.\n")
  const sources = [agents,cursor,claude]
  const setupReview = review(begin(),{sources,excluded:["GLOSSARY.md"]})
  act(setupReview,"confirm")
  assert.deepEqual(run("save-setup "+setupReview.session).saved,["BBQ.md"])
  assert.deepEqual(readMap(read("BBQ.md")),sources)
  const start = () => act(begin({setup:undefined,questions:[question]}),"yes")
  const answer = start()
  for (const entry of [projectRule(claude),projectRule({path:"CLAUDE.md"}),{role:"rules",after:denial},
    {...rule,path:agents.path},{...projectRule(cursor),before:"alwaysApply: false",after:"alwaysApply: true"}]) {
    assert.throws(()=>stage(answer,entry))
  }
  const items = [projectRule(agents),projectRule(cursor)]
  const {session,revision} = stage(answer,...items)
  const panel = act(store.publish({session,revision,summary,topics}),"wrap_up")
  assertChanges(panel,items.map(entry=>({...entry,answerIds:[answer.answers[0].id]})))
  assert.equal(read(cursor.path),original)
  act(panel,"confirm")
  assert.deepEqual(run("save-lessons "+session).saved,[agents.path,cursor.path])
  assert.equal(read(cursor.path),original+"\r\n"+denial+"\r\n")
  assert.equal(read(agents.path),"Keep the team note.\n\n"+denial+"\n")
  assert.equal(read(claude.path),"Claude only.\n")
  assert.deepEqual(store.read(session).savedLessons.map(item=>item.entry),items)
  assert.equal(stage(start(),...items).lessons,undefined)
  const revise = {...projectRule(agents,"Check both outcomes."),before:denial}
  const remove = {...projectRule(cursor,""),before:denial+"\n"}
  const changed = stage(start(),revise,remove)
  const update = act(store.publish({session:changed.session,revision:changed.revision,summary,topics}),"wrap_up")
  act(update,"confirm")
  run("save-lessons "+changed.session)
  assert.equal(read(agents.path),"Keep the team note.\n\nCheck both outcomes.\n")
  assert.equal(read(cursor.path),original+"\r\n")
})

test("project rules keep separate selections through feedback, rewording, Stop and a confirmed plan", t => {
  const {store,run,begin,act,select,stage,file,write,read} = setup(t)
  const planned = [agents,cursor].map(item=>({...item,pending:true}))
  write("BBQ.md",writeMap("",planned))
  const start = begin({setup:undefined,skill:"bbq-a-plan-document",questions:[question]})
  const entry = projectRule(cursor,scope+"\n"+denial)
  const {session,revision} = stage(act(start,"yes"),entry,projectRule(agents))
  const planPath = "access.md"
  const review = revision => act(store.publish({session,revision,summary,topics,planPath}),"read")
  const preview = act(review(revision),"wrap_up")
  const [first,second] = preview.guidanceChanges
  const feedback = act(select(preview,[second.id]),"feedback",{text:"Check both outcomes."})
  const previous = run("wait_for_answer",{session}).previousGuidance
  assert.deepEqual(previous.map(item=>[item.path,item.selected]),[[cursor.path,false],[agents.path,true]])
  const revised = {...entry,after:scope+"\nTest both outcomes."}
  assert.throws(()=>stage(feedback,revised,projectRule(agents)),/previousId/)
  assert.throws(()=>stage(feedback,{...revised,previousId:second.id}),/previousId/)
  const next = stage(feedback,projectRule(agents),{...revised,previousId:first.id})
  const panel = review(next.revision)
  assert.deepEqual(panel.guidanceChanges.map(item=>[item.id,item.selected]),[[second.id,true],[first.id,false]])
  const stopped = act(panel,"stop")
  const resumed = act(store.resume(stopped),"read")
  assert.deepEqual(resumed.guidanceChanges,panel.guidanceChanges)
  act(resumed,"confirm")
  assert.equal(run("save-plan "+session),planPath)
  assert.deepEqual(run("save-lessons "+session),{saved:[agents.path,"BBQ.md"],skipped:1})
  assert.equal(read(planPath),summary+"\n")
  assert.equal(read(agents.path),denial+"\n")
  assert.equal(existsSync(file(".cursor")),false)
  assert.deepEqual(readMap(read("BBQ.md")),[agents,planned[1]])
})

test("project rules wait for the first checked entry and retain the same scope on partial delivery", t => {
  const {store,file,run,begin,act,select,review,stage,read} = setup(t)
  const rules = [denial,"Exercise both roles."].map(text=>projectRule(cursor,scope+"\n"+text))
  const draft = review(begin(),{sources:[cursor],lessons:rules,excluded:["GLOSSARY.md"]})
  const panel = select(act(draft,"read"),[])
  assert.equal(panel.setupReview.managed[0].pending,true)
  act(panel,"confirm")
  assert.deepEqual(run("save-setup "+draft.session),{saved:["BBQ.md"],skipped:2})
  assert.deepEqual(readMap(read("BBQ.md")),[{...cursor,pending:true}])
  assert.equal(existsSync(file(".cursor")),false)
  const reply = act(begin({setup:undefined,questions:[question]}),"yes")
  assert.throws(()=>stage(reply,projectRule(cursor)),/scope frontmatter/)
  const {session,revision} = stage(reply,...rules)
  const preview = act(store.publish({session,revision,summary,topics}),"wrap_up")
  const [first,second] = preview.guidanceChanges
  act(select(preview,[second.id]),"save_and_stop")
  assert.deepEqual(run("save-lessons "+session),{saved:[cursor.path,"BBQ.md"],skipped:1})
  assert.equal(read(cursor.path),scope+"\n\nExercise both roles.\n")
  const resume = act(store.resume(store.read(session)),"read")
  assert.equal(resume.guidanceChanges[1].saved,true)
  act(select(resume,[first.id]),"confirm")
  assert.deepEqual(run("save-lessons "+session).saved,[cursor.path])
  assert.equal(read(cursor.path),scope+"\n\nExercise both roles.\n\n"+denial+"\n")
  assert.equal(store.read(session).savedLessons.length,2)
})

test("project rules protect external edits, read-only instructions and unsupported destinations", t => {
  const {run,begin,act,review,stage,write,read} = setup(t)
  const current = begin()
  for (const path of ["README.md","other.mdc","../AGENTS.md","a/.git/AGENTS.md","docs/GOALS.md",
    ".cursor/rules/bad.md",".claude/rules/../../outside.md",".bbq/AGENTS.md"]) {
    assert.throws(()=>review(current,{sources:[ruleSource(path)]}),path)
  }
  assert.throws(()=>review(current,{sources:[{...agents,audience:"bbq"}]}),/All agents/)
  write(agents.path,"Original.\n")
  const link = act(begin({questions:[{...question,agentFile:agents.path}]}),"yes")
  assert.throws(()=>review(link,{sources:[{...agents,access:"reference"}],linkAnswer:link.answers[0].id}),/read-only/)
  write("BBQ.md",writeMap("",[agents]))
  const proposal = stage(act(begin({setup:undefined,questions:[question]}),"yes"),projectRule(agents))
  act(proposal,"save_and_stop")
  write(agents.path,"A newer note.\n")
  assert.throws(()=>run("save-lessons "+proposal.session),/AGENTS.md changed/)
  assert.equal(read(agents.path),"A newer note.\n")
})

test("project rules can share an agent file with an independently approved setup instruction", t => {
  const {run,begin,act,select,review,read} = setup(t)
  const answer = act(begin({questions:[{...question,agentFile:agents.path}]}),"yes")
  const draft = review(answer,{
    sources:[agents,glossary],linkAnswer:answer.answers[0].id,
    lessons:[projectRule(agents,"Check GLOSSARY.md before naming an export.")]
  })
  const panel = act(draft,"read")
  assert.deepEqual(panel.setupReview.instruction,{path:agents.path,sentence:instruction})
  const chosen = select(panel,[])
  assert.deepEqual(chosen.setupReview.instruction,panel.setupReview.instruction)
  assert.equal(chosen.setupReview.managed[0].pending,undefined)
  act(chosen,"confirm")
  assert.equal(run("save-setup "+draft.session).skipped,1)
  assert.equal(read(agents.path),instruction+"\n")
  assert.deepEqual(readMap(read("BBQ.md")),[agents,glossary])
})

test("a confirmed plan saves on its own when every project rule is unchecked or declined in setup", t => {
  const {file,run,store,begin,act,select,review,stage,read} = setup(t)
  const draft = review(begin(),{sources:[agents],excluded:[cursor.path,"GLOSSARY.md"]})
  act(draft,"confirm")
  run("save-setup "+draft.session)
  const original = read("BBQ.md")
  const answer = act(begin({setup:undefined,skill:"bbq-a-plan-document",questions:[question]}),"yes")
  assert.throws(()=>stage(answer,projectRule(cursor,scope+"\n"+denial)),/No managed destination/)
  const {session,revision} = stage(answer,projectRule(agents))
  const planPath = "permissions.md"
  const panel = act(store.publish({session,revision,summary,planPath,topics}),"wrap_up")
  act(select(panel,[]),"confirm")
  run("save-plan "+session)
  assert.deepEqual(run("save-lessons "+session),{saved:[],skipped:1})
  assert.equal(read(planPath),summary+"\n")
  assert.equal(read("BBQ.md"),original)
  assert.ok(!existsSync(file(agents.path)) && !existsSync(file(".cursor")))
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

test("a partial delivery retries only checked passages and keeps saved cards locked on resume", t => {
  const {store,run,begin,act,select,stage,file,write,read} = setup(t)
  write("BBQ.md",writeMap("",[goals,principles]))
  write("PRINCIPLES.md",ruleFile)
  write("GOALS.md","# Goals\n\nTeam note.\n\nCount signups.\n\nReach 75%.\n")
  const removal = {role:"goals",before:"Count signups.\n\n",after:""}
  const revise = {role:"goals",before:"Reach 75%.",after:"Reach 80%."}
  const keep = {role:"goals",before:"Team note.\n\n",after:""}
  const later = {role:"goals",after:"Keep refunds below 2%."}
  const start = begin({setup:undefined,skill:"bbq-with-docs",questions:[question]})
  const {session,revision} = stage(act(start,"yes"),removal,revise,goal,correction,keep,later)
  const panel = act(store.publish({session,revision,summary,topics}),"wrap_up")
  const selected = panel.guidanceChanges.slice(0,4).map(change=>change.id)
  const chosen = select(panel,selected)
  const stopped = act(chosen,"save_and_stop")
  assert.ok(stopped.savingGuidance && stopped.stopped && !stopped.done)
  const save = "save-lessons "+session
  // Exit after the first real file replacement, before any delivery receipt is committed.
  write("interrupt.cjs",`
    const fs = require("node:fs"), rename = fs.renameSync
    fs.renameSync = (from,to) => {
      rename(from,to)
      if (to.endsWith("GOALS.md")) process.exit(77)
    }
  `)
  assert.throws(()=>run(save,undefined,file("."),["--require","./interrupt.cjs"]),{status:77})
  const first = "# Goals\n\nTeam note.\n\nReach 80%.\n\n"+goal.after+"\n"
  assert.equal(read("GOALS.md"),first)
  assert.equal(read("PRINCIPLES.md"),ruleFile)
  assert.deepEqual(store.read(session).savedLessons ?? [],[])
  assert.deepEqual(run(save),{saved:["PRINCIPLES.md"],skipped:2})
  assert.deepEqual(run(save),{saved:[]})
  const saved = store.read(session)
  assert.equal(saved.saveLessonsOnStop,undefined)
  const resumed = act(store.resume(saved),"read")
  const cards = chosen.guidanceChanges.map(change=>({...change,saved:change.selected}))
  assert.deepEqual(resumed.guidanceChanges,cards)
  assert.ok(act(resumed,"save_and_stop").conflict)
  assert.ok(select(resumed,[selected[0]]).conflict)
  const next = select(resumed,[cards.at(-1).id])
  assert.deepEqual(next.guidanceChanges.slice(0,4),cards.slice(0,4))
  assert.ok(act(next,"confirm").done)
  write("GOALS.md","New note.\n\n"+first)
  assert.throws(()=>run(save),/changed/)
  assert.deepEqual(run(save+" "+run("project").project.version),{saved:["GOALS.md"],skipped:1})
  assert.equal(read("GOALS.md"),"New note.\n\n"+first+"\n"+later.after+"\n")
  assert.equal(read("PRINCIPLES.md"),ruleFile.replace(correction.before,correction.after))
  assert.deepEqual(store.read(session).savedLessons.map(item=>item.entry.after),[revise.after,goal.after,correction.after,later.after])
})

test("a recheck with nothing left to write keeps the skipped addition available after resume", t => {
  const {store,run,begin,act,select,stage,write,read} = setup(t)
  write("BBQ.md",writeMap("",[goals]))
  write("GOALS.md","# Goals\n")
  const later = {role:"goals",after:"Keep refunds below 2%."}
  const start = begin({setup:undefined,questions:[question]})
  const {session,revision} = stage(act(start,"yes"),goal,later)
  const panel = act(store.publish({session,revision,summary,topics}),"wrap_up")
  const [first,second] = panel.guidanceChanges
  assert.ok(act(select(panel,[first.id]),"save_and_stop").savingGuidance)
  const save = "save-lessons "+session
  const current = "# Goals\n\nTeam note.\n\n"+goal.after+"\n"
  write("GOALS.md",current)
  assert.throws(()=>run(save),/GOALS.md changed/)
  assert.deepEqual(run(save+" "+run("project").project.version),{saved:[],skipped:1})
  assert.equal(read("GOALS.md"),current)
  const resumed = act(store.resume(store.read(session)),"read")
  assert.deepEqual(resumed.guidanceChanges,[{...first,saved:true},{...second,selected:false}])
  assert.ok(act(select(resumed,[second.id]),"confirm").done)
  assert.deepEqual(run(save),{saved:["GOALS.md"]})
  assert.equal(read("GOALS.md"),current+"\n"+later.after+"\n")
  assert.deepEqual(store.read(session).savedLessons.map(item=>item.entry),[goal,later])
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

test("a History correction retains verified decisions and keeps a restaged revision unchecked", t => {
  const {store,run,begin,act,select,write,read} = setup(t)
  write("BBQ.md",writeMap("",[principles]))
  write("PRINCIPLES.md",ruleFile)
  const start = begin({skill:"bbq-a-plan-document",setup:undefined,questions:[
    question, {question:"Who needs an account?",recommendation:correction.after},
    {question:"Should we set a target?",recommendation:"Set a 90% target."}
  ]})
  const {session,revision,answers} = act(act(act(start,"yes"),"yes"),"skip")
  const entry = {role:"principles",before:"Offer guest checkout to shorten payment. "+correction.before,
    after:"Keep guest checkout visible to shorten payment. "+correction.after}
  const first = run("stage-lessons",{session,revision,lessons:[{answerIds:[answers[0].id,answers[1].id],entry}]})
  const draft = run("review_interview",{session,revision:first.revision,summary,planPath:"orders.md",topics})
  const unchecked = select(act(draft,"wrap_up"),[])
  const revised = act(unchecked,"other",{id:answers[0].id,text:"Keep guest checkout visible."})
  const answerIds = [revised.answers[0].id,answers[1].id]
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
  const id = unchecked.guidanceChanges[0].id
  assertChanges(act(review,"read"),[{...entry,answerIds,id,selected:false}])
  assert.equal(read("PRINCIPLES.md"),ruleFile)
  act(select(review,[id]),"confirm")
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
  const stopped = act(act(start,"start_setup"),"stop")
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
