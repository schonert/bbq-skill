import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { DatabaseSync } from "node:sqlite"
import { openStore, start, plan, action, review, discuss, agreement, resume, workingStatus } from "../src/interview.js"
import { serve } from "../src/browser.js"

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "bbq-spec-"))
  const store = openStore(dir)
  t.after(() => { store.close(); rmSync(dir, { recursive: true }) })
  return { store, dir }
}
const q = n => ({ question: "Question " + n, recommendation: "Accept " + n, why: "Reason " + n })
const sample = { title: "Booking changes", questions: [1, 2, 3, 4, 5, 6].map(q) }
const dateTopics = ["Time of day", "Holidays", "Backup dates"]
const waitlistTopics = ["Waitlist priority", "When waitlist offers expire", "Leaving the waitlist"]

function wrapUp(store, { session, current }) {
  assert.equal(current.purpose,"closing")
  const opened = store.interact(session,action.parse({kind:"wrap_up",id:current.id}))
  assert.ok(opened.summary)
  assert.equal(opened.done,false)
  return opened
}

test("a BBQ interview can start in an empty folder and saves its session separately", t => {
  const { dir, store } = setup(t)
  const cwd = mkdtempSync(join(dir, "empty-"))
  const cli = join(import.meta.dirname, "../plugin/dist/bbq.cjs")
  const idea = {
    title: "Neighborhood supper club",
    questions: [{ question: "Should the first dinner be a potluck?", recommendation: "Ask each household to bring a dish." }]
  }
  const { session } = JSON.parse(execFileSync(process.execPath, [cli, "start_interview"], {
    cwd, env: { HOME: dir, BBQ_DATA: dir }, input: JSON.stringify(idea)
  }))
  const saved = store.read(session)
  assert.equal(saved.skill, "bbq")
  assert.equal(saved.current.question, idea.questions[0].question)
  assert.deepEqual(readdirSync(cwd), [])
})

test("the BBQ CLI keeps earlier interviews accessible and honors an explicit data directory", t => {
  const home = mkdtempSync(join(tmpdir(), "bbq-home-"))
  t.after(() => rmSync(home, {recursive:true, force:true}))
  const run = (tool, input, env = {}) => JSON.parse(execFileSync(process.execPath, ["plugin/dist/bbq.cjs",tool], {
    env:{HOME:home, ...env}, input:JSON.stringify(input)
  }))
  const db = dir => join(dir,"sessions.sqlite")
  const current = join(home,".local/state/bbq")
  const previous = join(home,".local/state/grill")
  const fresh = join(home,"fresh")
  run("start_interview",sample,{HOME:fresh})
  assert.ok(existsSync(db(join(fresh,".local/state/bbq"))))
  assert.equal(existsSync(join(fresh,".local/state/grill")),false)
  const legacy = openStore(previous)
  const {session} = legacy.create(sample)
  legacy.interact(session,{kind:"stop"})
  legacy.close()
  assert.equal(run("wait_for_answer",{session}).stopped,true)
  assert.equal(existsSync(db(current)),false)
  const created = run("start_interview",sample,{BBQ_DATA:current, GRILL_DATA:previous})
  assert.ok(existsSync(db(current)))
  assert.equal(run("wait_for_answer",{session:created.session}).title,sample.title)
  assert.equal(run("wait_for_answer",{session},{GRILL_DATA:previous}).stopped,true)
})

test("the selected skill survives replanning and Stop, and a different skill cannot resume it", t => {
  const {store,dir} = setup(t)
  assert.equal(store.create(start.parse(sample)).skill,"bbq")
  assert.throws(() => start.parse({...sample,skill:"unknown"}))
  const reopened = openStore(dir)
  t.after(() => reopened.close())
  for (const skill of ["bbq","bbq-a-plan-document","bbq-with-docs"]) {
    const {session,current} = store.create(start.parse({...sample,skill}))
    const pending = store.interact(session,{kind:"other",id:current.id,text:"Use a waitlist"})
    assert.equal(pending.skill,skill)
    const next = store.publish({session,revision:pending.revision,questions:[q(7)]})
    assert.equal(next.skill,skill)
    const {revision} = store.interact(session,{kind:"stop"})
    const wrong = skill === "bbq" ? "bbq-with-docs" : "bbq"
    assert.throws(() => reopened.resume({session,revision,skill:wrong},{sign:"/"}),
      error => error.message.endsWith("\n\n```text\n/" + skill + " resume " + session + "\n```"))
    assert.ok(store.read(session).stopped)
    assert.equal(reopened.resume({session,revision,skill}).skill,skill)
  }
})

test("the panel language belongs to one interview and can change on a valid resume", t => {
  const {store,dir} = setup(t)
  assert.throws(() => start.parse({...sample,language:"unavailable"}))
  const {session,current,revision} = store.create(start.parse({...sample,language:"da"}))
  assert.equal(store.panel("thread",session).language,"da")
  assert.equal(store.publish({session,revision,questions:[]}).language,"da")
  const stopped = store.interact(session,{kind:"stop"})
  assert.equal(stopped.language,"da")
  const reopened = openStore(dir)
  t.after(() => reopened.close())
  const input = {session,revision:stopped.revision}
  assert.throws(() => resume.parse({...input,language:"unavailable"}))
  assert.equal(reopened.resume(resume.parse(input)).language,"da")
  const again = reopened.interact(session,{kind:"stop"})
  assert.ok(reopened.resume({...input,language:"en"}).conflict)
  assert.equal(store.read(session).language,"da")
  const updated = reopened.resume(resume.parse({session,revision:again.revision,language:"en"}))
  assert.deepEqual(updated.current,current)
  assert.equal(store.interact(session,{kind:"read"}).language,"en")
  assert.equal(store.panel("thread").language,"en")
  const fresh = store.create(start.parse(sample))
  assert.deepEqual(store.panel("thread",fresh.session),{session:fresh.session,title:sample.title})
})

test("interviews saved before the skill choice resume with documentation", t => {
  const {store,dir} = setup(t)
  const {session} = store.create(sample)
  const {revision} = store.interact(session,{kind:"stop"})
  const db = new DatabaseSync(join(dir,"sessions.sqlite"))
  db.prepare("UPDATE interviews SET data = json_remove(data, '$.skill') WHERE id = ?").run(session)
  db.close()
  assert.equal(store.interact(session,{kind:"read"}).skill,"bbq-with-docs")
  assert.equal(store.resume({session,revision,skill:"bbq-with-docs"}).skill,"bbq-with-docs")
})

test("five conditional follow-ups advance locally without waiting for the agent", t => {
  const { store } = setup(t)
  const { session } = store.create(start.parse(sample))
  let panel = store.interact(session, {kind:"read"})
  assert.equal(panel.ready, 5)
  assert.equal(panel.upcoming[0],q(2).question)
  assert.ok(!JSON.stringify(panel).includes(q(2).recommendation))
  for (let i = 1; i <= 6; i++) {
    assert.equal(panel.current.question, q(i).question)
    panel = store.interact(session, {kind:"yes", id:panel.current.id})
    assert.equal(panel.answers.at(-1).text, q(i).recommendation)
    assert.equal(panel.ready, Math.max(0, 5 - i))
  }
  assert.equal(panel.current, null)
  assert.equal(store.read(session).answers.length, 6)
})

test("the documentation interview exposes only conditional titles and follows replans after Stop", t => {
  const {store} = setup(t)
  const {session,current,ahead,revision} = store.create(start.parse({...sample,skill:"bbq-with-docs"}))
  const read = () => store.interact(session,{kind:"read"})
  assert.deepEqual(read().upcoming,sample.questions.slice(1).map(card=>card.question))
  const snapshot = JSON.stringify(read())
  for (const card of ahead) {
    for (const detail of [card.id,card.why,card.recommendation]) assert.ok(!snapshot.includes(detail))
  }
  assert.equal(store.interact(session,{kind:"yes",id:ahead[0].id}).conflict,true)
  store.publish({session,revision,questions:[q(7),q(8)]})
  assert.deepEqual(read().upcoming,["Question 7","Question 8"])
  const stopped = store.interact(session,{kind:"stop"})
  assert.equal(stopped.upcoming,undefined)
  store.resume({session,revision:stopped.revision,skill:"bbq-with-docs"})
  assert.deepEqual(read().upcoming,["Question 7","Question 8"])
  const advanced = store.interact(session,{kind:"yes",id:current.id})
  assert.equal(advanced.current.question,"Question 7")
  assert.deepEqual(advanced.upcoming,["Question 8"])
  assert.deepEqual(store.interact(session,{kind:"skip",id:advanced.current.id}).upcoming,[])
})

test("saved interviews with and without the former stack setting resume with the same answers and previews", t => {
  const {store,dir} = setup(t)
  const db = new DatabaseSync(join(dir,"sessions.sqlite"))
  t.after(() => db.close())
  for (const layout of [undefined,"stack"]) {
    const {session,current} = store.create(sample)
    const answered = store.interact(session,{kind:"yes",id:current.id})
    const {revision} = store.interact(session,{kind:"stop"})
    const saved = {...store.read(session),layout}
    db.prepare("UPDATE interviews SET data = ? WHERE id = ?").run(JSON.stringify(saved), session)
    store.resume({session,revision,skill:"bbq"})
    const panel = store.interact(session,{kind:"read"})
    assert.deepEqual(panel.answers,answered.answers)
    assert.deepEqual(panel.current,answered.current)
    assert.deepEqual(panel.upcoming,sample.questions.slice(2).map(card=>card.question))
  }
})

test("an explicit No declines only a yesNo card, suspends its branch and remains editable", t => {
  const {store} = setup(t)
  const ask = {question:"May BBQ update this file?",recommendation:"Yes. Update this file.",yesNo:true}
  const begin = card => store.create(start.parse({title:"Permissions",questions:[card,q(2)]}))
  assert.throws(()=>begin({...ask,checklist:["A","B"]}),/no checklist/)
  assert.throws(()=>begin({...ask,recommendation:"No. Keep it unchanged."}),/affirmative/)
  const negative = begin({question:"Should we replace it?",recommendation:"No. Keep it unchanged."})
  const decline = (session,id) => store.interact(session,action.parse({kind:"no",id,language:"da"}))
  assert.ok(decline(negative.session,negative.current.id).conflict)
  assert.equal(store.interact(negative.session,{kind:"yes",id:negative.current.id}).answers[0].text,negative.current.recommendation)
  const {session,current} = begin(ask)
  const refused = decline(session,current.id)
  assert.equal(refused.answers[0].kind,"no")
  assert.equal(refused.answers[0].text,"Nej")
  assert.equal(refused.current,null)
  assert.equal(store.read(session).discarded[0].question,q(2).question)
  assert.ok(store.interact(session,{kind:"yes",id:current.id}).conflict)
  const follow = store.publish({session,revision:refused.revision,message:"What should BBQ do with this project’s goals?",
    choices:["Make goals accessible for other agents","Keep goals in BBQ","Do not keep track of goals"]})
  assert.ok(decline(session,follow.current.id).conflict)
  const chosen = store.interact(session,{kind:"choice",id:follow.current.id,index:2})
  assert.equal(chosen.answers[1].text,"Do not keep track of goals")
  const edited = store.interact(session,{kind:"yes",id:refused.answers[0].id})
  assert.equal(edited.answers[0].text,ask.recommendation)
  assert.equal(store.read(session).reconsider[0].text,"Do not keep track of goals")
})

test("Other and Skip hold the path until re-evaluated, and a stale plan cannot reopen it", t => {
  const { store } = setup(t)
  for (const kind of ["other", "skip"]) {
    const { session, current, revision } = store.create(sample)
    const panel = store.interact(session, {kind, id:current.id, text:"Artists only"})
    assert.equal(panel.ready, 0)
    assert.equal(panel.current, null)
    assert.equal(panel.discarded, undefined)
    const stale = store.publish({session, revision, questions:[q(99)]})
    assert.equal(stale.conflict, true)
    assert.equal(stale.discarded.length, 5)
    assert.equal(stale.current, null)
    assert.equal(store.interact(session, {kind:"yes", id:current.id}).conflict, true)
    const revised = store.publish({session, revision:stale.revision, questions:[q(7), q(8)]})
    assert.equal(revised.current.question, q(7).question)
    assert.equal(revised.ahead.length, 1)
    assert.equal(revised.discarded, undefined)
  }
})

test("a refill preserves the displayed question and a click uses the latest verified path", t => {
  const { store } = setup(t)
  const {session, current, revision} = store.create(sample)
  const next = store.publish({session, revision, questions:[q(9)]})
  assert.deepEqual(next.current, current)
  const panel = store.interact(session, {kind:"yes", id:current.id})
  assert.equal(panel.current.question, q(9).question)
  assert.equal(store.interact(session, {kind:"yes", id:current.id}).conflict, true)
  assert.equal(store.read(session).answers.length, 1)
  const paused = store.publish({session, revision:panel.revision, questions:[]})
  assert.equal(paused.ahead.length, 0)
  assert.deepEqual(paused.current, panel.current)
})

test("a correction suspends all later answers and restores only decisions rechecked by the agent", t => {
  const { store } = setup(t)
  const {session} = store.create(sample)
  let panel = store.interact(session, { kind:"read" })
  for (let i = 0; i < 3; i++) panel = store.interact(session, {kind:"yes", id:panel.current.id})
  const [first, second, third] = panel.answers
  panel = store.interact(session, {kind:"other", id:first.id, text:"Different"})
  assert.equal(panel.current, null)
  assert.equal(panel.answers.length, 1)
  assert.equal(panel.answers[0].text, "Different")
  assert.deepEqual(store.read(session).reconsider, [second, third])
  assert.equal(store.read(session).discarded[0].question, q(4).question)
  const patch = {session, revision:panel.revision, questions:[q(10)]}
  assert.throws(() => store.publish({...patch,retain:[first.id]}), /Unknown/)
  const revised = store.publish({...patch,retain:[third.id]})
  assert.deepEqual(revised.answers.map(a=>a.text), ["Different", "Accept 3"])
  assert.equal(revised.current.question, q(10).question)
})

test("resending an earlier written answer starts one discussion and holds later decisions for review", async t => {
  const {store} = setup(t)
  const first = {...q(1),context:"Two invitations are still valid."}
  const {session,current} = store.create({...sample,questions:[first]})
  const text = "What if both links worked?"
  const saved = store.interact(session,{kind:"other",id:current.id,text:"Use the newest link."})
  const updated = store.interact(session,{kind:"other",id:saved.answers[0].id,text})
  assert.equal(updated.discussion,undefined)
  assert.deepEqual(updated.answers.map(a=>a.text),[text])
  const next = store.publish({session,revision:updated.revision,questions:[q(2),q(3),q(4)]})
  const later = store.interact(session,{kind:"yes",id:next.current.id})
  const [original,second] = later.answers
  const waiting = store.wait({session,after:later.revision},undefined,1000)
  const resend = {kind:"other",id:original.id,text}
  const pending = store.interact(session,resend)
  const update = await waiting
  assert.deepEqual(pending.discussion,[{question:first.question,context:first.context,reply:text}])
  assert.deepEqual(pending.answers,[])
  assert.equal(pending.current,null)
  assert.equal(pending.ready,0)
  assert.deepEqual(update.discussion,pending.discussion)
  assert.deepEqual(update.reconsider,[second])
  assert.deepEqual(update.discarded.map(item=>item.question),[q(3).question,q(4).question])
  assert.ok(store.interact(session,resend).conflict)
  assert.ok(store.publish({session,revision:later.revision,questions:[q(5)]}).conflict)
  assert.throws(()=>store.publish({session,revision:pending.revision,questions:[q(5)]}),/discussion/i)
  const prompt = store.publish({session,revision:pending.revision,question:"Which links?",choices:["Both","Newest"]})
  const choice = store.interact(session,{kind:"choice",id:prompt.current.id,index:0})
  const reviewed = store.publish({session,revision:choice.revision,retain:[second.id],summary:"Keep both.",
    topics:["When links expire","Replacing a link","Forwarded links"]})
  assert.deepEqual(reviewed.answers.map(a=>a.text),["Both",second.text])
  assert.deepEqual(reviewed.answers[0].discussion,pending.discussion)
})

test("review requires a settled question, accepts feedback, and only explicit confirmation freezes it", t => {
  const {store} = setup(t)
  const {session, current} = store.create({title:"Review",questions:[q(1)]})
  const send = revision => store.publish(review.parse({session,revision,summary:"We agreed.",topics:dateTopics}))
  assert.throws(()=>send(1), /no answer/)
  let panel = store.interact(session, {kind:"yes", id:current.id})
  const first = wrapUp(store,send(panel.revision))
  panel = store.interact(session, {kind:"feedback",revision:first.revision,text:"Check holidays"})
  assert.equal(panel.summary, null)
  assert.equal(panel.feedback.at(-1), "Check holidays")
  const second = send(panel.revision)
  assert.equal(second.summary,"We agreed.")
  assert.equal(second.current,null)
  assert.ok(store.interact(session, {kind:"confirm",revision:first.revision}).conflict)
  panel = store.interact(session, {kind:"confirm",revision:second.revision})
  assert.equal(panel.done, true)
  assert.equal(store.interact(session, {kind:"other",id:panel.answers[0].id,text:"late"}).conflict, true)
  assert.ok(send(panel.revision).conflict)
})

test("Keep going opens a saved discussion and starts another round without recording a decision", async t => {
  const {store,dir} = setup(t)
  const {session,current} = store.create({...sample,skill:"bbq-with-docs"})
  const answer = store.interact(session,{kind:"other",id:current.id,text:"Use a waitlist"})
  const topics = waitlistTopics
  const first = store.publish(review.parse({session,revision:answer.revision,summary:"Use a waitlist.",topics}))
  const more = action.parse({kind:"continue",id:first.current.id})
  const closing = store.interact(session,{kind:"read"})
  assert.equal(closing.current.purpose,"closing")
  assert.equal(closing.summary,null)
  assert.equal(closing.pendingReview,undefined)
  assert.ok(!JSON.stringify(closing).includes(topics[0]))
  for (const invalid of [{kind:"skip"},{kind:"yes"},{kind:"other",text:"Yes"},{kind:"choice",index:0}]) {
    assert.ok(store.interact(session,{...invalid,id:first.current.id}).conflict)
  }
  assert.ok(store.interact(session,{kind:"confirm",revision:first.revision}).conflict)
  assert.ok(store.publish({session,revision:first.revision,questions:[q(7)]}).conflict)
  const chat = store.interact(session,more)
  assert.equal(chat.done,false)
  assert.equal(chat.summary,null)
  assert.equal(chat.current.purpose,"topic")
  assert.deepEqual(chat.current.discussion,[])
  assert.deepEqual(chat.current.choices,topics)
  assert.deepEqual(chat.answers,answer.answers)
  assert.ok(store.interact(session,more).conflict)
  assert.ok(store.interact(session,{kind:"confirm",revision:first.revision}).conflict)
  const id = chat.current.id
  for (const invalid of [{kind:"yes",id},{kind:"skip",id},{kind:"choice",id,index:3},{kind:"back_to_closing",id:current.id}]) {
    assert.ok(store.interact(session,invalid).conflict)
  }
  assert.throws(()=>store.publish({session,revision:chat.revision,questions:[q(7)]}),/discussion/)
  const stopped = store.interact(session,{kind:"stop"})
  const tab = openStore(dir)
  t.after(()=>tab.close())
  const resumed = tab.resume({session,revision:stopped.revision})
  assert.deepEqual(resumed.current,chat.current)
  const back = tab.interact(session,action.parse({kind:"back_to_closing",id}))
  assert.equal(back.current.purpose,"closing")
  assert.equal(back.summary,null)
  assert.equal(back.done,false)
  assert.deepEqual(back.answers,first.answers)
  assert.ok(store.interact(session,more).conflict)
  const again = tab.interact(session,{kind:"continue",id:back.current.id})
  assert.deepEqual(again.current.choices,topics)
  assert.ok(store.interact(session,{kind:"choice",id,index:1}).conflict)
  const waiting = store.wait({session,after:again.revision},undefined,1000)
  tab.interact(session,{kind:"choice",id:again.current.id,index:1})
  const picked = await waiting
  assert.equal(picked.nextTopic,topics[1])
  assert.equal(picked.current,null)
  assert.equal(picked.pendingReview,undefined)
  assert.deepEqual(picked.answers,answer.answers)
  assert.deepEqual(picked.feedback,[])
  assert.throws(()=>store.publish({session,revision:picked.revision,summary:"Use a waitlist."}),/topic/)
  assert.throws(()=>store.publish({session,revision:picked.revision,answerId:answer.answers[0].id,message:"Which?"}),/exploratory/)
  const expiry = {question:"When should a waitlist offer expire?", recommendation:"Expire offers at noon."}
  const next = store.publish({session,revision:picked.revision,questions:[expiry]})
  assert.equal(next.nextTopic,undefined)
  assert.equal(next.current.question,expiry.question)
  const later = tab.interact(session,{kind:"yes",id:next.current.id})
  const extensions = ["Which time zone sets noon","Reminders before noon","Extending the deadline"]
  const updated = store.publish({session,revision:later.revision,summary:expiry.recommendation,topics:extensions})
  const newChat = tab.interact(session,{kind:"continue",id:updated.current.id})
  assert.deepEqual(newChat.current.choices,extensions)
  const last = wrapUp(store,tab.interact(session,{kind:"back_to_closing",id:newChat.current.id}))
  assert.equal(last.summary,"Expire offers at noon.")
  assert.ok(tab.interact(session,{kind:"continue",id:again.current.id}).conflict)
  assert.ok(tab.interact(session,{kind:"confirm",revision:first.revision}).conflict)
  assert.ok(tab.interact(session,{kind:"confirm",revision:last.revision}).done)
})

test("the three follow-ups survive a language change and a typed topic can start a new chat after resume", t => {
  const {store} = setup(t)
  const {session,current} = store.create(sample)
  const skipped = store.interact(session,{kind:"skip",id:current.id})
  const topics = ["Fristen i weekenden","Forlængelse af fristen","Påmindelser før fristen"]
  const closing = store.publish({session,revision:skipped.revision,summary:"Fristen er åben.",topics})
  const chat = store.interact(session,{kind:"continue",id:closing.current.id,language:"da"})
  assert.equal(chat.current.question,"Hvad vil du gerne gå mere i dybden med?")
  assert.deepEqual(chat.current.choices,topics)
  const paused = store.interact(session,{kind:"stop"})
  const changed = store.resume({session,revision:paused.revision,language:"en"})
  assert.equal(changed.current.question,"What would you like to explore further?")
  assert.deepEqual(changed.current.choices,topics)
  const text = "Hvad sker der ved sygdom?"
  const requested = store.interact(session,{kind:"other",id:changed.current.id,text})
  assert.equal(requested.nextTopic,text)
  assert.deepEqual(requested.answers,skipped.answers)
  const stopped = store.interact(session,{kind:"stop"})
  const resumed = store.resume({session,revision:stopped.revision})
  assert.equal(resumed.nextTopic,text)
  const next = store.publish({session,revision:resumed.revision,message:"Hvem er syg?"})
  assert.equal(next.nextTopic,undefined)
  assert.deepEqual(next.current.discussion,[])
  assert.ok(store.interact(session,{kind:"back_to_closing",id:next.current.id}).conflict)
})

test("changing an answer from the closing card invalidates the prepared review", t => {
  const {store} = setup(t)
  const {session,current} = store.create(sample)
  assert.ok(store.interact(session,{kind:"wrap_up",id:current.id}).conflict)
  const answer = store.interact(session,{kind:"skip",id:current.id})
  const closing = store.publish({session,revision:answer.revision,summary:"No date yet.",topics:dateTopics})
  const paused = store.interact(session,{kind:"stop"})
  assert.ok(store.interact(session,{kind:"wrap_up",id:closing.current.id}).conflict)
  const resumed = store.resume({session,revision:paused.revision})
  assert.deepEqual(resumed.current,closing.current)
  const edit = store.interact(session,{kind:"other",id:answer.answers[0].id,text:"Monday"})
  assert.equal(store.read(session).pendingReview,undefined)
  assert.ok(store.interact(session,{kind:"wrap_up",id:closing.current.id}).conflict)
  const updated = wrapUp(store,store.publish({session,revision:edit.revision,summary:"Meet Monday.",topics:dateTopics}))
  assert.equal(updated.summary,"Meet Monday.")
  assert.equal(updated.answers.length,1)
})

test("editing an answer after review feedback can open a discussion without losing the feedback", t => {
  const {store} = setup(t)
  const {session,current} = store.create(sample)
  const first = store.interact(session,{kind:"other",id:current.id,text:"Use a waitlist"})
  const review = wrapUp(store,store.publish({session,revision:first.revision,summary:"Use a waitlist.",topics:waitlistTopics}))
  const feedback = store.interact(session,{kind:"feedback",revision:review.revision,text:"Explain who gets notified."})
  const prompt = {session,revision:feedback.revision,answerId:first.answers[0].id,message:"The first person gets a message."}
  assert.throws(()=>store.publish(prompt),/latest exploratory/)
  const edit = store.interact(session,{kind:"other",id:prompt.answerId,text:"What if two people are waiting?"})
  const chat = store.publish({...prompt,revision:edit.revision,answerId:edit.answers[0].id})
  assert.deepEqual(chat.current.discussion,[{question:current.question,reply:edit.answers[0].text}])
  assert.deepEqual(chat.feedback,feedback.feedback)
  assert.deepEqual(chat.answers,[])
})

test("duplicate tabs, independent sessions and a reopened process stay isolated", async t => {
  const {store,dir} = setup(t)
  const one = store.create(sample), two = store.create(sample)
  const tab = openStore(dir)
  t.after(()=>tab.close())
  store.panel("abc",one.session)
  store.panel("xyz",two.session)
  assert.equal(tab.panel("abc").session,one.session)
  assert.deepEqual(tab.panel("unknown"),{empty:true})
  assert.deepEqual(tab.panel(undefined),{empty:true})
  const different = tab.interact(one.session, {kind:"yes",id:two.current.id})
  assert.ok(different.conflict)
  const waiting = store.wait({session:one.session,after:1}, undefined, 900)
  tab.interact(one.session,{kind:"yes",id:one.current.id})
  tab.interact(one.session,{kind:"yes",id:one.ahead[0].id})
  const update = await waiting
  assert.equal(update.answers.length,2)
  assert.equal(update.current.question,q(3).question)
  assert.equal(store.read(two.session).revision,1)
  assert.deepEqual(await tab.wait({session:one.session,after:3},undefined,10),{revision:3,unchanged:true})
  assert.throws(()=>store.read("missing"),/unavailable/)
})

test("only an open checklist takes extra rows on initial and prepared questions", t => {
  const {store} = setup(t)
  const checklist = ["Set hours", "Publish the page"]
  const checklistAdd = { label:"Add a task", placeholder:"Task name" }
  const card = { ...q(1), checklist, checklistAdd }
  const begin = item => start.parse({ ...sample, questions:[item] })
  assert.throws(() => begin({ ...q(1), checklistAdd }), /only with a checklist/)
  for (const setting of [{}, {label:" "}, {label:"Add\na task"}, {...checklistAdd,placeholder:" "}, {...checklistAdd,placeholder:"a".repeat(101)}]) {
    assert.throws(() => begin({ ...card, checklistAdd:setting }))
  }
  const {session, current, revision} = store.create(begin({ ...q(1), checklist }))
  const extra = {kind:"other", text:"- Invite a client", customCount:1}
  assert.ok(store.interact(session,{ ...extra, id:current.id }).conflict)
  const next = store.publish(plan.parse({session, revision, questions:[card]}))
  const shown = store.interact(session,{kind:"yes", id:next.current.id})
  assert.deepEqual(shown.current.checklistAdd, checklistAdd)
  const id = shown.current.id
  assert.throws(() => action.parse({...extra,id,customCount:-1}))
  assert.ok(store.interact(session,{...extra,id,customCount:2}).conflict)
  const added = store.interact(session,action.parse({...extra,id})).answers.at(-1)
  assert.equal(added.customCount,1)
  assert.deepEqual(added.checklist,checklist)
  const changed = store.interact(session,{kind:"other", id:added.id, text:"- A note"})
  assert.ok(!Object.hasOwn(changed.answers.at(-1),"customCount"))
})

test("reject empty, unbounded and forged submissions", () => {
  assert.throws(()=>start.parse({...sample,questions:[]}))
  assert.throws(()=>start.parse({...sample,questions:sample.questions.concat(q(7))}))
  assert.throws(()=>start.parse({...sample,questions:[{...q(1),recommendation:"  "}]}))
  for (const checklist of [["Web"],["Web"," web "],["Web","Mobile\nApp"],Array.from({length:9},(_,i)=>String(i))]) {
    assert.throws(()=>start.parse({...sample,questions:[{...q(1),checklist}]}))
  }
  const id = "872455e1-9c36-4c41-a231-f6d02df00448"
  const prompt = {session:id,revision:1,question:"Which approach?"}
  assert.ok(discuss.safeParse(prompt).success)
  for (const choices of [["One"],["One","Two"],["One","Two","Three"]]) {
    assert.deepEqual(discuss.parse({...prompt,choices}).choices,choices)
  }
  for (const choices of [[],["Same"," same "],["A"," "],["A","B","C","D"]]) {
    assert.throws(()=>discuss.parse({...prompt,choices}))
  }
  for (const topics of [undefined,[],["One"],["A","B"],["A"," a ","C"],["A"," ","C"],["A","B","C","D"],["A","B".repeat(101),"C"]]) {
    assert.throws(()=>review.parse({session:id,revision:1,summary:"Ready.",topics}))
  }
  assert.throws(()=>action.parse({kind:"continue"}))
  assert.throws(()=>action.parse({kind:"continue",id,topics:["An injected topic"]}))
  assert.throws(()=>action.parse({kind:"choice",id,index:-1}))
  assert.throws(()=>action.parse({kind:"choice",id,index:0,text:"Unlisted"}))
  assert.throws(()=>action.parse({kind:"other",id,text:"   "}))
  assert.throws(()=>action.parse({kind:"other",id,text:"a".repeat(8001)}))
  assert.throws(()=>plan.parse({session:id,revision:0,questions:[{...q(1),id}]}))
  assert.throws(()=>action.parse({kind:"confirm"}))
})

test("short working updates reach another panel without advancing the interview or waking a wait", async t => {
  const {store,dir} = setup(t)
  const agent = openStore(dir)
  t.after(() => agent.close())
  const {session,current} = store.create(sample)
  const read = () => store.interact(session,{kind:"read"})
  const update = (revision,status) => agent.publish(workingStatus.parse({session,revision,status}))
  assert.ok(update(1,"Reading the policy").conflict)
  const answer = store.interact(session,{kind:"other",id:current.id,text:"What if I need to cancel?"})
  const {revision} = answer
  for (const status of ["  ","...","Reading\nanswers","a".repeat(37)]) {
    assert.throws(() => workingStatus.parse({session,revision,status}))
  }
  assert.throws(() => action.parse({kind:"update_status",status:"Reading answers",revision}))
  const waiting = agent.wait({session,after:revision},undefined,10)
  assert.deepEqual(update(revision," Checking the policy… "),{session,revision})
  assert.deepEqual(read(),{...answer,status:"Checking the policy"})
  update(revision,"Comparing 2 options")
  assert.equal(read().status,"Comparing 2 options")
  assert.deepEqual(await waiting,{revision,unchanged:true})

  const reply = agent.publish({session,revision,answerId:answer.answers[0].id,message:"Which day?"})
  assert.equal(reply.revision,revision+1)
  assert.deepEqual(reply.current.discussion,[{question:current.question,reply:answer.answers[0].text}])
  assert.ok(update(revision,"Too late").conflict)
  assert.ok(update(reply.revision,"Still too late").conflict)
  assert.equal(read().status,undefined)
})

test("a working status expires and never follows a pause, a return from review or a discard", t => {
  const {store} = setup(t)
  let now = Date.now()
  t.mock.method(Date,"now",()=>now)
  const {session,current} = store.create(sample)
  const act = (kind,revision) => store.interact(session,{kind,revision})
  const update = revision => store.publish({session,revision,status:"Checking dates"})
  const {revision} = store.interact(session,{kind:"skip",id:current.id})
  update(revision)
  now += 121000
  assert.ok(act("read").idle)
  assert.equal(act("read").status,undefined)
  update(revision)
  assert.equal(act("read").idle,false)
  const pending = act("wrap_now",revision)
  assert.equal(pending.status,undefined)
  update(pending.revision)
  assert.equal(act("read").status,"Checking dates")
  const back = act("back_to_interview",pending.revision)
  assert.equal(back.status,undefined)
  update(back.revision)
  const paused = act("stop")
  assert.ok(update(paused.revision).conflict)
  const resumed = act("resume",paused.revision)
  assert.equal(resumed.status,undefined)
  update(resumed.revision)
  const discarded = act("discard",resumed.revision)
  assert.ok(update(discarded.revision).interviewDiscarded)
  assert.ok(!JSON.stringify(store.read(session)).includes("Checking dates"))
})

test("the first wait recognizes when the native panel hasn't opened and can reconnect", async t => {
  const {store}=setup(t)
  const {session,revision}=store.create(sample)
  store.panel("abc",session)
  assert.deepEqual(await store.wait({session,after:revision}),{revision,unopened:true})
  const panel=store.interact(session,{kind:"read"})
  assert.equal(panel.revision,revision)
  const abort = new AbortController()
  const pending = store.wait({session,after:revision},abort.signal)
  abort.abort()
  await assert.rejects(pending,{name:"AbortError"})
  assert.deepEqual(await store.wait({session,after:revision},undefined,10),{revision,unchanged:true})
})

test("a fresh browser link gives an absent panel time to reconnect after a long break", async t => {
  const {store,dir} = setup(t)
  const db = new DatabaseSync(join(dir,"sessions.sqlite"))
  t.after(()=>db.close())
  for (const stopped of [false,true]) {
    const {session,current} = store.create(sample)
    const panel = store.interact(session,{kind:stopped ? "stop" : "read"})
    db.prepare("UPDATE interviews SET seen = ? WHERE id = ?").run(Date.now()-600000,session)
    if (stopped) store.resume({session,revision:panel.revision})
    else assert.ok((await store.wait({session,after:panel.revision})).disconnected)
    const {revision} = store.read(session)
    const {server} = await serve({store,session,html:"",action})
    t.after(()=>server.close())
    assert.deepEqual(await store.wait({session,after:revision},undefined,10),{revision,unchanged:true})
    const waiting = store.wait({session,after:revision},undefined,1000)
    store.interact(session,{kind:"yes",id:current.id})
    assert.equal((await waiting).answers.length,1)
  }
})

test("reopening a panel during a long wait does not immediately report it as unopened", async t => {
  const {store} = setup(t)
  const {session,revision} = store.create(sample)
  store.interact(session,{kind:"read"})
  let now = Date.now()
  t.mock.method(Date,"now",()=>now)
  const waiting = store.wait({session,after:revision},undefined,5000)
  now += 5000
  store.panel(undefined,session)
  assert.deepEqual(await waiting,{revision,unchanged:true})
})

test("Stop releases the waiter and preserves the current question until an explicit resume", async t => {
  const {store,dir} = setup(t)
  const {session,current} = store.create(sample)
  const active = store.interact(session,{kind:"yes",id:current.id})
  const waiting = store.wait({session,after:active.revision},undefined,1000)
  const tab = openStore(dir)
  t.after(()=>tab.close())
  const stopped = tab.interact(session,action.parse({kind:"stop"}))
  assert.equal(stopped.stopped,true)
  assert.equal(stopped.done,false)
  assert.deepEqual(stopped.answers,active.answers)
  assert.deepEqual(stopped.current,active.current)
  assert.equal(stopped.ready,4)
  assert.equal((await waiting).stopped,true)
  assert.equal((await store.wait({session,after:stopped.revision},undefined,1)).stopped,true)
  assert.ok(store.publish({session,revision:stopped.revision,questions:[q(99)]}).conflict)
  assert.ok(store.interact(session,{kind:"yes",id:active.current.id}).conflict)
  assert.ok(store.resume({session,revision:active.revision}).conflict)
  assert.equal(store.read(session).stopped,true)
  const resumed = store.resume({session,revision:stopped.revision})
  assert.ok(!resumed.stopped)
  assert.deepEqual(resumed.current,active.current)
  assert.equal(resumed.ahead.length,4)
  assert.equal(tab.interact(session,{kind:"yes",id:resumed.current.id}).current.question,q(3).question)
})

test("stopping while replanning or reviewing can never confirm an interview", t => {
  const {store} = setup(t)
  const {session,current} = store.create(sample)
  const pending = store.interact(session,{kind:"other",id:current.id,text:"Use a waitlist"})
  const stopped = store.interact(session,{kind:"stop"})
  assert.equal(stopped.stopped,true)
  assert.equal(stopped.current,null)
  assert.ok(store.publish({session,revision:pending.revision,summary:"Too late"}).conflict)
  const resumed = store.resume({session,revision:stopped.revision})
  assert.equal(resumed.discarded.length,5)
  const review = wrapUp(store,store.publish({session,revision:resumed.revision,summary:"Use a waitlist",topics:waitlistTopics}))
  const paused = store.interact(session,{kind:"stop"})
  assert.equal(paused.summary,review.summary)
  assert.equal(paused.done,false)
  assert.ok(store.interact(session,{kind:"confirm",revision:paused.revision}).conflict)
  const back = store.resume({session,revision:paused.revision})
  assert.ok(store.interact(session,{kind:"confirm",revision:review.revision}).conflict)
  assert.equal(store.interact(session,{kind:"confirm",revision:back.revision}).done,true)
  assert.ok(store.interact(session,{kind:"stop"}).conflict)
})

test("returning before an early plan review restores the queue and rejects the late plan", t => {
  const {store} = setup(t)
  const {session,current,revision} = store.create({...sample,skill:"bbq-a-plan-document"})
  const wrap = revision => store.interact(session,action.parse({kind:"wrap_now",revision}))
  const back = revision => store.interact(session,action.parse({kind:"back_to_interview",revision}))
  assert.ok(wrap(revision).conflict)
  const active = store.interact(session,{kind:"yes",id:current.id})
  const queue = store.read(session).ahead
  assert.ok(wrap(revision).conflict)
  const pending = wrap(active.revision)
  assert.ok(pending.wrapRequested && pending.canReturn)
  assert.equal(pending.current,null)
  assert.equal(pending.returnQuestion,active.current.id)
  assert.deepEqual(pending.upcoming,[])
  assert.equal(pending.wrapReturn,undefined)
  assert.ok(store.publish({session,revision:pending.revision,questions:[q(7)]}).conflict)
  assert.ok(store.interact(session,{kind:"yes",id:active.current.id}).conflict)
  assert.ok(back(active.revision).conflict)
  const returned = back(pending.revision)
  const send = revision => store.publish(review.parse({session,revision,planPath:"booking.md",
    summary:"## Decisions\n\n- Keep the original date.",topics:dateTopics}))
  assert.ok(send(pending.revision).conflict)
  assert.deepEqual(returned.current,active.current)
  assert.deepEqual(store.read(session).ahead,queue)
  const draft = send(wrap(returned.revision).revision)
  assert.equal(draft.planPath,"booking.md")
  assert.equal(draft.current,null)
  assert.ok(!draft.done && !draft.wrapRequested)
  const restored = back(draft.revision)
  assert.equal(restored.planPath,undefined)
  assert.equal(restored.summary,null)
  assert.ok(store.interact(session,{kind:"confirm",revision:draft.revision}).conflict)
  assert.deepEqual(store.interact(session,{kind:"yes",id:restored.current.id}).current,queue[0])
})

test("Wrap up reuses a prepared review and can return to the same topic picker", t => {
  const {store} = setup(t)
  const {session,current} = store.create(sample)
  const answer = store.interact(session,{kind:"other",id:current.id,text:"Use a waitlist"})
  const closing = store.publish({session,revision:answer.revision,summary:"Use a waitlist.",topics:waitlistTopics})
  const topic = store.interact(session,{kind:"continue",id:closing.current.id})
  const opened = store.interact(session,{kind:"wrap_now",revision:topic.revision})
  assert.equal(opened.summary,"Use a waitlist.")
  assert.ok(opened.canReturn && !opened.wrapRequested)
  const back = store.interact(session,{kind:"back_to_interview",revision:opened.revision})
  assert.deepEqual(back.current,topic.current)
  assert.deepEqual(store.read(session).pendingReview,closing.pendingReview)
  const selected = store.interact(session,{kind:"choice",id:back.current.id,index:1})
  assert.equal(selected.nextTopic,waitlistTopics[1])
  assert.deepEqual(selected.answers,answer.answers)
})

test("panel resume requires the current pause and preserves the unfinished discussion behind a review", t => {
  const {store} = setup(t)
  const {session,current} = store.create({title:sample.title,questions:[q(1)]})
  const answer = store.interact(session,{kind:"yes",id:current.id})
  const chat = store.publish({session,revision:answer.revision,message:"Which holidays should we include?"})
  const reply = store.interact(session,{kind:"other",id:chat.current.id,text:"Which dates are available?"})
  const pending = store.interact(session,{kind:"wrap_now",revision:reply.revision})
  const draft = store.publish({session,revision:pending.revision,summary:"Holiday dates are open.",topics:dateTopics})
  const paused = store.interact(session,{kind:"stop"})
  const resume = revision => store.interact(session,action.parse({kind:"resume",revision}))
  assert.ok(resume(draft.revision).conflict)
  const resumed = resume(paused.revision)
  assert.ok(!resumed.stopped && resumed.canReturn)
  assert.equal(resumed.summary,draft.summary)
  assert.ok(resume(resumed.revision).conflict)
  const back = store.interact(session,{kind:"back_to_interview",revision:resumed.revision})
  assert.deepEqual(back.discussion,reply.discussion)
  assert.deepEqual(back.answers,answer.answers)
})

test("discard clears the saved interview and prevents late writes or resume from another process", async t => {
  const {store,dir} = setup(t)
  const existingPlan = {path:"booking.md",markdown:"# Booking\n\nUse the old dates."}
  const {session,current} = store.create(start.parse({...sample,skill:"bbq-a-plan-document",existingPlan,
    project:{directory:dir,version:"v1"}}))
  const answer = store.interact(session,{kind:"yes",id:current.id})
  const staged = store.publish({session,revision:answer.revision,
    stagedLessons:{items:[{answerIds:[answer.answers[0].id],entry:{before:"Old dates",after:"New dates"}}]}})
  const tab = openStore(dir)
  t.after(()=>tab.close())
  const discard = revision => tab.interact(session,action.parse({kind:"discard",revision}))
  assert.ok(discard(answer.revision).conflict)
  assert.deepEqual(store.read(session),staged)
  const waiting = store.wait({session,after:staged.revision},undefined,1000)
  const discarded = discard(staged.revision)
  assert.ok(discarded.interviewDiscarded && discarded.stopped && !discarded.done)
  const saved = await waiting
  assert.ok(saved.interviewDiscarded)
  assert.notEqual(saved.title,sample.title)
  assert.equal(saved.current,null)
  assert.deepEqual(saved.ahead,[])
  assert.deepEqual(saved.answers,[])
  for (const key of ["project","existingPlan","lessons"]) assert.equal(saved[key],undefined)
  const {revision} = discarded
  assert.ok(store.resume({session,revision}).conflict)
  assert.ok(store.resume({session,revision,skill:"bbq"}).interviewDiscarded)
  assert.ok(store.interact(session,{kind:"resume",revision}).conflict)
  assert.ok(store.interact(session,{kind:"yes",id:answer.current.id}).conflict)
  assert.ok(store.publish({session,revision,questions:[q(7)]}).conflict)
  assert.deepEqual(tab.read(session),saved)
})

test("a conversational reply needs no heading and can offer choices immediately", t => {
  const {store} = setup(t)
  const {session,current} = store.create(sample)
  const other = store.interact(session,{kind:"other",id:current.id,text:"What would you suggest?"})
  const input = {session,revision:other.revision,answerId:other.answers[0].id,
    message:"I’d keep the request. You can edit the offer without losing the client’s original wording.",
    choices:["Keep the request","Replace it with a draft"]}
  const offer = store.publish(discuss.parse(input))
  assert.deepEqual(offer.current.choices,input.choices)
  assert.throws(()=>discuss.parse({...input,message:" "}))
  assert.throws(()=>discuss.parse({...input,question:"Redundant?"}))
  assert.throws(()=>discuss.parse({...input,context:"Another paragraph"}))
  const more = store.interact(session,{kind:"other",id:offer.current.id,text:"Yes, but how would editing work?"})
  assert.equal(more.answers.length,0)
  const response = store.publish(discuss.parse({session,revision:more.revision,message:"The artist updates only the offer."}))
  assert.equal(response.current.discussion.at(-1).question,input.message)
  assert.equal(response.current.choices,undefined)
  assert.equal(response.answers.length,0)
})

test("recording a typed agreement requires the latest reply and preserves the conversation, corrections and review", t => {
  const {store} = setup(t)
  const {session,current} = store.create({...sample,skill:"bbq-with-docs"})
  const first = store.interact(session,{kind:"yes",id:current.id})
  const second = store.interact(session,{kind:"yes",id:first.current.id})
  const edited = store.interact(session,{kind:"other",id:first.answers[0].id,text:"What do you suggest?"})
  const decision = "Keep the original request and link the offer to it."
  const record = {session,reply:"OK, I agree.",decision}
  assert.throws(()=>store.publish({...record,revision:edited.revision}),/discussion/i)
  const proposal = store.publish({session,revision:edited.revision,answerId:edited.answers[0].id,message:decision})
  assert.throws(()=>store.publish({...record,revision:proposal.revision}),/discussion/i)
  const typed = store.interact(session,{kind:"other",id:proposal.current.id,text:record.reply})
  assert.equal(typed.answers.length,0)
  const data = {...record,revision:typed.revision}
  assert.throws(()=>agreement.parse({...data,decision:"How should we record it?"}))
  assert.throws(()=>agreement.parse({...data,decision:" "}))
  assert.throws(()=>store.publish({...data,reply:"A different message"}),/latest/i)
  assert.equal(store.read(session).revision,typed.revision)
  const paused = store.interact(session,{kind:"stop"})
  assert.ok(store.publish(data).conflict)
  const resumed = store.resume({session,revision:paused.revision,skill:"bbq-with-docs"})
  const verified = agreement.parse({...data,revision:resumed.revision})
  const saved = store.publish(verified)
  assert.ok(store.publish(verified).conflict)
  assert.equal(saved.answers.length,1)
  assert.equal(saved.answers[0].text,decision)
  assert.equal(saved.answers[0].kind,"agreed")
  assert.deepEqual(saved.answers[0].discussion,typed.discussion)
  assert.deepEqual(saved.reconsider,[second.answers[1]])
  assert.equal(saved.current,null)
  assert.equal(saved.discussion,undefined)
  assert.equal(saved.done,false)
  const reviewed = store.publish({session,revision:saved.revision,retain:[second.answers[1].id],summary:decision,
    topics:["Editing linked offers","Unlinking an offer","Linking multiple offers"]})
  assert.equal(reviewed.answers.length,2)
  assert.equal(reviewed.done,false)
  const reopened = store.interact(session,{kind:"other",id:saved.answers[0].id,text:"Actually, can we revisit that?"})
  assert.equal(reopened.answers.length,0)
  assert.equal(reopened.discussion.at(-1).question,decision)
  assert.equal(reopened.discussion.at(-1).reply,"Actually, can we revisit that?")
  assert.deepEqual(reopened.discussion.slice(0,-1),typed.discussion)
})

test("discussion replies leave the decision open until either offered direction is chosen", async t => {
  const {store} = setup(t)
  for (const index of [0,1]) {
    const {session,current} = store.create(sample)
    const other = store.interact(session,{kind:"other",id:current.id,text:"Could the two concepts be the same?"})
    const first = store.publish({session,revision:other.revision,answerId:other.answers[0].id,question:"Which parts can change?"})
    assert.equal(first.answers.length,0)
    assert.equal(first.current.discussion[0].reply,"Could the two concepts be the same?")
    assert.equal(first.ahead.length,0)
    assert.equal(first.discarded.length,5)
    assert.throws(()=>store.publish({session,revision:first.revision,questions:[q(8)]}),/discussion/i)
    assert.ok(store.interact(session,{kind:"yes",id:first.current.id}).conflict)
    assert.ok(store.interact(session,{kind:"choice",id:first.current.id,index:0}).conflict)
    const waiting = store.wait({session,after:first.revision},undefined,900)
    const reply = store.interact(session,{kind:"other",id:first.current.id,text:"Only the proposed dates"})
    assert.equal((await waiting).discussion.at(-1).reply,"Only the proposed dates")
    assert.equal(reply.current,null)
    assert.throws(()=>store.publish({session,revision:reply.revision,summary:"All set"}),/discussion/i)
    const choices = ["Use a draft","Keep the request"]
    const offered = store.publish({session,revision:reply.revision,question:"Which approach?",choices})
    assert.ok(store.interact(session,{kind:"choice",id:offered.current.id,index:2}).conflict)
    const undecided = store.interact(session,{kind:"other",id:offered.current.id,text:"What about the delivery date?"})
    assert.equal(undecided.answers.length,0)
    assert.equal(undecided.discussion.length,3)
    assert.deepEqual(undecided.discussion.at(-1).choices,choices)
    const final = store.publish({session,revision:undecided.revision,question:"What should we keep?",choices})
    assert.ok(store.interact(session,{kind:"choice",id:offered.current.id,index}).conflict)
    const chosen = store.interact(session,{kind:"choice",id:final.current.id,index})
    assert.equal(chosen.answers.length,1)
    assert.equal(chosen.answers[0].text,choices[index])
    assert.equal(chosen.current,null)
    assert.equal(chosen.ready,0)
    assert.ok(store.publish({session,revision:undecided.revision,questions:[q(9)]}).conflict)
    const next = store.publish({session,revision:chosen.revision,questions:[q(20+index)]})
    assert.equal(next.current.question,q(20+index).question)
    assert.equal(next.discarded,undefined)
    assert.ok(store.interact(session,{kind:"choice",id:next.current.id,index}).conflict)
  }
})

test("discussion survives Stop, resume and a change to the chosen direction", t => {
  const {store,dir} = setup(t)
  const {session,current} = store.create({...sample,skill:"bbq-with-docs",questions:[q(1)]})
  assert.throws(()=>store.publish({session,revision:1,question:"Replace an open card?"}),/displayed/i)
  const yes = store.interact(session,{kind:"yes",id:current.id})
  assert.throws(()=>store.publish({session,revision:yes.revision,answerId:yes.answers[0].id,question:"Change a Yes?"}),/answer/i)
  const chat = store.publish({session,revision:yes.revision,question:"Should we split the job?"})
  assert.equal(chat.answers.length,1)
  assert.ok(store.interact(session,{kind:"skip",id:yes.answers[0].id}).conflict)
  const pending = store.interact(session,{kind:"other",id:chat.current.id,text:"Explain both."})
  const stopped = store.interact(session,{kind:"stop"})
  assert.ok(store.publish({session,revision:stopped.revision,question:"Too late?"}).conflict)
  const tab = openStore(dir)
  t.after(()=>tab.close())
  const resumed = tab.resume({session,revision:stopped.revision,skill:"bbq-with-docs"})
  assert.deepEqual(resumed.discussion,pending.discussion)
  const options = tab.publish({session,revision:resumed.revision,question:"What fits?",choices:["One job","Two jobs"]})
  const choice = tab.interact(session,{kind:"choice",id:options.current.id,index:0})
  const followup = tab.publish({session,revision:choice.revision,questions:[q(3),q(4)]})
  const later = tab.interact(session,{kind:"yes",id:followup.current.id})
  const changed = tab.interact(session,{kind:"choice",id:choice.answers.at(-1).id,index:1})
  assert.equal(changed.answers.at(-1).text,"Two jobs")
  assert.equal(changed.current,null)
  assert.equal(tab.read(session).reconsider[0].id,later.answers.at(-1).id)
  const again = tab.interact(session,{kind:"other",id:changed.answers.at(-1).id,text:"Actually, what about three?"})
  assert.equal(again.answers.length,1)
  assert.equal(again.discussion.length,2)
  const last = tab.publish({session,revision:again.revision,question:"How many?"})
  const skipped = tab.interact(session,{kind:"skip",id:last.current.id})
  assert.equal(skipped.answers.at(-1).kind,"skip")
  const closing = tab.publish({session,revision:skipped.revision,summary:"Unresolved.",
    topics:["Assigning split jobs","Dividing the work","Recombining jobs"]})
  assert.equal(wrapUp(tab,closing).summary,"Unresolved.")
})

test("every plan review needs separate single-line bullets under Decisions", t => {
  const {store} = setup(t)
  const {session,current} = store.create({...sample,skill:"bbq-a-plan-document",questions:[q(1)]})
  const {revision} = store.interact(session,{kind:"skip",id:current.id})
  const draft = {session,revision,planPath:"booking.md",topics:dateTopics}
  const publish = summary => store.publish(review.parse({...draft,summary}))
  for (const summary of [
    "# Plan\n\n## Steps\n\nSend reminders.",
    "## Decisions\n\n### Confirmed\n\n## Steps\n\n- Send reminders.",
    "## Decisions\n\n<!-- TODO -->",
    "## Decisions\n\nSend reminders.",
    "## Decisions\n\n1. Send reminders.",
    "## Decisions\n\n| Confirmed | Open |\n| --- | --- |\n| Only remind the artist. | None |",
    "## Decisions\n\n- Send reminders.\n-",
    "## Decisions\n\n- <!-- TODO -->",
    "## Decisions\n\n- Send reminders\n  to the artist.",
    "## Decisions\n\n- Send reminders.\n  - Do not contact clients.",
    "## Decisions\n\n- Send reminders.\n\n### Ruled out\n\nDo not contact clients.",
    "```md\n## Decisions\n\n- Send reminders.\n```",
    "> ## Decisions\n> - Send reminders."
  ]) {
    assert.throws(() => publish(summary), /## Decisions/)
  }
  assert.equal(store.read(session).revision,revision)
  const open = "# Plan\n\n## Decisions\n\n### Open\n\n- Ask who gets reminders before enabling them."
  const preview = wrapUp(store,publish(open))
  const feedback = store.interact(session,{kind:"feedback",revision:preview.revision,text:"Remind the artist. Do not contact clients during the pilot."})
  draft.revision = feedback.revision
  assert.throws(() => publish("## Decisions\n\nRemind the artist."), /single-line Markdown bullets/)
  assert.equal(store.read(session).planDraft.summary,open)
  const revised = "## Decisions\n\n### Confirmed\n\n- Remind the artist.\n\n### Ruled out\n\n- Do not contact clients during the pilot.\n\n## Steps\n\n1. Check the recipient."
  assert.equal(publish(revised).summary,revised)
})

test("the plan can use a translated Decisions heading independently of the panel language", t => {
  const {store} = setup(t)
  for (const section of ["Beslutninger\n\n- Send kun en påmindelse til kunstneren.", "Décisions (Decisions)\n\n- Prévenir uniquement l’artiste."]) {
    const {session,current} = store.create({...sample,skill:"bbq-a-plan-document",language:"en",questions:[q(1)]})
    const {revision} = store.interact(session,{kind:"yes",id:current.id})
    const summary = "## " + section
    const closing = store.publish({session,revision,summary,planPath:"plan.md",topics:dateTopics})
    assert.equal(wrapUp(store,closing).summary,summary)
  }
})

test("the plan CLI writes only the confirmed revision to a new file in the user's working directory", t => {
  const {store,dir} = setup(t)
  const cwd = mkdtempSync(join(dir,"project-"))
  const skill = "bbq-a-plan-document"
  const {session,current} = store.create(start.parse({ ...sample, skill, questions: [q(1)] }))
  const save = () => execFileSync(process.execPath,[join(import.meta.dirname,"../plugin/dist/bbq.cjs"),"save-plan",session],
    {cwd,env:{BBQ_DATA:dir},encoding:"utf8",stdio:"pipe"})
  const answer = store.interact(session,{kind:"yes",id:current.id})
  const draft = {session,revision:answer.revision,summary:"# First draft\n\n## Decisions\n\n- Use the new gateway.",topics:dateTopics}
  assert.throws(() => store.publish(review.parse(draft)), /planPath/)
  const long = {...draft,summary:draft.summary + "x".repeat(10001)}
  assert.throws(() => review.parse(long))
  assert.equal(review.parse({...long,planPath:"long.md"}).summary,long.summary)
  for (const planPath of ["../out.md","/tmp/plan.md","docs/../../out.md","C:\\out.md","plan.md/../out.md","plan.js"]) {
    assert.throws(() => review.parse({...draft,planPath}))
  }
  const closing = store.publish(review.parse({...draft,planPath:"original.md"}))
  assert.equal(store.interact(session,{kind:"read"}).planPath,undefined)
  const first = wrapUp(store,closing)
  assert.equal(first.planPath,"original.md")
  assert.throws(save,/Confirm the plan/)
  const feedback = store.interact(session,{kind:"feedback",revision:first.revision,text:"Include the retry rule."})
  assert.equal(feedback.planPath,undefined)
  assert.equal(feedback.planDraft,undefined)
  const paused = store.interact(session,{kind:"stop"})
  const revising = store.resume({session,revision:paused.revision,skill})
  assert.deepEqual(revising.planDraft,{summary:draft.summary,planPath:"original.md"})
  assert.equal(revising.summary,null)
  const summary = draft.summary + "\n- Reuse the same key on retry to avoid duplicate charges.\n\n## Retry\n\n```ts\nuseKey(attempt.id)\n```"
  const planPath = "docs/plans/checkout.md"
  const next = store.publish(review.parse({...draft,revision:revising.revision,summary,planPath}))
  assert.equal(next.planDraft,undefined)
  const stopped = store.interact(session,{kind:"stop"})
  assert.throws(save,/Confirm the plan/)
  const resumed = store.resume({session,revision:stopped.revision,skill})
  assert.equal(resumed.planPath,planPath)
  assert.ok(store.interact(session,{kind:"confirm",revision:next.revision}).conflict)
  assert.deepEqual(readdirSync(cwd),[])
  assert.equal(store.interact(session,{kind:"confirm",revision:resumed.revision}).done,true)
  assert.deepEqual(readdirSync(cwd),[])
  symlinkSync(dir,join(cwd,"docs"),"dir")
  assert.throws(save,/Expected a directory/)
  assert.equal(existsSync(join(dir,"plans")),false)
  rmSync(join(cwd,"docs"))
  assert.equal(save().trim(),planPath)
  assert.equal(readFileSync(join(cwd,planPath),"utf8"),summary + "\n")
  writeFileSync(join(cwd,planPath),"Later edits")
  assert.throws(save,/EEXIST/)
  assert.equal(readFileSync(join(cwd,planPath),"utf8"),"Later edits")
  assert.deepEqual(readdirSync(cwd),["docs"])
})

test("only plan interviews accept a plan destination and an abandoned draft never reaches confirmation", t => {
  const {store} = setup(t)
  for (const skill of ["bbq", "bbq-with-docs", "bbq-a-plan-document"]) {
    const {session,current} = store.create({...sample,skill,questions:[q(1)]})
    const {revision} = store.interact(session,{kind:"yes",id:current.id})
    const draft = {session, revision, summary:"## Decisions\n\n- Keep the original date.", planPath:"proposed.md", topics:dateTopics}
    if (skill !== "bbq-a-plan-document") {
      assert.throws(() => store.publish(draft),/planPath/)
      continue
    }
    const closing = store.publish(draft)
    const more = store.interact(session,{kind:"continue",id:closing.current.id})
    const choice = store.interact(session,{kind:"choice",index:0,id:more.current.id})
    assert.equal(choice.planPath,undefined)
    assert.equal(store.read(session).pendingReview,undefined)
    const next = store.publish({session,revision:choice.revision,questions:[q(2)]})
    const final = store.interact(session,{kind:"yes",id:next.current.id})
    const opened = wrapUp(store,store.publish({...draft,revision:final.revision,planPath:"new.md"}))
    const edited = store.interact(session,{kind:"skip",id:opened.answers[0].id})
    assert.equal(edited.planPath,undefined)
    assert.equal(edited.summary,null)
    assert.equal(store.interact(session,{kind:"confirm",revision:opened.revision}).done,false)
  }
})

test("setup offers are local per repository, then optional everywhere, independent of sessions", t => {
  const {store,dir} = setup(t)
  const root = join(dir,"first"), other = join(dir,"second")
  const skill = "bbq-with-docs"
  const first = ["Yes","Not right now","No, don't ask again"]
  assert.deepEqual(store.offer({root,skill}).choices, first)
  assert.throws(()=>store.offer({root,skill,dismiss:"everywhere"}),/repository/)
  store.offer({root,skill,dismiss:"repository"})
  const reopened = openStore(dir)
  t.after(()=>reopened.close())
  assert.deepEqual(reopened.offer({root,skill:"bbq-a-plan-document"}).choices,[])
  assert.deepEqual(reopened.offer({root:other,skill}).choices,
    ["Yes","Not right now","No, don't ask in this folder again","No, never ask again"])
  reopened.offer({root:other,skill,dismiss:"everywhere"})
  assert.deepEqual(store.offer({root:join(dir,"third"),skill}).choices,[])
  assert.deepEqual(setup(t).store.offer({root,skill}).choices,first)
  assert.equal(existsSync(root),false)
})

test("the setup welcome gates all questions, survives refresh and never counts as an answer", async t => {
  const {store,dir} = setup(t)
  const project = {directory:dir,version:"initial"}
  const {session,current,revision} = store.create(start.parse({...sample,project,setup:{}}))
  const act = input => store.interact(session,action.parse(input))
  const welcome = act({kind:"read"})
  assert.ok(welcome.setupWelcome)
  assert.equal(welcome.current,null)
  assert.deepEqual(welcome.upcoming,[])
  assert.equal(welcome.ready,0)
  assert.ok(act({kind:"yes",id:current.id}).conflict)
  assert.ok(act({kind:"setup_later",revision:revision+1}).conflict)
  assert.deepEqual(act({kind:"read"}),welcome)
  const first = act({kind:"start_setup",revision})
  assert.deepEqual(first.current,current)
  assert.equal(first.ready,5)
  assert.deepEqual(first.answers,[])
  assert.equal((await store.wait({session,after:revision})).revision,first.revision)
  assert.ok(act({kind:"setup_later",revision:first.revision}).conflict)
  const stopped = act({kind:"stop"})
  store.resume(stopped)
  const resumed = act({kind:"read"})
  assert.equal(resumed.setupWelcome,undefined)
  assert.deepEqual(resumed.current,current)
  assert.equal(act({kind:"yes",id:current.id}).answers.length,1)
})

test("stopped setup preserves the pending request for the agent alone and requires a structured review", t => {
  const {store,dir} = setup(t)
  const project = {directory:dir,version:"initial"}
  const pending = { skill:"bbq-with-docs", request:"Document the pilot" }
  const input = {...sample,project,setup:{pending},questions:[]}
  assert.throws(()=>start.parse({...input,skill:pending.skill}))
  assert.throws(()=>store.create({...sample,questions:[{...q(1),agentFile:"AGENTS.md"}]}),/separately/)
  const state = store.create(start.parse(input))
  store.interact(state.session,{kind:"start_setup",revision:state.revision})
  const stopped = store.interact(state.session,{kind:"stop"})
  assert.equal(stopped.setup,true)
  assert.equal(stopped.project,undefined)
  const resumed = store.resume(stopped)
  assert.deepEqual(resumed.setup.pending,pending)
  assert.equal(resumed.done,false)
  assert.throws(()=>store.publish({session:resumed.session,revision:resumed.revision,summary:"OK",topics:dateTopics}),/review-setup/)
})

test("an early setup review leaves the pending request paused even when no files would change", t => {
  const {store,dir} = setup(t)
  const pending = { skill:"bbq-with-docs", request:"Document the pilot" }
  const {session,current,revision} = store.create({...sample,project:{directory:dir,version:"v1"},setup:{pending}})
  store.interact(session,{kind:"start_setup",revision})
  const active = store.interact(session,{kind:"yes",id:current.id})
  const request = store.interact(session,{kind:"wrap_now",revision:active.revision})
  const review = store.publish({session,revision:request.revision,summary:"No changes yet.",
    setupReview:{findings:[],managed:[],references:[],excluded:[]}})
  assert.ok(!review.done && !review.unchangedSetup)
  const back = store.interact(session,{kind:"back_to_interview",revision:review.revision})
  assert.deepEqual(back.current,active.current)
  assert.equal(back.setupReview,undefined)
  assert.deepEqual(store.read(session).setup.pending,pending)
})

test("lesson eligibility survives ordinary queue updates and expires on feedback and edits", t => {
  const {store,dir} = setup(t)
  const initial = store.create({...sample,questions:[q(1)],skill:"bbq-with-docs",project:{directory:dir,version:"v1"}})
  const {session,current} = initial
  const answer = store.interact(session,{kind:"yes",id:current.id})
  const staged = store.publish({session,revision:answer.revision,stagedLessons:{items:[{answerIds:[answer.answers[0].id]}]}})
  const draft = store.publish({session,revision:staged.revision,summary:"Pilot",topics:dateTopics})
  const opened = wrapUp(store,draft)
  assert.ok(opened.canSaveLessons)
  assert.equal(opened.lessons,undefined)
  const feedback = store.interact(session,{kind:"feedback",revision:opened.revision,text:"Different direction."})
  assert.ok(!feedback.canSaveLessons)
  assert.ok(store.interact(session,{kind:"save_and_stop",revision:feedback.revision}).conflict)
  assert.equal(store.read(session).lessons,undefined)
})
