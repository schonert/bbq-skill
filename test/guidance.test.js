import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openStore } from "../src/interview.js"
import { instruction, readMap, writeMap, writeLesson } from "../src/guidance.js"

const cli = join(import.meta.dirname, "../plugin/dist/bbq.cjs")
const principles = { role:"principles", path:"PRINCIPLES.md", audience:"all", access:"managed" }
const goals = { role:"goals", path:"GOALS.md", audience:"all", access:"managed" }
const privateGoals = { ...goals, path:".bbq/docs/GOALS.md", audience:"bbq" }
const rule = { role:"principles", key:"guest", rule:"Offer guest checkout.", reason:"Fewer steps before payment.",
  exception:"Verified buyers.", evidence:[{finding:"Pilot participants skipped registration.",source:"docs/pilot.md"}] }
const goal = { role:"goals", key:"completion", outcome:"More completed orders.", check:"Count paid orders per visitor.", guardrail:"Keep refunds steady." }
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
  const run = (command, input, dir=cwd) => JSON.parse(execFileSync(process.execPath,[cli,...command.split(" ")], {
    cwd:dir, input:JSON.stringify(input), env:{HOME:temp,BBQ_DATA:data}, stdio:"pipe"
  }))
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
  assert.deepEqual(panel.setupReview.managed.map(item=>item.path),["PRINCIPLES.md",".bbq/docs/GOALS.md"])
  assert.equal(panel.setupReview.references[0].path,"GOALS.md")
  assert.doesNotMatch(JSON.stringify(panel),/Team reference|Keep this line|next rollout|bbq:sources/)
  const feedback = act(panel,"feedback",{text:"Leave our agent file alone."})
  assert.equal(feedback.setupReview,undefined)
  const final = review(feedback, {...data,linkAnswer:undefined})
  assert.ok(act(first,"confirm").conflict)
  const confirmed = act(final,"confirm")
  assert.ok(confirmed.done && confirmed.continueAfterSetup)
  assert.deepEqual(store.panel("checkout"),{empty:true})
  assert.equal(confirmed.setupReview,undefined)
  assert.doesNotMatch(JSON.stringify(confirmed),/next rollout/)
  assert.ok(!existsSync(file("PRINCIPLES.md")))
  assert.deepEqual(save(),{ saved:["PRINCIPLES.md","BBQ.md"],pending })
  assert.deepEqual(save(),{saved:[]})
  assert.equal(store.read(start.session).setup.pending,undefined)
  assert.match(read("BBQ.md"),/^Prefer small releases\.\r\n/)
  assert.equal(statSync(file("BBQ.md")).mode & 0o777,0o640)
  assert.equal(read("AGENTS.md"),"Keep this line.\n")
  assert.equal(read("GOALS.md"),"Team reference.\n")
  assert.match(read("PRINCIPLES.md"),/docs\/pilot.md/)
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
    session, revision, current:true, findings:[rule.rule], ...extra
  })
  assert.throws(() => current(begin()), /No local BBQ.md/)
  assert.ok(!existsSync(file("BBQ.md")))
  const sources = [principles,{...goals,access:"reference"}]
  const map = writeMap("Manual instructions.\n",sources)
  const original = writeLesson("",rule)
  write("BBQ.md",map)
  write("PRINCIPLES.md",original)
  write("GOALS.md","Private source text.\n")
  const start = begin()
  assert.throws(() => current(start, {lessons:[rule]}))
  const snapshot = current(start)
  const panel = act(snapshot,"read")
  assert.equal(panel.done,false)
  assert.deepEqual(panel.setupReview.findings,[rule.rule])
  assert.deepEqual(panel.setupReview.managed.map(item => item.path),["PRINCIPLES.md"])
  assert.deepEqual(panel.setupReview.references.map(item => item.path),["GOALS.md"])
  assert.doesNotMatch(JSON.stringify(panel),/Private source text|Manual instructions/)
  assert.ok(act(panel,"confirm").done)
  assert.deepEqual(run("save-setup " + start.session),{saved:[]})
  assert.equal(read("BBQ.md"),map)
  assert.equal(read("PRINCIPLES.md"),original)

  const next = current(begin())
  const feedback = act(next,"feedback",{text:"Change the exception to wholesale orders."})
  const revised = review(feedback,{sources,lessons:[{...rule,exception:"Wholesale orders."}]})
  assert.equal(revised.done,false)
  assert.throws(() => run("save-setup " + next.session), /not been approved/)
  assert.equal(read("PRINCIPLES.md"),original)
  assert.ok(act(revised,"confirm").done)
  assert.deepEqual(run("save-setup " + next.session),{saved:["PRINCIPLES.md"]})
  assert.match(read("PRINCIPLES.md"),/Wholesale orders/)
  assert.equal(read("GOALS.md"),"Private source text.\n")
  assert.equal(read("BBQ.md"),map)
})

test("explicit instruction approval is separate, bound to the displayed filename and never duplicated", t => {
  const {run,begin,act,review,read,file} = setup(t)
  const ask = () => begin({questions:[{...question,agentFile:"CLAUDE.md"}]})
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
      act(proposal,"confirm")
      run("save-setup " + yes.session)
    }
    assert.equal(read("CLAUDE.md"),instruction+"\n")
    assert.equal(existsSync(file("AGENTS.md")),false)
    assert.equal(existsSync(file("GOALS.md")),false)
  }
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

test("plain map sentences preserve the permissions and planned paths of earlier maps", () => {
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
  assert.deepEqual(text.split("\r\n").filter(row => row.startsWith("- ")),[
    "- BBQ manages principles in `PRINCIPLES.md`.",
    "- BBQ only reads goals in `GOALS.md`.",
    "- BBQ will manage goals in `./.bbq/docs/GOALS.md`."
  ])
  assert.deepEqual(readMap(text),sources)
  assert.equal(writeMap(text,readMap(text)),text)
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
  assert.match(read(privateGoals.path),/Keep refunds steady/)
  assert.equal(readMap(read("BBQ.md"))[0].pending,undefined)
  const restart = store.resume(store.read(stopped.session))
  assert.equal(restart.saveLessonsOnStop,undefined)
  assert.equal(restart.savedLessons[0].entry.check,goal.check)
  assert.ok(!act(restart,"read").canSaveLessons)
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
  execFileSync(process.execPath,[cli,"save-plan",session],{cwd:original.project.directory,env:{BBQ_DATA:join(original.project.directory,"../data")}})
  assert.throws(()=>run("save-lessons "+session),/PRINCIPLES.md changed/)
  assert.equal(read("PRINCIPLES.md"),"New team rule")
  assert.equal(read("plan.md"),summary+"\n")
  const retry = version => run("save-lessons "+session+" "+version)
  assert.throws(()=>retry(original.project.version),/latest guidance/)
  assert.deepEqual(retry(run("project").project.version).saved,["PRINCIPLES.md"])
  assert.equal(read("PRINCIPLES.md"),writeLesson("New team rule",rule))
})

test("rechecking a stale version cannot overwrite a concurrent change to the same principle", t => {
  const {run,act,stage,begin,write,read} = setup(t)
  write("BBQ.md",writeMap("",[principles]))
  write("PRINCIPLES.md",writeLesson("",rule))
  const original = begin({skill:"bbq-with-docs",setup:undefined,questions:[question]})
  const staged = stage(act(original,"yes"),{...rule,exception:"Pilot only."})
  act(staged,"save_and_stop")
  const concurrent = writeLesson("",{...rule,exception:"Verified businesses."})
  write("PRINCIPLES.md",concurrent)
  assert.throws(()=>run("save-lessons "+original.session+" "+run("project").project.version),/same lesson/)
  assert.equal(read("PRINCIPLES.md"),concurrent)
})

test("setup retries partial writes without duplicates and never replays changed approvals", t => {
  const {run,begin,act,write,read,review} = setup(t)
  const initial = begin()
  write("BBQ.md","Team instructions.")
  assert.throws(()=>review(initial),/guidance changed/)
  const proposal = review(initial,{recheckedVersion:run("project").project.version,lessons:[rule,goal]})
  act(proposal,"confirm")
  write("PRINCIPLES.md",writeLesson("",rule))
  const save = () => run("save-setup "+proposal.session)
  assert.deepEqual(save().saved,["GOALS.md","BBQ.md"])
  assert.equal(read("PRINCIPLES.md"),writeLesson("",rule))
  assert.match(read("BBQ.md"),/^Team instructions\./)
  assert.deepEqual(save().saved,[])
  assert.ok(review(begin(),{sources:[goals,principles]}).unchangedSetup)
})

test("docs update the existing lesson in place and preserve manual text and permissions", t => {
  const {store,run,stage,begin,act,write,read,file} = setup(t)
  const manual = "Handbook\r\n"
  write("BBQ.md",writeMap("",[principles]))
  write("PRINCIPLES.md",writeLesson(manual,rule))
  const original = begin({skill:"bbq-with-docs",setup:undefined,questions:[question]})
  const {session,revision} = stage(act(original,"yes"),{...rule,exception:"Business pilot only."})
  const draft = store.publish({session,revision,summary:"Pilot exception.",topics})
  const confirmed = act(act(draft,"wrap_up"),"confirm")
  assert.equal(confirmed.done,true)
  assert.deepEqual(run("save-lessons "+session).saved,["PRINCIPLES.md"])
  const current = read("PRINCIPLES.md")
  assert.equal(current.split(rule.rule).length,2)
  assert.equal(current,writeLesson(manual,{...rule,exception:"Business pilot only."}))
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
