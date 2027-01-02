import test from "node:test"
import assert from "node:assert/strict"
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { execFile, execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { promisify } from "node:util"
import { chromium, webkit } from "playwright"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { openStore, action } from "../src/interview.js"
import { instruction } from "../src/guidance.js"
import { serve } from "../src/browser.js"
import { identify, identifyShell } from "../src/host.js"
import pkg from "../plugin/plugin.json" with { type: "json" }

const browserType = { chromium, webkit }[process.env.BBQ_BROWSER ?? "chromium"]
assert.ok(browserType?.launch, "Use chromium or webkit for BBQ_BROWSER")
const dist = resolve(process.env.BBQ_PACKAGE || "plugin", "dist")
const html = readFileSync(join(dist, "panel.html"), "utf8")
const sample = {
  title:"Booking changes",
  questions:[
    {question:"Should clients be able to cancel after paying a deposit?", recommendation:"Let clients cancel online. Keep the deposit if they cancel less than 48 hours before the appointment.", why:"Short notice makes it harder for the artist to fill the slot. Giving clients a clear deadline helps them decide sooner."},
    {question:"Should the studio receive a cancellation alert?",recommendation:"Notify the assigned artist immediately."},
    {question:"Should a cancelled slot reopen automatically?",recommendation:"Let the artist decide."},
    {question:"Should clients see a refund estimate?",recommendation:"Show the amount before cancellation."},
    {question:"Should clients receive a receipt?",recommendation:"Send one by email."},
    {question:"Can the artist waive the fee?",recommendation:"Allow a waiver with an explanation."}
  ]
}
const followUp = {question:"How should clients request a change?", recommendation:"Let them message the studio."}
const changeTopics = ["Who reads change requests","How soon the studio replies","Withdrawing a request"]
const cancellationTopics = ["Late cancellations","Exceptions to the deadline","Cancellation reminders"]

async function setup(t, locale="en-US", colorScheme="light", options={}) {
  const browser = await browserType.launch()
  t.after(() => browser.close())
  const dir = mkdtempSync(join(tmpdir(), "bbq-panel-"))
  t.after(() => rmSync(dir, {recursive:true,force:true}))
  const page = await browser.newPage({viewport:{width:520,height:810}, locale,colorScheme, ...options})
  const errors = []
  page.on("pageerror", err => errors.push(err.message))
  page.setDefaultTimeout(7500)
  t.after(() => assert.deepEqual(errors, []))
  return {page,dir}
}

async function connectClient(t, dir, name = "bbq-test") {
  const client = new Client({ name, version: "1.0.0" })
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [join(dist, "bbq.cjs")], env: { BBQ_DATA: dir }
  }))
  return client
}

// Wait for layout and finite transitions, ignoring the looping thinking dots.
async function waitForLayout(view) {
  await view.locator(".paper").evaluate(async () => {
    await document.fonts.ready
    await Promise.allSettled(document.getAnimations()
      .filter(animation => animation.effect.getTiming().iterations !== Infinity)
      .map(animation => animation.finished))
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

async function continueLater(view, language = "en") {
  const danish = language === "da"
  await view.getByRole("button",{name:"Stop",exact:true}).click()
  await view.getByRole("dialog").getByRole("button",{name:danish ? "Fortsæt senere" : "Continue later",exact:true}).click()
  await view.getByRole("heading",{name:danish ? "Fremskridt gemt" : "Progress saved"}).waitFor()
}

async function screenshot(page, name) {
  if (!process.env.BBQ_SHOTS) return
  const panel = page.frames().at(-1)
  await waitForLayout(panel)
  const bounds = await panel.locator(".interview").boundingBox()
  const {width,height} = page.viewportSize()
  await page.screenshot({
    path:join(process.env.BBQ_SHOTS,name + ".png"),
    clip:{x:0,y:0,width,height:bounds.y < 0 ? height : Math.min(height,Math.ceil(bounds.y * 2 + bounds.height))}
  })
}

async function appHost(page, client, shown) {
  const resource = await client.readResource({uri:`ui://bbq/${pkg.version}/interview.html`})
  assert.equal(resource.contents[0].mimeType, "text/html;profile=mcp-app")
  assert.equal(resource.contents[0].text, html)
  // Give the outer host the same mobile viewport as the embedded app.
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1">')
  const calls = []
  await page.exposeFunction("panelTool", async params => {
    calls.push(params.name)
    return client.callTool(params)
  })
  await page.evaluate(({html,shown}) => {
    const frame = document.createElement("iframe")
    frame.setAttribute("sandbox","allow-scripts")
    frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0"
    addEventListener("message",async ({source,data})=>{
      if (source !== frame.contentWindow) return
      const send = msg => source.postMessage({jsonrpc:"2.0", ...msg},"*")
      if (data.method === "ui/initialize") send({id:data.id,result:{
        protocolVersion:data.params.protocolVersion, hostInfo:{name:"Desktop Test",version:"26.1201.1222"},
        hostCapabilities:{serverTools:{}},hostContext:{theme:"light",locale:navigator.language,displayMode:"fullscreen"}
      }})
      if (data.method === "ui/notifications/initialized") send({method:"ui/notifications/tool-result",params:shown})
      if (data.method === "ui/notifications/request-teardown") frame.dataset.closeRequested = "true"
      if (data.method === "tools/call") send({id:data.id,result:await window.panelTool(data.params)})
    })
    document.body.append(frame)
    frame.srcdoc = html
  },{html:resource.contents[0].text,shown})
  const show = params => page.evaluate(params => document.querySelector("iframe").contentWindow.postMessage({
    jsonrpc:"2.0",method:"ui/notifications/tool-result",params
  },"*"),params)
  return {frame:page.frameLocator("iframe"),calls,show}
}

test("the empty panel offers all five skills and a paused panel copies only its own resume command", async t => {
  for (const [locale,skill] of [["en-US","bbq"],["en-US","bbq-a-plan-document"],["da-DK","bbq-with-docs"]]) {
    const {page} = await setup(t,locale)
    const client = {
      readResource: async () => ({contents:[{mimeType:"text/html;profile=mcp-app",text:html}]}),
      callTool: async () => ({structuredContent:{session:"paused",skill,title:sample.title,answers:[],idle:true,host:identify({name:"codex"})}})
    }
    const {frame,show} = await appHost(page,client,{structuredContent:{empty:true,host:identify({name:"codex"})}})
    await frame.getByText("$bbq-with-docs").waitFor()
    assert.ok(await frame.getByText("$bbq-a-plan-document").isVisible())
    assert.ok(await frame.getByText("$bbq-setup").isVisible())
    assert.ok(await frame.getByText("$bbq-review").isVisible())
    assert.ok(await frame.getByText(/\$bbq\s/).isVisible())
    assert.equal(await frame.locator("html").getAttribute("lang"),locale.slice(0,2))
    await show({structuredContent:{session:"paused"}})
    const notice = frame.getByRole("alert")
    const command = "$" + skill + " resume paused"
    assert.equal(await notice.locator("pre code").textContent(),command)
    assert.deepEqual((await notice.innerText()).match(/\$[\w-]+/g),["$"+skill])
    await notice.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.copied=text}}}))
    await notice.getByRole("button",{name:locale === "da-DK" ? "Kopiér kommandoen til at genoptage interviewet" : "Copy resume command"}).click()
    assert.equal(await notice.evaluate(()=>window.copied),command)
  }
})

test("a reused panel switches from a saved language to the host default for a fresh interview", async t => {
  const {page,dir} = await setup(t)
  const client = await connectClient(t, dir, "codex")
  const start = async data => {
    const {session} = (await client.callTool({name:"start_interview",arguments:data})).structuredContent
    return client.callTool({name:"show_interview",arguments:{session}})
  }
  const first = await start({...sample,language:"da"})
  assert.equal(first.structuredContent.language,"da")
  const {frame,show} = await appHost(page,client,first)
  await frame.getByRole("button",{name:"Acceptér",exact:true}).waitFor()
  assert.equal(await frame.locator("html").getAttribute("lang"),"da")
  await continueLater(frame,"da")
  assert.equal(await frame.locator("pre code").textContent(),"$bbq resume " + first.structuredContent.session)
  const next = await start({title:"New \u00b7 project",questions:[followUp,sample.questions[0]]})
  assert.equal(next.structuredContent.title,"New project")
  await show(next)
  await frame.getByRole("heading",{name:followUp.question}).waitFor()
  assert.equal(await frame.locator("html").getAttribute("lang"),"en")
  assert.ok(await frame.getByRole("button",{name:"Accept",exact:true}).isVisible())
  assert.equal(await frame.locator("head title").textContent(),"New project")
  assert.equal(await frame.locator("#title").textContent(),"New project")
  const input = frame.getByRole("textbox")
  await input.fill("Keep my draft")
  await show(next)
  await input.press("Enter")
  await frame.getByText("Keep my draft",{exact:true}).waitFor()
  await show(await client.callTool({name:"show_interview",arguments:{}}))
  await frame.getByText("$bbq-with-docs").waitFor()
  assert.equal(await frame.locator("#title").innerText(),"BBQ")
  assert.equal(await frame.getByRole("button").count(),0)
  assert.equal(await frame.locator("#announcement").textContent(),"")
})

test("late reads and answers from a previous interview cannot replace the active panel", {timeout:20000}, async t => {
  const {page,dir} = await setup(t)
  const store = openStore(dir)
  t.after(()=>store.close())
  const first = store.create(sample)
  const second = store.create({title:"Another interview",questions:[followUp]})
  const shown = ({session}) => ({structuredContent:{session}})
  const delayed = new Map()
  function delayNext({session}) {
    const started = Promise.withResolvers(), release = Promise.withResolvers()
    delayed.set(session,{started,release})
    return {started:started.promise,release:release.resolve}
  }
  const client = {
    readResource: async () => ({contents:[{mimeType:"text/html;profile=mcp-app",text:html}]}),
    callTool: async ({arguments:args}) => {
      const state = store.interact(args.session,args.action ?? {kind:"read"})
      const hold = delayed.get(args.session)
      if (hold) {
        delayed.delete(args.session)
        hold.started.resolve()
        await hold.release.promise
      }
      return {structuredContent:state}
    }
  }
  const {frame,show} = await appHost(page,client,shown(first))
  await frame.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  // Wait for the delayed response to reach the iframe before checking the live UI.
  await frame.locator("body").evaluate(body=>addEventListener("message",({data})=>{
    if (data.result?.structuredContent) body.dataset.received = data.result.structuredContent.session
  }))
  const answer = delayNext(first)
  await frame.getByRole("button",{name:"Accept",exact:true}).click()
  await answer.started
  await show(shown(second))
  await frame.getByRole("heading",{name:followUp.question}).waitFor()
  assert.ok(await frame.getByRole("button",{name:"Stop",exact:true}).isEnabled())
  answer.release()
  await frame.locator(`body[data-received="${first.session}"]`).waitFor()
  assert.ok(await frame.getByRole("heading",{name:followUp.question}).isVisible())

  const read = delayNext(second)
  await frame.locator("body").evaluate(()=>window.dispatchEvent(new Event("online")))
  await read.started
  await show({structuredContent:{empty:true}})
  await frame.getByText("bbq-with-docs").waitFor()
  read.release()
  await frame.locator(`body[data-received="${second.session}"]`).waitFor()
  assert.equal(await frame.getByRole("button").count(),0)
  assert.equal(await frame.locator(".neighbor").count(),0)
  assert.ok(await frame.getByText("bbq-with-docs").isVisible())
})

test("MCP Apps panel delivers rapid clicks, waits for a new plan after Other, then reviews and confirms", async t => {
  const {page,dir}=await setup(t)
  const client = await connectClient(t, dir)
  assert.equal(client.getServerVersion().name,"bbq")
  const {tools}=await client.listTools()
  const show = tools.find(t=>t.name==="show_interview")
  assert.equal(show.title,"BBQ")
  assert.equal(show._meta.ui.resourceUri,`ui://bbq/${client.getServerVersion().version}/interview.html`)
  assert.equal(show._meta["openai/ui"].entrypoints[0].type,"thread")
  for (const name of ["read_panel","interview_panel"]) {
    assert.deepEqual(tools.find(t=>t.name===name)._meta.ui.visibility,["app"])
  }
  const call = async (name,args)=>{
    const reply=await client.callTool({name,arguments:args})
    assert.ok(!reply.isError,JSON.stringify(reply.content).slice(0,500))
    return reply.structuredContent
  }
  const context = "A client paid a deposit for an appointment next month."
  const {session}=await call("start_interview",{...sample,skill:"bbq",questions:[{...sample.questions[0],context},...sample.questions.slice(1)]})
  const shown=await client.callTool({name:"show_interview",arguments:{session}})
  const {frame,calls,show:reopen}=await appHost(page,client,shown)
  await frame.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  assert.equal(await frame.locator("head title").textContent(),sample.title)
  assert.ok(await frame.getByText(context,{exact:true}).isVisible())
  await screenshot(page,"panel")
  assert.equal(await frame.getByText("5 prepared").count(),1)
  assert.ok(await frame.getByText("Question 1",{exact:true}).isVisible())
  assert.equal(await frame.getByRole("progressbar").count(),0)
  assert.equal(await frame.getByRole("group",{name:"Recommendation"}).locator("svg").count(),0)
  assert.ok(await frame.getByText(sample.questions[0].recommendation).isVisible())
  assert.ok(await frame.getByText(sample.questions[0].why).isVisible())
  const description = sample.questions[0].recommendation + " " + sample.questions[0].why
  assert.ok(await frame.getByRole("button",{name:"Accept",description,exact:true}).isVisible())
  assert.equal(await frame.locator("summary").count(),0)
  const waiting=call("wait_for_answer",{session,after:1})
  await frame.getByRole("button",{name:"Accept",exact:true}).click()
  await frame.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  assert.ok(await frame.getByText("Question 2",{exact:true}).isVisible())
  assert.ok(await frame.getByText("4 prepared").isVisible())
  assert.ok(await frame.getByText(sample.questions[1].recommendation).isVisible())
  assert.equal(await frame.getByText(sample.questions[0].why).count(),0)
  await screenshot(page,"second")
  const answer=await waiting
  assert.equal(answer.skill,"bbq")
  assert.equal(answer.answers[0].text,sample.questions[0].recommendation)
  assert.equal(answer.answers[0].context,context)
  const input = frame.getByRole("textbox")
  await page.keyboard.press("ArrowUp")
  assert.ok(await input.evaluate(el => document.activeElement === el))
  await page.keyboard.insertText("Only the artist should receive it")
  await input.press("Enter")
  await frame.getByRole("status").filter({hasText:"Checking what still applies…"}).waitFor()
  assert.equal(await frame.getByRole("heading",{name:sample.questions[2].question}).count(),0)
  const pending = await call("wait_for_answer",{session,after:answer.revision})
  assert.equal(pending.current,null)
  assert.equal(pending.answers[1].text,"Only the artist should receive it")
  const updated=await call("plan_questions",{session,revision:pending.revision,questions:[followUp]})
  await frame.getByRole("heading",{name:followUp.question}).waitFor()
  await frame.getByRole("button",{name:"Accept",exact:true}).click()
  const revised=await call("wait_for_answer",{session,after:updated.revision})
  assert.equal(revised.answers.at(-1).text,followUp.recommendation)
  const closing = await call("review_interview",{session,revision:revised.revision,summary:"Clients can message the studio.",topics:changeTopics})
  await frame.getByRole("button",{name:"Wrap up"}).click()
  const review = await call("wait_for_answer",{session,after:closing.revision})
  await frame.getByRole("heading",{name:"Review your decisions"}).waitFor()
  await screenshot(page,"review")
  const feedback = frame.getByPlaceholder("Request a change…")
  await feedback.fill("Check the cancellation window.")
  const finishing = call("wait_for_answer",{session,after:review.revision})
  const stop = frame.getByRole("button",{name:"Stop",exact:true})
  await stop.click()
  const options = frame.getByRole("dialog",{name:"Choose how to stop"})
  await options.waitFor()
  assert.equal(await options.getByRole("button",{name:"Wrap up"}).count(),0)
  await options.getByRole("button",{name:"Continue later"}).click()
  await frame.getByRole("heading",{name:"Progress saved"}).waitFor()
  const stopped = await finishing
  assert.equal(stopped.stopped,true)
  assert.equal(stopped.done,false)
  assert.equal(await frame.getByRole("button",{name:"Confirm decisions"}).count(),0)
  const mismatch = await client.callTool({name:"resume_interview",arguments:{session,revision:stopped.revision,skill:"bbq-with-docs"}})
  assert.equal(mismatch.isError,true)
  const resumed = await call("resume_interview",{session,revision:stopped.revision,skill:"bbq"})
  assert.equal(resumed.skill,"bbq")
  const reopened = await client.callTool({name:"show_interview",arguments:{session}})
  await reopen(reopened)
  await frame.getByRole("heading",{name:"Review your decisions"}).waitFor()
  assert.equal(await feedback.inputValue(),"Check the cancellation window.")
  await feedback.fill("")
  await frame.getByText("Confirm decisions").click()
  await frame.getByRole("heading",{name:"Decisions confirmed"}).waitFor()
  assert.equal(await stop.count(),0)
  assert.equal((await call("wait_for_answer",{session,after:resumed.revision})).done,true)
  assert.deepEqual([...new Set(calls)].sort(),["interview_panel","read_panel"])
})

test("the embedded stack browses past and conditional titles without submitting or losing a draft", async t => {
  const {page,dir} = await setup(t)
  const client = await connectClient(t, dir)
  const start = (await client.listTools()).tools.find(tool=>tool.name==="start_interview")
  assert.ok(!("layout" in start.inputSchema.properties))
  const started = await client.callTool({name:"start_interview",arguments:sample})
  assert.ok(!started.isError)
  const {session} = started.structuredContent
  const shown = await client.callTool({name:"show_interview",arguments:{session}})
  const {frame,calls} = await appHost(page,client,shown)
  const heading = index => frame.getByRole("heading",{name:sample.questions[index].question,exact:true})
  const row = index => frame.getByRole("button").filter({hasText:sample.questions[index].question})
  const input = frame.getByRole("textbox")
  const previous = frame.getByRole("button",{name:"Previous",exact:true})
  await heading(0).waitFor()
  assert.equal(await previous.count(),0)
  assert.equal(await frame.locator(".neighbor:visible").count(),1)
  await frame.getByRole("button",{name:"Accept",exact:true}).click()
  await heading(1).waitFor()
  assert.ok(await row(0).getByText("Accepted").isVisible())
  assert.ok(await row(2).getByText("If you accept").isVisible())
  await input.fill("Only after approval")
  assert.ok(await previous.isVisible())
  await input.press("ArrowLeft")
  assert.ok(await heading(1).isVisible())
  assert.equal(await previous.getAttribute("aria-keyshortcuts"),"ArrowLeft")
  await previous.click()
  await heading(0).waitFor()
  await frame.getByRole("button",{name:"Cancel",exact:true}).click()
  await heading(1).waitFor()
  assert.equal(await input.inputValue(),"Only after approval")
  await page.keyboard.press("ArrowLeft")
  assert.ok(await heading(0).isVisible())
  await page.keyboard.down("ArrowRight")
  assert.ok(await heading(1).isVisible())
  await page.keyboard.down("ArrowRight")
  await page.keyboard.up("ArrowRight")
  assert.equal(await input.inputValue(),"Only after approval")
  await row(2).click()
  await heading(2).waitFor()
  assert.equal(await frame.getByText(sample.questions[2].recommendation).count(),0)
  assert.equal(await input.count(),0)
  await row(3).click()
  await heading(3).waitFor()
  await page.keyboard.press("ArrowLeft")
  assert.ok(await heading(2).isVisible())
  await page.keyboard.press("ArrowRight")
  assert.ok(await heading(3).isVisible())
  await page.keyboard.press("Enter")
  await page.keyboard.press("Escape")
  await heading(1).waitFor()
  await row(0).click()
  await heading(0).waitFor()
  await frame.getByRole("button",{name:"Cancel",exact:true}).click()
  await heading(1).waitFor()
  assert.equal(await input.inputValue(),"Only after approval")
  assert.equal(calls.filter(name=>name==="interview_panel").length,1)
  await input.press("Enter")
  await frame.getByText("Only after approval",{exact:true}).waitFor()
  assert.equal(await frame.locator(".neighbor").count(),0)
  const saved = await client.callTool({name:"wait_for_answer",arguments:{session}})
  assert.deepEqual(saved.structuredContent.answers.map(item=>item.kind),["yes","other"])
})

async function browserTab(t, dir, data) {
  const store=openStore(dir)
  const {session}=store.create(data,identify({name:"codex"}))
  const {url,server}=await serve({store,session,html,action})
  t.after(()=>{server.close();store.close()})
  assert.equal(server.address().address,"127.0.0.1")
  assert.equal(new URL(url).hostname,"127.0.0.1")
  return {url,store,session}
}

const phone = {isMobile:true,hasTouch:true,viewport:{width:375,height:720},reducedMotion:"reduce"}

// Simulate the keyboard changing only the visible area, leaving the layout viewport intact.
async function setVisualViewport(page, values, event = "resize") {
  await page.evaluate(({values,event}) => {
    for (const [key,value] of Object.entries(values)) {
      if (value === null) delete visualViewport[key]
      else Object.defineProperty(visualViewport,key,{value,configurable:true})
    }
    visualViewport.dispatchEvent(new Event(event))
  },{values,event})
}

test("a reused phone forwarding port stays on loopback and requires a fresh link", async t => {
  const {dir,page} = await setup(t,"en-US","light",phone)
  const store = openStore(dir)
  t.after(()=>store.close())
  const {session} = store.create(sample)
  const first = await serve({store,session,html,action})
  const {port} = first.server.address()
  await new Promise(resolve=>first.server.close(resolve))
  const {server,url} = await serve({store,session,html,action,port})
  t.after(()=>server.close())
  assert.equal(server.address().address,"127.0.0.1")
  assert.equal(server.address().port,port)
  await page.goto(first.url)
  await page.getByRole("alert").waitFor()
  assert.equal(await page.getByRole("textbox").count(),0)
  await page.goto(url)
  await page.getByRole("heading",{name:sample.questions[0].question}).waitFor()
})

test("reloading a phone link picks up a rebuilt panel for the same interview", async t => {
  const {dir,page} = await setup(t,"en-US","dark",phone)
  const store = openStore(dir)
  t.after(()=>store.close())
  const {session} = store.create(sample)
  const cli = join(dir,"bbq.cjs")
  const panel = join(dir,"panel.html")
  copyFileSync(join(dist,"bbq.cjs"),cli)
  writeFileSync(panel,"<p>Previous build</p>")
  const server = spawn(process.execPath,[cli,"serve",session],{env:{BBQ_DATA:dir}})
  t.after(()=>server.kill())
  const [link] = await once(server.stdout,"data",{signal:AbortSignal.timeout(5000)})
  const url = link.toString().trim()
  await page.goto(url)
  await page.getByText("Previous build").waitFor()
  rmSync(panel)
  assert.equal((await fetch(url)).status,503)
  writeFileSync(panel,html)
  await page.reload()
  await page.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  assert.equal(store.read(session).answers.length,0)
})

test("the phone button follows the recommendation and saves the full answer for every label", async t => {
  const {dir,page} = await setup(t,"en-US","dark",phone)
  const questions = [
    {question:"Should replying save a new sender in Contacts?",recommendation:"No. Replying alone doesn’t create a contact.",why:"One-off questions stay out of the client list."},
    {question:"Should a booking save the sender?",recommendation:"yes when the booking is confirmed."},
    {question:"Should we email the customer about edits?",recommendation:"Depends. Notify them about time changes, but skip typo fixes."},
    {question:"Who else can see the customer's email?",recommendation:"Nobody outside the studio."},
    followUp
  ]
  const {url,store,session} = await browserTab(t,dir,{title:"Contacts",questions})
  await page.goto(url)
  for (const [index,name] of ["No","Yes","Accept","Accept"].entries()) {
    const {recommendation,why} = questions[index]
    const description = [recommendation,why].filter(Boolean).join(" ")
    const accept = page.getByRole("button",{name,description,exact:true})
    await accept.waitFor()
    assert.ok(await page.getByText("If you accept",{exact:true}).isHidden())
    await accept.tap()
    await page.getByRole("heading",{name:questions[index+1].question}).waitFor()
    const answer = store.read(session).answers[index]
    assert.equal(answer.kind,"yes")
    assert.equal(answer.text,recommendation)
  }
})

test("permission cards offer Other, No and Yes with a single primary action", async t => {
  const {dir,page} = await setup(t,"da-DK","light",phone)
  const permission = {question:"Må BBQ opdatere filen?",recommendation:"Ja. Opdater filen.",yesNo:true}
  const {url,store,session} = await browserTab(t,dir,{title:"Mål",questions:[permission,followUp]})
  await page.goto(url)
  const no = page.getByRole("button",{name:"Nej",exact:true})
  const yes = page.getByRole("button",{name:"Ja",exact:true})
  await no.waitFor()
  for (const width of [320,375,520,720]) {
    await page.setViewportSize({width,height:720})
    await waitForLayout(page)
    const form = await page.locator("form").boundingBox()
    const a = await no.boundingBox(), b = await yes.boundingBox()
    assert.ok(form.x+form.width <= a.x && a.x+a.width <= b.x && b.x+b.width <= width)
    assert.equal(a.y,b.y)
    assert.equal(await page.locator(".actions .primary").textContent(),"Ja")
  }
  await page.setViewportSize({width:320,height:680})
  await page.getByPlaceholder("Andet…").tap()
  assert.ok(await no.isHidden() && await yes.isHidden())
  await page.getByRole("heading").first().tap()
  await no.tap()
  await page.locator(".decisions .no").getByText("Nej",{exact:true}).waitFor()
  const refused = store.read(session)
  assert.equal(refused.answers[0].kind,"no")
  assert.equal(refused.current,null)
  await page.locator(".item.no button").tap()
  assert.equal(await no.getAttribute("aria-current"),"true")
  await yes.tap()
  await page.locator(".decisions .yes").getByText(permission.recommendation).waitFor()
  assert.equal(store.read(session).answers[0].text,permission.recommendation)
})

test("Enter accepts and Backspace declines a permission without interfering with typing", async t => {
  const {dir,page} = await setup(t,"en-US","dark",{reducedMotion:"reduce"})
  const questions = [
    {question:"May BBQ update the principles?",recommendation:"Yes. Update the principles.",yesNo:true},
    {question:"May BBQ update the goals?",recommendation:"Yes. Update the goals.",yesNo:true}
  ]
  const {url,store,session} = await browserTab(t,dir,{title:"Product setup",questions})
  await page.goto(url)
  for (const [name,key] of [["Yes","Enter"],["No","Backspace"]]) {
    const option = page.getByRole("button",{name,exact:true})
    assert.equal(await option.getAttribute("aria-keyshortcuts"),key)
    assert.equal(await option.getAttribute("title"),key)
    assert.ok(await option.locator("svg").isVisible())
  }
  await page.keyboard.press("Enter")
  await page.getByRole("heading",{name:questions[1].question}).waitFor()
  const input = page.getByRole("textbox")
  await input.fill("AB")
  await input.press("Backspace")
  assert.equal(await input.inputValue(),"A")
  await input.blur()
  await page.keyboard.press("Shift+Backspace")
  await page.locator("body").dispatchEvent("keydown",{key:"Backspace",repeat:true})
  assert.deepEqual(store.read(session).answers.map(item=>item.kind),["yes"])
  await page.keyboard.press("Backspace")
  await page.locator(".decisions .no").waitFor()
  assert.deepEqual(store.read(session).answers.map(item=>item.kind),["yes","no"])
  await page.locator(".item.no button").click()
  assert.equal(await page.locator(".yes-no [aria-keyshortcuts]").count(),0)
})

test("Danish answer labels follow the opening word even when the interview language differs", async t => {
  const {dir,page} = await setup(t,"da-DK","light",{reducedMotion:"reduce"})
  const questions = [
    {question:"Skal vi gemme kunden?",recommendation:"Ja, når bookingen er bekræftet."},
    {question:"Skal vi sende en mail?",recommendation:"Nej. Vis bekræftelsen i appen."},
    {question:"Should the artist get an alert?",recommendation:"YES—notify the artist."},
    {question:"When should a reminder go out?",recommendation:"Send it the day before."}
  ]
  const {url} = await browserTab(t,dir,{title:"Bookinger",questions})
  await page.goto(url)
  for (const name of ["Ja","Nej","Ja"]) await page.getByRole("button",{name,exact:true}).click()
  await page.getByRole("button",{name:"Acceptér",exact:true}).waitFor()
})

test("the browser honors the agent's language across reloads and a change on resume", async t => {
  const {dir,page} = await setup(t,"da-DK","light",phone)
  const question = {question:"Skal vi gemme kunden?",recommendation:"Nej. Gem kun bookingen."}
  const {url,store,session} = await browserTab(t,dir,{...sample,language:"en",questions:[question]})
  await page.goto(url)
  const no = page.getByRole("button",{name:"No",exact:true})
  await no.waitFor()
  assert.equal(await page.locator("html").getAttribute("lang"),"en")
  await page.reload()
  await no.waitFor()
  await continueLater(page)
  store.resume({session,revision:store.read(session).revision,language:"da"})
  await page.reload()
  await page.getByRole("button",{name:"Nej",exact:true}).click()
  assert.equal(await page.locator("html").getAttribute("lang"),"da")
  await page.getByRole("listitem").getByText(question.recommendation,{exact:true}).waitFor()
  assert.equal(store.read(session).answers[0].text,question.recommendation)
})

async function reachable(control) {
  assert.ok(await control.evaluate(el => {
    const box = el.getBoundingClientRect()
    return box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= innerWidth &&
      box.top >= 0 && box.bottom <= innerHeight &&
      el.contains(document.elementFromPoint(box.x + box.width/2, box.y + box.height/2))
  }),String(control))
}

async function checkReplyLayout(page) {
  const card = await page.locator(".interview").boundingBox()
  const nav = await page.locator(".response .navigation").boundingBox()
  const actions = await page.locator(".response .actions").boundingBox()
  assert.equal(nav.x - card.x,16)
  assert.equal(card.x + card.width - nav.x - nav.width,16)
  assert.equal(actions.x - card.x,8)
  assert.equal(card.x + card.width - actions.x - actions.width,8)
  const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches)
  assert.equal(nav.height,touch ? 44 : 28)
  assert.equal(actions.y - nav.y - nav.height,touch ? 4 : 6)
  assert.ok(Math.abs(card.y + card.height - actions.y - actions.height - 8) < 1)
}

test("phone readers can scroll long questions, reply and revisit answers by touch", async t => {
  const {page,dir} = await setup(t,"en-US","light",phone)
  const first = {...sample.questions[0],context:"Customers need to understand the deposit terms. ".repeat(30)}
  const {url,store,session} = await browserTab(t,dir,{...sample,questions:[first,...sample.questions.slice(1)]})
  await page.goto(url)
  const accept = page.getByRole("button",{name:"Accept",exact:true})
  const input = page.getByRole("textbox")
  const paper = page.locator(".paper")
  await accept.waitFor()
  await page.evaluate(()=>document.fonts.ready)
  for (const [width,height] of [[430,932],[375,667],[320,568]]) {
    await page.setViewportSize({width,height})
    assert.equal(await page.locator(".neighbor:visible").count(),0)
    for (const control of [accept,input,page.locator(".send"),page.locator("#stop"),page.getByText("Skip",{exact:true})]) {
      await reachable(control)
    }
    const position = await accept.boundingBox()
    const actions = await page.locator(".response .actions").boundingBox()
    await checkReplyLayout(page)
    assert.equal(position.x + position.width,actions.x + actions.width)
    assert.ok(position.y > height/2)
    assert.ok(await paper.evaluate(el=>el.scrollHeight>el.clientHeight))
    await paper.evaluate(el=>el.scrollTop=el.scrollHeight)
    assert.ok(Math.abs((await accept.boundingBox()).y-position.y) < 1)
    const reason = await page.getByText(first.why).boundingBox()
    assert.ok(reason.y + reason.height <= position.y)
    await paper.evaluate(el=>el.scrollTop=0)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight))
  }
  await accept.tap()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  const header = await page.locator("header").boundingBox()
  await page.getByRole("button",{name:"Previous",exact:true}).tap()
  await page.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  assert.equal((await page.locator("header").boundingBox()).height,header.height)
  assert.equal(await page.locator(".neighbor:visible").count(),0)
  await page.getByText("Cancel",{exact:true}).tap()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  await reachable(page.locator("#history"))
  await page.locator("#history").tap()
  const edit = page.getByRole("button",{name:/^Change /})
  await reachable(edit)
  await edit.tap()
  await page.getByText("Cancel",{exact:true}).tap()
  await page.getByText("Back",{exact:true}).tap()
  await input.tap()
  await setVisualViewport(page,{height:300})
  assert.ok(await input.evaluate(el=>el.getBoundingClientRect().bottom<=visualViewport.height))
  await setVisualViewport(page,{height:null})
  await page.setViewportSize({width:320,height:284})
  assert.equal(await input.getAttribute("enterkeyhint"),"send")
  const text = "Could we discuss who gets the alert?"
  await page.keyboard.insertText(text)
  await reachable(input)
  const send = page.getByRole("button",{name:"Send answer"})
  await reachable(send)
  await send.tap()
  await page.getByText(text,{exact:true}).waitFor()
  assert.deepEqual(store.read(session).answers.map(a=>a.kind),["yes","other"])
})

test("phone questions start below the header and keep answers at the bottom", async t => {
  const {page,dir} = await setup(t,"en-US","light",{...phone,reducedMotion:"no-preference"})
  const {url} = await browserTab(t,dir,sample)
  await page.goto(url)
  const accept = page.getByRole("button",{name:"Accept",exact:true})
  const positions = () => page.locator(".paper").evaluate(el => {
    const box = el.getBoundingClientRect()
    const heading = el.querySelector("#screen > h1").getBoundingClientRect()
    const response = el.querySelector(".response").getBoundingClientRect()
    return { top:heading.top - box.top, bottom:box.bottom - response.bottom, controls:response.top }
  })
  await accept.waitFor()
  await waitForLayout(page)
  const first = await positions()
  assert.ok(first.top > 0 && first.top <= 24)
  assert.equal(first.bottom,0)
  await accept.tap()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  await waitForLayout(page)
  assert.deepEqual(await positions(),first)
  // Inspect the transition before it settles, then reverse it in place.
  await page.getByRole("button",{name:"Previous",exact:true}).evaluate(button => {
    button.click()
    for (const animation of document.getAnimations()) {
      animation.pause()
      animation.currentTime = 60
    }
  })
  assert.deepEqual(await positions(),first)
  assert.ok(await page.locator("#screen > h1").evaluate(el => {
    const incoming = el.getBoundingClientRect()
    const outgoing = document.querySelector(".previous-question h1").getBoundingClientRect()
    const opacity = node => Number(getComputedStyle(node).opacity)
    const combined = opacity(el) + opacity(document.querySelector(".previous-question"))
    return incoming.top === outgoing.top && incoming.left < outgoing.left && Math.abs(1 - combined) < .01
  }))
  assert.equal(await page.locator(".response").count(),1)
  await page.getByRole("button",{name:"Cancel",exact:true}).tap()
  await waitForLayout(page)
  assert.deepEqual(await positions(),first)
  await page.getByRole("textbox").tap()
  await setVisualViewport(page,{height:344})
  const typing = await positions()
  assert.equal(typing.top,first.top)
  assert.equal(typing.bottom,0)
})

test("phone discussion choices stay with the prompt above navigation and the reply field", async t => {
  const {page,dir} = await setup(t,"en-US","dark",phone)
  const {url,store,session} = await browserTab(t,dir,sample)
  const skipped = store.interact(session,{kind:"skip",id:store.read(session).current.id})
  store.publish({session,revision:skipped.revision,message:"Who needs the alert?",choices:["The artist","The whole studio"]})
  await page.goto(url)
  const option = page.getByRole("group",{name:"Choose a direction"}).getByRole("button",{name:"The whole studio"})
  await reachable(option)
  await checkReplyLayout(page)
  const prompt = await page.locator(".prompt").boundingBox()
  const header = await page.locator("header").boundingBox()
  assert.ok(prompt.y - header.y - header.height <= 36)
  const last = await option.boundingBox()
  const nav = await page.locator(".navigation").boundingBox()
  assert.equal(nav.y - last.y - last.height,20)
})

test("phones keep both neighboring cards hidden before, during and after typing", async t => {
  const {page,dir} = await setup(t,"en-US","dark",phone)
  const {url,store,session} = await browserTab(t,dir,sample)
  const first = store.interact(session,{kind:"yes",id:store.read(session).current.id})
  await page.goto(url)
  const input = page.getByRole("textbox")
  const form = page.locator(".response form")
  const accept = page.getByRole("button",{name:"Accept",exact:true})
  const neighbors = page.locator(".neighbor:visible")
  const card = page.locator(".interview")
  const fullWidth = () => form.evaluate(el => el.offsetWidth === el.parentElement.clientWidth)
  const inView = () => form.evaluate(el => {
    const {top,bottom} = el.getBoundingClientRect()
    return top >= visualViewport.offsetTop && bottom <= visualViewport.offsetTop + visualViewport.height
  })
  await reachable(accept)
  for (const [width,height] of [[844,390],[375,720]]) {
    await page.setViewportSize({width,height})
    assert.equal(await neighbors.count(),0)
    assert.ok(await card.evaluate(el => {
      const stack = el.parentElement
      const style = getComputedStyle(stack)
      return el.offsetHeight === stack.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
    }),"The current question uses the full height between the safe areas")
  }
  await input.tap()
  assert.ok(await fullWidth(), "Expand before the browser reports a keyboard resize")

  // The keyboard can shrink the visible area and then pan it without resizing again.
  await setVisualViewport(page,{height:344})
  const draft = "Keep the deposit\nonly for late cancellations.\nGive clients two days\nto reschedule."
  await page.keyboard.insertText(draft)
  await setVisualViewport(page,{offsetTop:290},"scroll")
  await waitForLayout(page)
  assert.equal(await neighbors.count(),0)
  assert.ok(await inView())
  assert.ok(await input.evaluate(el => el.scrollHeight <= el.clientHeight))
  await reachable(page.getByRole("button",{name:"Send answer"}))
  await input.blur()
  await setVisualViewport(page,{height:null,offsetTop:null})
  await reachable(accept)
  assert.equal(await neighbors.count(),0)
  assert.ok(await inView())
  await input.tap()
  await setVisualViewport(page,{height:300,offsetTop:320})
  await waitForLayout(page)
  assert.ok(await fullWidth())
  assert.ok(await inView())
  assert.equal(await input.inputValue(),draft)
  assert.deepEqual(store.read(session).answers,first.answers)
})

test("a phone tab recovers the right draft and reconnects without replaying a failed answer", async t => {
  const {page,dir} = await setup(t,"en-US","dark",phone)
  const {url,store,session} = await browserTab(t,dir,sample)
  await page.goto(url)
  const input = page.getByRole("textbox")
  const idea = "Keep my spot until the train is back online."
  await input.fill(idea)
  // Simulate reloading an existing tab after upgrading the panel.
  await page.evaluate(id=>{
    const saved = sessionStorage.getItem("bbq:" + id)
    if (!saved) throw new Error("Missing BBQ draft")
    sessionStorage.setItem("grill:" + id,saved)
    sessionStorage.removeItem("bbq:" + id)
  },session)
  await page.reload()
  assert.equal(await input.inputValue(),idea)
  assert.deepEqual(await page.evaluate(()=>Object.keys(sessionStorage)),["bbq:" + session])
  await page.context().setOffline(true)
  await page.getByRole("button",{name:"Send answer"}).tap()
  await page.getByRole("alert").waitFor()
  assert.equal(await input.inputValue(),idea)
  await page.context().setOffline(false)
  await page.getByRole("alert").waitFor({state:"hidden",timeout:2500})
  assert.equal(store.read(session).answers.length,0)
  assert.equal(await input.inputValue(),idea)
  await page.getByRole("button",{name:"Send answer"}).tap()
  await page.getByText(idea,{exact:true}).waitFor()
  assert.equal(store.read(session).answers.length,1)
  assert.equal(await page.evaluate(()=>sessionStorage.length),0)
})

async function assertChatAtBottom(view) {
  await waitForLayout(view)
  const {height,visible,remaining,pageTop} = await view.locator(".paper").evaluate(el => ({
    height: el.scrollHeight, visible: el.clientHeight,
    remaining: el.scrollHeight - el.clientHeight - el.scrollTop, pageTop: window.scrollY
  }))
  assert.ok(height>visible,"The test conversation should overflow")
  assert.ok(Math.abs(remaining)<=1,`Chat stopped ${remaining}px from the bottom`)
  assert.equal(pageTop,0)
}

for (const [device,options] of [["desktop",{}],["mobile",phone]]) {
  test(`the ${device} chat follows long messages, replies and changes in available height`, async t => {
    const {page,dir} = await setup(t,"en-US","light",options)
    const {url,store,session} = await browserTab(t,dir,sample)
    const skipped = store.interact(session,{kind:"skip",id:store.read(session).current.id})
    // The first chat message can arrive without a prior transcript.
    const message = "A cancellation can affect the appointment and the deposit. ".repeat(60)
    store.publish({session,revision:skipped.revision,message})
    await page.goto(url)
    const input = page.getByPlaceholder("Reply…")
    await input.waitFor()
    await assertChatAtBottom(page)
    if (options.isMobile) {
      await input.tap()
      await setVisualViewport(page,{height:330})
    } else await page.setViewportSize({width:510,height:420})
    await assertChatAtBottom(page)
    await input.fill("How long should the client have to decide?")
    await input.press("Enter")
    await page.getByRole("status").filter({hasText:"Thinking"}).waitFor()
    await assertChatAtBottom(page)
    assert.equal(await page.locator(".paper").getAttribute("tabindex"),"0")
    store.publish({session,revision:store.read(session).revision,message,choices:["One day","Two days"]})
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")))
    await page.getByRole("button",{name:"Two days"}).waitFor()
    assert.equal(await page.locator(".paper").getAttribute("tabindex"),null)
    await assertChatAtBottom(page)
  })
}

test("the embedded phone panel keeps chat and review above the host keyboard and safe areas", async t => {
  const {page,dir} = await setup(t,"da-DK","dark",phone)
  const store = openStore(dir)
  t.after(()=>store.close())
  const {session,current} = store.create(sample)
  const reply = store.interact(session,{kind:"other",id:current.id,text:"Hvad foreslår du?"})
  store.publish({session,revision:reply.revision,answerId:reply.answers[0].id,
    message:"Jeg ville sende en besked til kunden. ".repeat(24),choices:["Send en besked","Vent på et svar"]})
  const client = {
    readResource: async () => ({contents:[{mimeType:"text/html;profile=mcp-app",text:html}]}),
    callTool: async ({arguments:args}) => ({structuredContent:store.interact(session,args.action ?? {kind:"read"})})
  }
  const {frame} = await appHost(page,client,{structuredContent:{session}})
  const keyboard = async top => {
    await page.evaluate(top=>document.querySelector("iframe").contentWindow.postMessage({
      jsonrpc:"2.0",method:"ui/notifications/host-context-changed",params:{
        safeAreaInsets:{top:34,bottom:24,left:0,right:0},
        // A host can round its measured height one pixel below the frame's.
        "openai/occludingRects":top ? [{x:0,y:top,width:innerWidth,height:innerHeight-top-1}] : []
      }
    },"*"),top)
    await page.frames().at(-1).waitForFunction(top=>{
      const padding = parseFloat(getComputedStyle(document.querySelector("main")).paddingBottom)
      return top ? padding >= innerHeight-top : padding >= 24 && padding < 100
    },top)
  }
  const choice = frame.getByRole("button",{name:"Send en besked",exact:true})
  const input = frame.getByRole("textbox")
  await choice.waitFor()
  await keyboard(null)
  await assertChatAtBottom(frame)
  assert.ok((await frame.locator("header").boundingBox()).y>=34)
  assert.ok((await frame.locator(".interview").boundingBox()).height<=720-34-24)
  assert.equal(await frame.locator("kbd:visible").count(),0)
  await reachable(choice)
  await input.tap()
  await keyboard(340)
  await assertChatAtBottom(frame)
  await input.fill("Lad os tale lidt mere om det.")
  const send = frame.getByRole("button",{name:"Send besked"})
  await reachable(send)
  const box = await send.boundingBox()
  assert.ok(box.y + box.height <= 340)
  await input.fill("")
  await input.blur()
  await keyboard(null)
  await assertChatAtBottom(frame)
  await choice.tap()
  await frame.getByRole("listitem").waitFor()
  store.publish({session,revision:store.read(session).revision,summary:"Kunden får en besked. ".repeat(80),
    topics:["Valg af kanal","Tidspunkt for beskeden","Hvis beskeden ikke når frem"]})
  await frame.getByRole("button",{name:"Rund af"}).tap()
  const feedback = frame.getByPlaceholder("Foreslå en ændring…")
  await feedback.tap()
  await keyboard(340)
  await feedback.fill("Foreslå en anden løsning")
  const change = frame.getByRole("button",{name:"Send ændringsforslag"})
  await reachable(change)
  const changeBox = await change.boundingBox()
  assert.ok(changeBox.y + changeBox.height <= 340)
  await change.tap()
  await frame.getByText("Foreslå en anden løsning",{exact:true}).waitFor()
  assert.equal(store.read(session).done,false)
})

test("the stack keeps both moving titles legible as the outer rows slide past in either direction", async t => {
  const {page,dir} = await setup(t)
  await page.setViewportSize({width:740,height:400})
  const {url,store,session} = await browserTab(t,dir,sample)
  store.interact(session,{kind:"yes",id:store.read(session).current.id})
  await page.goto(url)
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  await page.evaluate(()=>document.fonts.ready)
  const titles = sample.questions.slice(0,4).map(card=>card.question)
  for (const forward of [true,false]) {
    const {frames,duration} = await page.evaluate(({titles,forward})=>{
      const buttons = document.querySelectorAll("main .neighbor")
      buttons[forward ? 1 : 0].click()
      for (const surface of document.querySelectorAll(".stack-surface")) {
        if (getComputedStyle(surface).borderWidth !== "0px") throw new Error("A border appeared during the fold")
      }
      const animations = document.getAnimations().filter(animation=>!(animation instanceof CSSTransition))
      const duration = Math.max(...animations.map(a=>a.effect.getComputedTiming().endTime))
      const frames = [0,.15,.35,.55,.75,.9,1].map(fraction=>{
        for (const animation of animations) {
          animation.pause()
          animation.currentTime = fraction * duration
        }
        if (document.documentElement.scrollHeight > innerHeight) throw new Error("Folding a question made the page scroll")
        const visible = Array.from(document.querySelectorAll("bdi,h1")).filter(el=>{
          if (!el.getClientRects().length) return false
          for (let node=el; node; node=node.parentElement) {
            const style = getComputedStyle(node)
            if (style.visibility==="hidden" || Number(style.opacity)<.45 || style.filter.includes("blur")) return false
          }
          return true
        })
        return titles.map(title=>visible.find(el=>el.textContent===title)?.getBoundingClientRect().top ?? null)
      })
      for (const animation of animations) animation.finish()
      return {frames,duration}
    },{titles,forward})
    assert.ok(duration <= 320, `Question change took ${duration}ms`)
    assert.ok(frames.every(frame=>frame[1]!==null && frame[2]!==null && frame[1]<frame[2]),JSON.stringify(frames))
    assert.ok(frames[0][forward ? 0 : 3]!==null)
    assert.ok(frames[3].every(top=>top!==null),JSON.stringify(frames[3]))
    assert.ok(frames.at(-1)[forward ? 3 : 0]!==null)
    for (const index of [1,2]) {
      const positions = frames.map(frame=>frame[index])
      assert.ok(Math.min(...positions)<positions[2] && positions[2]<Math.max(...positions))
    }
    await page.locator(".stack-surface").first().waitFor({state:"detached"})
  }
  assert.equal(store.read(session).answers.length,1)
})

test("the stack keeps cards borderless, the header divider subtle and status circles distinct", async t => {
  const {page,dir} = await setup(t)
  const {url,store,session} = await browserTab(t,dir,sample)
  store.interact(session,{kind:"yes",id:store.read(session).current.id})
  await page.goto(url)
  await page.getByRole("button",{name:"History"}).waitFor()
  for (const colorScheme of ["light","dark"]) {
    await page.emulateMedia({colorScheme})
    const borders = await page.locator(".interview, .neighbor").evaluateAll(cards=>cards.map(el=>getComputedStyle(el).borderWidth))
    assert.deepEqual(borders,["0px","0px","0px"])
    const divider = await page.locator("header").evaluate(el=>getComputedStyle(el).borderBottomColor)
    assert.equal(divider,colorScheme==="dark" ? "rgb(44, 44, 46)" : "rgb(246, 245, 243)")
    const [answered,pending] = await page.locator(".neighbor .mark").evaluateAll(marks=>marks.map(mark=>{
      const style = getComputedStyle(mark)
      const check = mark.querySelector("path")
      return {radius:style.borderRadius,fill:style.backgroundColor,outline:parseFloat(style.borderWidth),check:check && getComputedStyle(check).stroke}
    }))
    assert.equal(answered.radius,"50%")
    assert.notEqual(answered.fill,"rgba(0, 0, 0, 0)")
    assert.equal(answered.check,"rgb(255, 255, 255)")
    assert.equal(pending.radius,"50%")
    assert.equal(pending.fill,"rgba(0, 0, 0, 0)")
    assert.ok(pending.outline>0)
    assert.equal(pending.check,null)
  }
})

test("the stack stays anchored as both neighbors move inward and fade, even on a quick return", async t => {
  const {page,dir} = await setup(t)
  const {url,store,session} = await browserTab(t,dir,sample)
  store.interact(session,{kind:"yes",id:store.read(session).current.id})
  await page.goto(url)
  await page.getByRole("button",{name:"History"}).waitFor()
  await page.evaluate(()=>document.fonts.ready)
  const frames = await page.evaluate(()=>{
    const panel = document.querySelector(".interview")
    const frame = () => {
      const {top,height} = panel.getBoundingClientRect()
      const rows = [...document.querySelectorAll(".stack-row")].map(el=>({
        top:el.getBoundingClientRect().top,opacity:Number(getComputedStyle(el).opacity)
      }))
      return {top,height,rows}
    }
    const step = ms => {
      for (const animation of document.getAnimations()) {
        animation.pause()
        animation.currentTime = ms
      }
      return frame()
    }
    const question = frame()
    document.querySelector("#history").click()
    const start = step(0)
    const middle = step(60)
    document.querySelector("#history").click()
    const reverse = step(0)
    const end = step(500)
    return {question,start,middle,reverse,end}
  })
  const {question,start,middle,reverse,end} = frames
  for (const box of Object.values(frames)) assert.equal(box.top,question.top)
  assert.equal(start.height,question.height)
  assert.ok(middle.height < start.height && middle.height > 0)
  assert.equal(middle.rows.length,2)
  assert.ok(middle.rows.every(row=>row.opacity>0 && row.opacity<1))
  const down = middle.rows[0].top - start.rows[0].top
  const up = start.rows[1].top - middle.rows[1].top
  assert.ok(down>0 && down<12)
  assert.ok(up>0 && up<12)
  assert.ok(Math.abs(reverse.height-middle.height)<1)
  assert.equal(end.height,question.height)
})

test("chat opens without a temporary scrollbar and follows the host width during the morph", async t => {
  const {page,dir} = await setup(t)
  const {url,store,session} = await browserTab(t,dir,sample)
  const other = store.interact(session,{kind:"other",id:store.read(session).current.id,text:"What if they cancel the day before?"})
  const chat = store.publish({session,revision:other.revision,answerId:other.answers[0].id,
    message:"Let clients cancel until the appointment. Keep the deposit if they cancel the day before.",
    choices:["Keep the deposit","Refund in full"]})
  const choice = store.interact(session,{kind:"choice",id:chat.current.id,index:0})
  store.publish({session,revision:choice.revision,questions:sample.questions.slice(1)})
  await page.setViewportSize({width:760,height:760})
  await page.goto(url)
  const reopen = page.getByRole("button",{name:"Change Keep the deposit"})
  await reopen.waitFor()
  await page.evaluate(()=>document.fonts.ready)
  const duration = await reopen.evaluate(el=>{
    el.click()
    const animations = document.getAnimations()
    for (const animation of animations) animation.pause()
    return Math.max(...animations.map(a=>a.effect.getComputedTiming().endTime))
  })
  assert.ok(duration <= 250, `Chat transition took ${duration}ms`)
  const snapshot = ms => page.evaluate(ms=>{
    for (const a of document.getAnimations()) a.currentTime = ms
    const body = document.querySelector(".paper")
    const card = document.querySelector(".interview").getBoundingClientRect()
    const rows = [...document.querySelectorAll(".stack-row")].map(el=>{
      const {x,width} = el.getBoundingClientRect()
      return x + width/2
    })
    return {height:card.height,center:card.x + card.width/2,rows,overflow:body.scrollHeight-body.clientHeight}
  },ms)
  const start = await snapshot(0)
  await page.setViewportSize({width:490,height:760})
  const middle = await snapshot(duration / 3)
  const last = await snapshot(duration - 1)
  const end = await snapshot(duration + 10)
  assert.ok(start.height < middle.height && middle.height < end.height)
  assert.equal(end.overflow,0)
  assert.equal(middle.overflow,0)
  assert.equal(middle.rows.length,2)
  assert.ok(middle.rows.every(center=>Math.abs(center-middle.center)<1))
  assert.ok(Math.abs(last.height-end.height)<1)
  await page.getByRole("button",{name:"Cancel",exact:true}).click()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  assert.equal(store.read(session).revision,choice.revision+1)
})

test("the stack keeps the card in place through replanning, chat, the next question and review", async t => {
  const {page,dir} = await setup(t)
  await page.setViewportSize({width:375,height:680})
  const {url,store,session} = await browserTab(t,dir,{...sample,title:"Inquiries and bookings"})
  const publish = async data => {
    store.publish({session,revision:store.read(session).revision,...data})
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")))
  }
  await page.goto(url)
  const input = page.getByRole("textbox")
  await input.waitFor()
  const box = () => page.locator(".interview").boundingBox()
  const initial = await box()
  const stop = page.getByRole("button",{name:"Stop",exact:true})
  const stopTop = (await stop.boundingBox()).y
  const check = async target => {
    await target.waitFor()
    await waitForLayout(page)
    const {x,y,width} = await box()
    assert.deepEqual([x,y,width],[initial.x,initial.y,initial.width])
    if (await stop.isVisible()) assert.equal((await stop.boundingBox()).y,stopTop)
  }
  const checking = page.getByRole("status").filter({hasText:"Checking what still applies"})
  await input.fill("Could we talk through the alternatives?")
  await input.press("Enter")
  await check(checking)
  const answerId = store.read(session).answers[0].id
  await publish({answerId,message:"Does the deposit cover setup time?"})
  await check(page.getByPlaceholder("Reply…"))
  await input.fill("Yes. " + "The artist needs time to prepare. ".repeat(45))
  await input.press("Enter")
  await check(page.getByRole("status").filter({hasText:"Thinking"}))
  await publish({message:"We could refund the balance.",choices:["Keep the deposit","Give a full refund"]})
  const choice = page.getByRole("button",{name:"Keep the deposit",exact:true})
  await check(choice)
  assert.ok((await choice.boundingBox()).y < page.viewportSize().height)
  await choice.click()
  await check(checking)
  await publish({questions:[followUp]})
  await check(page.getByRole("heading",{name:followUp.question}))
  assert.ok(await page.getByRole("button",{name:"Change Keep the deposit"}).isVisible())
  await page.getByRole("button",{name:"Accept",exact:true}).click()
  await check(page.getByRole("status").filter({hasText:"Preparing"}))
  await publish({summary:"Keep the deposit and refund the balance.",topics:["Failed refunds","Refund timing","Refund receipts"]})
  const wrapUp = page.getByRole("button",{name:"Wrap up"})
  await check(wrapUp)
  await wrapUp.click()
  const confirm = page.getByRole("button",{name:"Confirm decisions"})
  await check(confirm)
  await confirm.click()
  await check(page.getByRole("heading",{name:"Decisions confirmed"}))
})

test("quick keyboard answers can interrupt a fold and leave one active card", async t => {
  const {page,dir} = await setup(t)
  const {url,store,session} = await browserTab(t,dir,sample)
  await page.goto(url)
  for (const card of sample.questions.slice(0,3)) {
    await page.getByRole("heading",{name:card.question}).waitFor()
    await page.keyboard.press("Enter")
  }
  await page.getByRole("heading",{name:sample.questions[3].question}).waitFor()
  await page.keyboard.press("ArrowUp")
  await page.keyboard.insertText("Only after the artist approves")
  await page.locator(".stack-surface").first().waitFor({state:"detached"})
  assert.equal(await page.getByRole("textbox").inputValue(),"Only after the artist approves")
  assert.deepEqual(await page.locator(".neighbor:visible bdi").allTextContents(),[sample.questions[2].question,sample.questions[4].question])
  assert.deepEqual(store.read(session).answers.map(item=>item.question),sample.questions.slice(0,3).map(item=>item.question))
})

test("the compact stack truncates titles and drops obsolete previews when Codex replaces the queue", async t => {
  const {page,dir} = await setup(t,"da-DK","dark")
  await page.setViewportSize({width:320,height:680})
  await page.emulateMedia({reducedMotion:"reduce"})
  const {url,store,session} = await browserTab(t,dir,{...sample,questions:sample.questions.slice(0,2)})
  await page.goto(url)
  const input = page.getByRole("textbox")
  await input.fill("Keep the deposit")
  const replace = async card => {
    store.publish({session,revision:store.read(session).revision,questions:[card]})
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")))
  }
  const long = {...followUp,question:followUp.question.repeat(5)}
  await replace(long)
  const preview = page.getByRole("button",{name:"Forhåndsvisning " + long.question})
  await preview.waitFor()
  assert.ok(await input.evaluate(el=>document.activeElement===el))
  assert.ok(await preview.locator("bdi").evaluate(el=>el.scrollWidth>el.clientWidth && getComputedStyle(el).textOverflow==="ellipsis"))
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth))
  await preview.click()
  await page.getByRole("heading",{name:long.question}).waitFor()
  assert.equal(await page.locator(".neighbor:visible").count(),1)
  assert.ok(await page.evaluate(()=>document.getAnimations().length===0))
  await replace(followUp)
  await page.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  assert.equal(await input.inputValue(),"Keep the deposit")
  assert.ok(await page.getByRole("button",{name:"Forhåndsvisning "+followUp.question}).isVisible())
  assert.equal(store.read(session).answers.length,0)
  await input.press("Enter")
  await page.getByText("Keep the deposit",{exact:true}).waitFor()
  assert.ok(await page.evaluate(()=>document.getAnimations().length===0))
})

test("ArrowRight skips once and horizontal arrows leave text editing and modified keys alone", async t => {
  const {page,dir} = await setup(t,"da-DK")
  const {url,store,session} = await browserTab(t,dir,sample)
  await page.goto(url)
  const input = page.getByRole("textbox")
  await input.fill("Et svar")
  await input.press("ArrowLeft")
  assert.equal(await input.evaluate(el => el.selectionStart),6)
  await input.press("ArrowRight")
  assert.equal(await input.evaluate(el => el.selectionStart),7)
  await input.fill("")
  await input.press("ArrowRight")
  await page.getByRole("button",{name:"Acceptér",exact:true}).focus()
  assert.equal(await page.getByRole("button",{name:"Spring over"}).getAttribute("aria-keyshortcuts"),"ArrowRight")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("Shift+ArrowRight")
  await page.keyboard.press("Control+ArrowRight")
  assert.equal(store.read(session).answers.length,0)
  await page.keyboard.press("ArrowRight")
  await page.getByText("Sprunget over",{exact:true}).waitFor()
  assert.deepEqual(store.read(session).answers.map(item => item.kind),["skip"])
  assert.equal(store.read(session).current,null)
})

test("ArrowUp focuses Other without taking over multiline editing or submitting a draft", async t => {
  const {page,dir} = await setup(t)
  const {url,store,session} = await browserTab(t,dir,sample)
  await page.goto(url)
  const input = page.getByRole("textbox")
  await input.waitFor()
  await page.keyboard.press("Shift+ArrowUp")
  assert.equal(await input.evaluate(el => document.activeElement === el),false)
  await page.keyboard.press("ArrowUp")
  assert.ok(await input.evaluate(el => document.activeElement === el))
  await page.keyboard.insertText("One")
  await page.keyboard.press("Shift+Enter")
  await page.keyboard.insertText("Two")
  await page.keyboard.press("ArrowUp")
  assert.ok(await input.evaluate(el => el.selectionStart <= 3))
  await page.getByRole("button",{name:"Accept",exact:true}).focus()
  await page.keyboard.press("ArrowUp")
  assert.ok(await input.evaluate(el => document.activeElement === el))
  assert.equal(await input.inputValue(),"One\nTwo")
  assert.equal(store.read(session).answers.length,0)
})

test("the arrow in Other focuses a blank field and sends only a written answer", async t => {
  const {page,dir} = await setup(t)
  const {url,store,session} = await browserTab(t,dir,sample)
  await page.goto(url)
  const input = page.getByRole("textbox")
  await input.waitFor()
  const arrow = page.getByRole("button",{name:"Give a different answer"})
  assert.ok(await arrow.isVisible())
  await arrow.click()
  assert.ok(await input.evaluate(el => document.activeElement === el))
  await page.keyboard.insertText("   ")
  await arrow.click()
  assert.ok(await input.evaluate(el => document.activeElement === el))
  assert.equal(store.read(session).answers.length,0)
  await page.keyboard.insertText("Keep the deposit")
  await page.getByRole("button",{name:"Send answer"}).click()
  await page.getByText("Keep the deposit",{exact:true}).waitFor()
  assert.deepEqual(store.read(session).answers.map(item => item.text),["Keep the deposit"])
})

test("fallback keeps drafts and active cards stable across refills, history, reloads and corrections", async t=>{
  const {page,dir}=await setup(t)
  const {url,store,session}=await browserTab(t,dir,{...sample,questions:sample.questions.slice(0,2)})
  const {origin,hash}=new URL(url)
  const endpoint=origin+"/action"
  assert.equal((await fetch(endpoint,{method:"POST"})).status,403)
  const headers={authorization:"Bearer "+hash.slice(1),origin:"https://another.invalid"}
  assert.equal((await fetch(endpoint,{method:"POST",headers})).status,403)
  assert.equal((await fetch(endpoint,{method:"POST",headers:{...headers,origin},body:'{"kind":"confirm"}'})).status,400)
  await page.goto(url)
  await page.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  assert.ok(await page.evaluate(async () => {
    await document.fonts.ready
    return Array.from(document.fonts).some(font => font.family === "Inter" && font.status === "loaded")
  }))
  await page.keyboard.press("Enter")
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  assert.equal(await page.getByRole("progressbar").count(),0)
  const input=page.getByRole("textbox")
  await input.fill("Still deciding")
  const plan=JSON.stringify({session,revision:2,questions:[{...followUp,context:"The client wants a different date."}]})
  execFileSync(process.execPath,[join(dist,"bbq.cjs"),"plan_questions"],{input:plan,env:{BBQ_DATA:dir,CODEX_THREAD_ID:"test"}})
  await page.getByText("1 prepared").waitFor()
  assert.ok(await page.getByText("Question 2",{exact:true}).isVisible())
  assert.equal(await page.getByRole("progressbar").count(),0)
  assert.equal(await input.inputValue(),"Still deciding")
  assert.equal(await input.evaluate(e=>document.activeElement===e),true)
  await page.getByRole("button",{name:"History"}).click()
  await page.getByRole("heading",{name:"Your answers"}).waitFor()
  await screenshot(page,"history")
  await page.getByText("Back").click()
  assert.equal(await input.inputValue(),"Still deciding")
  await page.reload()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  await page.getByRole("button",{name:"Previous"}).click()
  await page.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  assert.ok(await page.getByText(sample.questions[0].why).isVisible())
  await input.fill("Artists only")
  await page.getByLabel("Send answer").click()
  await page.getByRole("status").filter({hasText:"Checking what still applies…"}).waitFor()
  assert.equal(store.read(session).answers[0].text,"Artists only")
  assert.equal(store.read(session).current,null)
  await screenshot(page,"waiting")
})

test("Stop matches the header padding and History pencils stay aligned with the answer list", async t => {
  const {page,dir} = await setup(t,"en-US","dark")
  const {url,store,session} = await browserTab(t,dir,sample)
  const first = store.interact(session,{kind:"yes",id:store.read(session).current.id})
  store.interact(session,{kind:"other",id:first.current.id,text:"Could the whole team get an alert?"})
  await page.goto(url)
  await page.getByRole("button",{name:"History"}).click()
  const edits = page.getByRole("button",{name:/^Change /})
  assert.equal(await edits.count(),2)
  await edits.last().hover()
  for (const width of [720,320]) {
    await page.setViewportSize({width,height:760})
    for (const dir of ["ltr","rtl"]) {
      await page.evaluate(dir=>document.documentElement.dir=dir,dir)
      const end = box => dir === "rtl" ? box.x : box.x + box.width
      const header = await page.locator("header").boundingBox()
      const stop = await page.getByRole("button",{name:"Stop",exact:true}).boundingBox()
      const inset = Math.abs(end(header) - end(stop))
      assert.equal(inset,header.y + header.height - 1 - (stop.y + stop.height))
      if (width === 720) assert.equal(inset,stop.y - header.y)
      const list = await page.getByRole("list").boundingBox()
      for (const edit of await edits.all()) assert.equal(end(await edit.boundingBox()),end(list))
    }
  }
})

test("Sending a change from History opens a discussion for the original answer, while Cancel leaves it intact", async t => {
  const {page,dir} = await setup(t,"en-US","dark")
  const {url,store,session} = await browserTab(t,dir,{...sample,skill:"bbq-with-docs"})
  const first = store.interact(session,{kind:"yes",id:store.read(session).current.id})
  const text = "Could the client choose who gets an alert? Let's explore that."
  const saved = store.interact(session,{kind:"other",id:first.current.id,text})
  await page.goto(url)
  await page.getByRole("button",{name:"History"}).click()
  const edit = page.getByRole("button",{name:"Change " + first.current.question})
  await edit.click()
  await page.getByRole("button",{name:"Cancel"}).click()
  assert.equal(store.read(session).revision,saved.revision)
  await edit.click()
  assert.equal(await page.getByRole("textbox").inputValue(),text)
  await page.getByRole("button",{name:"Send answer"}).click()
  await page.getByRole("status").filter({hasText:"Thinking…"}).waitFor()
  assert.equal(await page.getByRole("heading",{name:"Your answers"}).count(),0)
  assert.ok(await page.getByText("Discussion",{exact:true}).isVisible())
  assert.equal(await page.getByText(text,{exact:true}).count(),1)
  const pending = store.read(session)
  assert.deepEqual(pending.answers,first.answers)
  assert.equal(pending.discussion[0].reply,text)
  const prompt = store.publish({session,revision:pending.revision,question:"Who could they choose?"})
  await page.getByRole("group",{name:"Codex"}).getByText(prompt.current.question).waitFor()
  const reply = page.getByPlaceholder("Reply…")
  await reply.fill("Anyone on the studio team.")
  await reply.press("Enter")
  await page.getByText("Anyone on the studio team.").waitFor()
  assert.deepEqual(store.read(session).discussion.map(turn=>turn.reply),[text,"Anyone on the studio team."])
})

test("Danish keyboard and mobile layouts, dark theme and safe rendering of free text", async t=>{
  const {page,dir}=await setup(t,"da-DK","dark")
  const {url}=await browserTab(t,dir,{...sample,skill:"bbq-with-docs"})
  await page.goto(url)
  const accept=page.getByRole("button",{name:"Acceptér",exact:true})
  await accept.waitFor()
  assert.ok(await page.getByText("Ved accept",{exact:true}).isVisible())
  for (const [width,height] of [[320,630],[375,812],[768,1024],[1440,900]]) {
    await page.setViewportSize({width,height})
    await waitForLayout(page)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const button = await accept.boundingBox()
    const form = await page.locator(".response form").boundingBox()
    assert.equal(button.y,form.y)
    assert.ok(button.x >= form.x + form.width)
    assert.ok(await page.getByText(sample.questions[0].why).isVisible())
    await screenshot(page,"da-"+width)
  }
  const input=page.getByRole("textbox")
  await input.fill("   ")
  await input.press("Enter")
  assert.ok(await page.getByRole("heading",{name:sample.questions[0].question}).isVisible())
  const text='<img src=no onerror=alert(1)>'
  await input.fill(text)
  await input.press("Enter")
  await page.getByText(text).waitFor()
  assert.equal(await page.locator("img").count(),0)
  await continueLater(page,"da")
  assert.ok(await page.getByText("$bbq-with-docs").isVisible())
})

test("a narrow panel keeps the topic readable and lets you return from history when the review arrives", async t => {
  const {page,dir} = await setup(t)
  const title = "Changes to the studio cancellation policy for clients who paid a deposit"
  const {url,store,session} = await browserTab(t,dir,{...sample,title})
  await page.setViewportSize({width:320,height:640})
  await page.goto(url)
  await page.getByRole("button",{name:"Accept",exact:true}).click()
  await page.getByRole("button",{name:"History"}).waitFor()
  await waitForLayout(page)
  const topic = await page.getByText(title).boundingBox()
  const status = await page.getByText("Question 2").boundingBox()
  assert.ok(topic.y + topic.height <= status.y, "A long title should have its own line")
  assert.equal(await page.getByRole("progressbar").count(),0)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth))
  await screenshot(page,"narrow")
  await page.getByRole("button",{name:"Skip"}).click()
  await page.getByText("Skipped",{exact:true}).waitFor()
  await page.getByRole("button",{name:"History"}).click()
  await page.getByRole("heading",{name:"Your answers"}).waitFor()
  store.publish({session,revision:store.read(session).revision,summary:"Review the outstanding cancellation alert.",topics:cancellationTopics})
  await page.waitForResponse(response => response.url().endsWith("/action"))
  await page.getByRole("button",{name:"Back"}).click()
  await page.getByRole("button",{name:"Wrap up"}).click()
  await page.getByRole("heading",{name:"Review your decisions"}).waitFor()
  assert.ok(await page.getByRole("button",{name:"Confirm decisions"}).isVisible())
})

test("a long review keeps actions in reach and makes the full answer history searchable and editable", async t => {
  const {page,dir} = await setup(t,"en-US","dark")
  const {url,store,session} = await browserTab(t,dir,sample)
  let state = store.read(session)
  for (let batch=0; batch<6; batch++) {
    if (batch) {
      const questions = sample.questions.map((card,index)=>({...card,question:"Session "+(batch*6+index+1)+" "+card.question}))
      state = store.publish({session,revision:state.revision,questions})
    }
    while (state.current) state = store.interact(session,{kind:"yes",id:state.current.id})
  }
  const summary = "## Booking changes\nKeep payments with the booking.\n\n" +
    "The artist can move a session without changing the others.\n\n".repeat(18) +
    "## Open questions\nKeep <draft> visible."
  store.publish({session,revision:state.revision,summary,topics:changeTopics})
  await page.goto(url)
  await page.getByRole("button",{name:"Wrap up"}).click()
  await page.getByRole("heading",{name:"Review your decisions"}).waitFor()
  assert.equal(await page.getByRole("listitem").count(),0)
  assert.ok(await page.getByRole("heading",{name:"Booking changes"}).isVisible())
  const recap = page.getByRole("region",{name:"Review your decisions"})
  const confirm = page.getByRole("button",{name:"Confirm decisions"})
  const feedback = page.getByPlaceholder("Request a change…")
  await waitForLayout(page)
  for (const [width,scale] of [[320,2],[320,1],[740,1]]) {
    await page.setViewportSize({width,height:620})
    await page.evaluate(scale => document.documentElement.style.fontSize = scale*100+"%",scale)
    assert.ok(await recap.evaluate(el => el.clientHeight >= 2*parseFloat(getComputedStyle(el).lineHeight)))
    for (const control of [feedback,confirm]) {
      const {x,y,width:w,height:h} = await control.boundingBox()
      assert.ok(x>=0 && x+w<=width && y>=0 && y+h<=620)
    }
  }
  const last = page.getByText("Keep <draft> visible.",{exact:true})
  await last.scrollIntoViewIfNeeded()
  const bottom = await last.boundingBox()
  assert.ok(bottom.y+bottom.height <= (await feedback.boundingBox()).y)
  const position = await recap.evaluate(el=>el.scrollTop)
  assert.ok(position>0)
  await feedback.fill("Change the refund deadline")
  assert.ok(await confirm.isDisabled())
  const history = page.getByRole("button",{name:"History (36)"})
  await history.click()
  await page.getByRole("listitem").last().getByRole("button").click()
  await page.getByRole("button",{name:"Cancel",exact:true}).click()
  assert.ok((await page.getByRole("listitem").last().boundingBox()).y<620)
  const search = page.getByRole("searchbox")
  await search.fill("unknown")
  await page.getByText("No matching answers").waitFor()
  await search.fill("SESSION 35")
  const item = page.getByRole("listitem")
  assert.equal(await item.count(),1)
  await item.getByRole("button",{name:/^Change/}).click()
  await page.locator("header").getByText("Revisiting question 35").waitFor()
  assert.equal(await page.locator("#screen > .muted + h1").count(),0)
  await page.getByRole("button",{name:"Cancel",exact:true}).click()
  assert.equal(await search.inputValue(),"SESSION 35")
  await search.fill("Send one by email")
  assert.equal(await item.count(),6)
  await page.getByRole("button",{name:"Back"}).click()
  assert.equal(await feedback.inputValue(),"Change the refund deadline")
  assert.equal(await recap.evaluate(el=>el.scrollTop),position)
  await feedback.fill("")
  await confirm.click()
  await page.getByRole("heading",{name:"Decisions confirmed"}).waitFor()
  await history.click()
  assert.equal(await item.count(),36)
  assert.equal(await page.getByRole("button",{name:/^Change/}).count(),0)
})

test("the last card offers Wrap up or Keep going before review and never answers a decision", async t => {
  const {page,dir} = await setup(t)
  const client = await connectClient(t,dir)
  const call = async (name,args) => {
    const result = await client.callTool({name,arguments:args})
    assert.ok(!result.isError,JSON.stringify(result.content).slice(0,500))
    return result.structuredContent
  }
  const record = {question:"Should I write a decision record about booking links?",recommendation:"Yes. Document who can use a link."}
  const {session} = await call("start_interview",{skill:"bbq-with-docs",title:sample.title,questions:[record]})
  const shown = await client.callTool({name:"show_interview",arguments:{session}})
  const {frame} = await appHost(page,client,shown)
  const button = name => frame.getByRole("button",{name,exact:true})
  await button("Yes").waitFor()
  assert.equal(await button("Wrap up").count(),0)
  await button("Skip").click()
  await frame.getByRole("listitem").waitFor()
  const first = await call("wait_for_answer",{session})
  const topics = ["When a forwarded link expires","Revoking a link shared by mistake","Two people using the same link"]
  const summary = "The decision record is still open."
  for (const invalid of [undefined,topics.slice(1)]) {
    const result = await client.callTool({name:"review_interview",arguments:{session,revision:first.revision,summary,topics:invalid}})
    assert.ok(result.isError)
  }
  await call("review_interview",{session,revision:first.revision,summary,topics})
  const closing = frame.getByRole("heading",{name:"Ready to wrap up?"})
  await closing.waitFor()
  assert.ok(await button("Wrap up").isVisible())
  assert.ok(await button("Keep going").isVisible())
  for (const label of ["Skip","Yes","Confirm decisions",topics[0]]) assert.equal(await button(label).count(),0)
  assert.equal(await frame.getByText(summary,{exact:true}).count(),0)
  assert.equal(await frame.getByRole("textbox").count(),0)
  await screenshot(page,"closing")
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Enter")
  assert.ok(await closing.isVisible())
  await button("Keep going").click()
  await frame.getByText("Discussion",{exact:true}).waitFor()
  await frame.getByRole("group",{name:"Agent"}).getByText("What would you like to explore further?").waitFor()
  assert.equal(await frame.getByRole("group",{name:"Choose a direction"}).getByRole("button").count(),3)
  for (const topic of topics) assert.ok(await button(topic).isVisible())
  assert.equal(await button("Skip").count(),0)
  await screenshot(page,"topics")
  await page.keyboard.press("Escape")
  await closing.waitFor()
  await button("Keep going").click()
  await button(topics[1]).waitFor()
  await page.keyboard.press("2")
  await frame.getByRole("group",{name:"You"}).getByText(topics[1]).waitFor()
  const pending = await call("wait_for_answer",{session})
  assert.equal(pending.nextTopic,topics[1])
  assert.equal(pending.done,false)
  assert.deepEqual(pending.answers,first.answers)
  const status = "Checking link permissions"
  const waiting = frame.locator("#screen > .loading")
  await frame.getByRole("status").filter({hasText:"Thinking…"}).waitFor()
  await button("Stop").click()
  const stopMenu = frame.getByRole("dialog")
  await stopMenu.waitFor()
  const update = await call("update_status",{session,revision:pending.revision,status})
  assert.deepEqual(update,{session,revision:pending.revision})
  await frame.getByRole("status").filter({hasText:status}).waitFor()
  assert.equal(await waiting.textContent(),status + "…")
  assert.ok(await stopMenu.isVisible())
  await page.keyboard.press("Escape")
  assert.deepEqual(await call("wait_for_answer",{session}),pending)
  const revoke = {question:"Who can revoke a shared booking link?",recommendation:"Let the studio revoke it."}
  await call("plan_questions",{session,revision:pending.revision,questions:[revoke]})
  await frame.getByRole("heading",{name:revoke.question}).waitFor()
  assert.equal(await waiting.count(),0)
  assert.ok(await frame.getByText("Question 2",{exact:true}).isVisible())
  await button("Accept").click()
  await frame.getByRole("listitem").waitFor()
  const second = await call("wait_for_answer",{session})
  const extensions = ["Requesting revocation","Replacing a revoked link","What a revoked link displays"]
  await call("review_interview",{session,revision:second.revision,summary:revoke.recommendation,topics:extensions})
  await button("Keep going").click()
  await button(extensions[0]).waitFor()
  for (const topic of extensions) assert.ok(await button(topic).isVisible())
  for (const topic of topics) assert.equal(await button(topic).count(),0)
  await button("Back").click()
  await button("Wrap up").click()
  await frame.getByRole("heading",{name:"Review your decisions"}).waitFor()
  assert.equal(await button("Keep going").count(),0)
  assert.equal(await button("Wrap up").count(),0)
  assert.ok(await frame.getByPlaceholder("Request a change…").isVisible())
  await button("Confirm decisions").click()
  await frame.getByRole("heading",{name:"Decisions confirmed"}).waitFor()
  const done = await call("wait_for_answer",{session})
  assert.equal(done.done,true)
  assert.deepEqual(done.answers.map(answer=>answer.kind),["skip","yes"])
})

test("a Danish phone can go back to the closing card or type a new direction", async t => {
  const {page,dir} = await setup(t,"da-DK","dark",phone)
  const {url,store,session} = await browserTab(t,dir,sample)
  const first = store.interact(session,{kind:"skip",id:store.read(session).current.id})
  const topics = ["Fristen i weekenden","Forlængelse af fristen","Påmindelser før fristen"]
  store.publish({session,revision:first.revision,summary:"Fristen er åben.",topics})
  await page.setViewportSize({width:320,height:568})
  await page.goto(url)
  const more = page.getByRole("button",{name:"Fortsæt",exact:true})
  await page.getByRole("heading",{name:"Klar til at runde af?"}).waitFor()
  await reachable(more)
  await reachable(page.getByRole("button",{name:"Rund af",exact:true}))
  await more.tap()
  await page.getByRole("button",{name:topics[0]}).waitFor()
  await page.reload()
  const back = page.getByRole("button",{name:"Tilbage",exact:true})
  await back.waitFor()
  await reachable(back)
  await back.tap()
  await more.tap()
  const field = page.getByRole("textbox",{name:"Dit eget spørgsmål…"})
  await field.fill("Hvad hvis kunden er syg?")
  await page.getByRole("button",{name:"Send besked"}).tap()
  await page.getByText("Hvad hvis kunden er syg?",{exact:true}).waitFor()
  assert.equal(store.read(session).nextTopic,"Hvad hvis kunden er syg?")
  assert.deepEqual(store.read(session).answers,first.answers)
})

test("the mobile discussion updates one working label at a time and shows the reply immediately", async t => {
  const {page,dir} = await setup(t,"da-DK","light",phone)
  const {url,store,session} = await browserTab(t,dir,sample)
  const answer = store.interact(session,{kind:"skip",id:store.read(session).current.id})
  const chat = store.publish({session,revision:answer.revision,message:"Hvilke regler gælder?"})
  const {revision} = store.interact(session,{kind:"other",id:chat.current.id,text:"Kan du undersøge det?"})
  const update = status => store.publish({session,revision,status})
  await page.setViewportSize({width:320,height:568})
  await page.clock.install()
  await page.goto(url)
  const line = page.locator("#screen > .loading")
  const announcement = page.getByRole("status")
  await announcement.filter({hasText:"Tænker…"}).waitFor()
  const dots = await line.locator(".thinking").elementHandle()
  await page.getByRole("button",{name:"Stop",exact:true}).focus()
  update("Læser reglerne")
  await announcement.filter({hasText:"Læser reglerne…"}).waitFor()
  assert.equal(await line.textContent(),"Læser reglerne…")
  assert.ok(await page.locator("#stop").evaluate(el=>el === document.activeElement))
  update("Tjekker datoer")
  await page.waitForResponse("**/action")
  assert.equal(await line.textContent(),"Læser reglerne…")
  update("Sammenligner regler for afbestilling")
  await page.clock.fastForward(5000)
  await announcement.filter({hasText:"Sammenligner regler for afbestilling…"}).waitFor()
  assert.ok(await dots.evaluate(el=>el.isConnected && !el.getAnimations({subtree:true}).length))
  assert.ok(await line.evaluate(el=>{
    const text = document.createRange()
    text.selectNodeContents(el.firstChild)
    const last = [...text.getClientRects()].at(-1)
    const dots = el.querySelector(".thinking").getBoundingClientRect()
    return el.scrollWidth <= el.clientWidth && dots.top >= last.top && dots.top <= last.bottom
  }))
  await screenshot(page,"working-mobile")
  update("Tjekker en sidste regel")
  store.publish({session,revision,message:"Reglerne gælder alle kunder."})
  await page.getByText("Reglerne gælder alle kunder.",{exact:true}).waitFor()
  assert.equal(await line.count(),0)
  assert.equal(await page.getByText(/Tjekker|Sammenligner/).count(),0)
})

async function reviewTab(t) {
  const {page,dir} = await setup(t)
  const {url,store,session} = await browserTab(t,dir,sample)
  const skipped = store.interact(session,{kind:"skip",id:store.read(session).current.id})
  store.publish({session,revision:skipped.revision,summary:"The deadline is open.",topics:cancellationTopics})
  await page.goto(url)
  await page.getByRole("button",{name:"Wrap up"}).click()
  await page.getByRole("heading",{name:"Review your decisions"}).waitFor()
  return {page,store,session,review:store.read(session)}
}

test("confirming a review elsewhere closes an open history editor", async t => {
  const {page,store,session,review} = await reviewTab(t)
  await page.getByRole("button",{name:"History (1)"}).click()
  await page.getByRole("button",{name:/^Change /}).click()
  await page.getByRole("textbox").fill("An unfinished edit")
  store.interact(session,{kind:"confirm",revision:review.revision})
  await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")))
  await page.getByRole("heading",{name:"Your answers"}).waitFor()
  assert.equal(await page.getByRole("textbox").count(),0)
  assert.equal(await page.getByRole("button",{name:/^Change /}).count(),0)
  assert.equal(await page.evaluate(()=>sessionStorage.length),0)
  await page.getByRole("button",{name:"Back"}).click()
  await page.getByRole("heading",{name:"Decisions confirmed"}).waitFor()
})

test("a review with identical wording accepts feedback on its new revision", async t => {
  const {page,store,session,review} = await reviewTab(t)
  const input = page.getByPlaceholder("Request a change…")
  await input.fill("Earlier draft")
  const feedback = store.interact(session,{kind:"feedback",revision:review.revision,text:"Double check the deadline."})
  store.publish({session,revision:feedback.revision,summary:review.summary})
  await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")))
  await page.waitForFunction(()=>sessionStorage.length===0)
  await input.fill("Revisit the deadline")
  await input.press("Enter")
  await page.getByText("Revisit the deadline",{exact:true}).waitFor()
  assert.deepEqual(store.read(session).feedback,["Double check the deadline.","Revisit the deadline"])
})

test("skip, review feedback and a second review require fresh confirmation", async t => {
  const {page, dir} = await setup(t)
  const {url,store,session}=await browserTab(t,dir,sample)
  await page.goto(url)
  await page.getByRole("button",{name:"Skip"}).click()
  await page.getByRole("listitem").filter({hasText:"1 Skipped"}).getByText("Skipped",{exact:true}).waitFor()
  const snapshot = store.read(session)
  assert.equal(snapshot.current,null)
  assert.equal(snapshot.ahead.length,0)
  store.publish({session,revision:snapshot.revision,summary:"Cancellation is still open.",topics:cancellationTopics})
  await page.getByRole("button",{name:"Wrap up"}).click()
  await page.getByRole("heading",{name:"Review your decisions"}).waitFor()
  const changes = page.getByRole("textbox",{name:"Request a change…"})
  await page.keyboard.press("ArrowUp")
  assert.ok(await changes.evaluate(el => document.activeElement === el))
  assert.equal(await changes.getAttribute("aria-keyshortcuts"),"ArrowUp")
  await page.keyboard.insertText("Revisit the deadline")
  await page.getByLabel("Send change request").click()
  await page.getByText("Revisit the deadline").waitFor()
  assert.equal(await page.getByRole("listitem").count(),0)
  const feedback=store.read(session)
  assert.equal(feedback.done,false)
  assert.equal(feedback.summary,null)
  store.publish({session,revision:feedback.revision,questions:[followUp]})
  await page.getByRole("heading",{name:followUp.question}).waitFor()
  await page.getByRole("button",{name:"Accept",exact:true}).click()
  await page.getByRole("listitem").filter({hasText:"2 Accepted"}).getByText(followUp.recommendation).waitFor()
  assert.equal(await page.getByText("Revisit the deadline").count(),0)
  store.publish({session,revision:store.read(session).revision,summary:"Timelines still open."})
  await page.getByText("Timelines still open.").waitFor()
  await page.keyboard.press("Enter")
  assert.equal(store.read(session).done,false)
  await page.getByText("Confirm decisions").click()
  await page.getByRole("heading",{name:"Decisions confirmed"}).waitFor()
  assert.equal(store.read(session).done,true)
})

test("long questions and answers share a bounded column and Stop preserves the interview across reloads", async t => {
  const {page,dir} = await setup(t)
  const first = {
    question:"A client requests a two-day workshop. The organizer creates a proposal for a half-day introduction instead. Should the inquiry still show the full workshop?",
    recommendation:"Yes. Prefill the offer from the inquiry. Edits to the offer change only what the organizer proposes. Keep the original request available for later sessions.",
    why:"Both parties may want to plan the remaining sessions later."
  }
  const {url,store,session} = await browserTab(t,dir,{title:"Inquiries and bookings", questions:[first,...sample.questions.slice(1)]})
  await page.setViewportSize({width:620,height:460})
  await page.goto(url)
  const question = page.getByRole("heading",{name:first.question})
  await question.waitFor()
  await screenshot(page,"inquiries")
  const compact = await question.boundingBox()
  assert.ok(compact.width >= 530)
  assert.ok(await page.evaluate(()=>document.querySelector(".interview").getBoundingClientRect().bottom <= innerHeight))
  assert.ok(await question.evaluate(el => parseFloat(getComputedStyle(el).fontSize) <= 18))
  assert.ok(await page.locator("#title").evaluate(el => parseFloat(getComputedStyle(el).fontSize) < 15))
  await page.setViewportSize({width:1024,height:770})
  const panel = await page.locator(".interview").boundingBox()
  const wide = await question.boundingBox()
  assert.ok(panel.width <= 608 && wide.width >= compact.width)
  assert.equal(panel.x * 2 + panel.width,1024)
  const advice = await page.getByRole("group",{name:"Recommendation"}).boundingBox()
  const answer = await page.getByText(first.recommendation).boundingBox()
  assert.equal(await page.getByText("Recommendation",{exact:true}).count(),0)
  const reason = await page.getByText(first.why).boundingBox()
  assert.equal(answer.x - advice.x,advice.x + advice.width - answer.x - answer.width)
  assert.equal(answer.width,reason.width)
  assert.equal(wide.width,advice.width)
  await checkReplyLayout(page)
  await screenshot(page,"wide")
  await page.getByRole("button",{name:"Yes",exact:true}).click()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  await page.getByRole("textbox").fill("Unsent idea")
  const active = store.read(session)
  await continueLater(page)
  const resumeCommand = "$bbq resume " + session
  assert.equal(await page.locator("pre code").textContent(),resumeCommand)
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.copied=text}}}))
  await page.getByRole("button",{name:"Copy resume command"}).click()
  assert.equal(await page.evaluate(()=>window.copied),resumeCommand)
  await page.locator("#announcement",{hasText:"Command copied"}).waitFor({state:"attached"})
  await screenshot(page,"stopped")
  await page.keyboard.press("Enter")
  await page.reload()
  await page.getByRole("heading",{name:"Progress saved"}).waitFor()
  assert.equal(await page.getByRole("button").count(),2)
  assert.ok(await page.locator("header").getByRole("button",{name:"Resume interview"}).isVisible())
  await page.evaluate(()=>{
    Object.defineProperty(navigator,"clipboard",{value:undefined})
    document.execCommand = () => false
  })
  await page.getByRole("button",{name:"Copy resume command"}).click()
  await page.getByText("Select the command and copy it manually.").waitFor()
  assert.equal(await page.evaluate(()=>window.getSelection().toString()),resumeCommand)
  const saved = store.read(session)
  assert.equal(saved.stopped,true)
  assert.equal(saved.done,false)
  assert.deepEqual(saved.answers,active.answers)
  assert.deepEqual(saved.current,active.current)
  execFileSync(process.execPath,[join(dist,"bbq.cjs"),"resume_interview"],{
    input:JSON.stringify({session,revision:saved.revision}),env:{BBQ_DATA:dir,CODEX_THREAD_ID:"test"}
  })
  await page.reload()
  await page.getByRole("heading",{name:active.current.question}).waitFor()
  assert.equal(await page.getByRole("textbox").inputValue(),"Unsent idea")
  await page.getByRole("button",{name:"History"}).click()
  await continueLater(page)
  assert.equal(store.read(session).stopped,true)
})

test("the recommendation is one size above its explanation on desktop and phone", async t => {
  const {page,dir} = await setup(t)
  const {url} = await browserTab(t,dir,sample)
  await page.goto(url)
  await page.locator("#recommendation").waitFor()
  for (const [width, expected] of [[960,[17,15,14,15,15,13]],[400,[21,16,15,16,16,13]]]) {
    await page.setViewportSize({width,height:820})
    await waitForLayout(page)
    const sizes = await page.evaluate(() =>
      ["h1","#recommendation p","#recommendation .muted p",".actions .primary","textarea","#stop"]
        .map(selector => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize)))
    assert.deepEqual(sizes,expected)
  }
})

test("Inter, readable wrapping and reduced motion persist across steps and theme changes",async t=>{
  const {page,dir} = await setup(t)
  const {url} = await browserTab(t,dir,sample)
  await page.emulateMedia({reducedMotion:"reduce"})
  await page.setViewportSize({width:375,height:720})
  await page.goto(url)
  const accept=page.getByRole("button",{name:"Accept",exact:true})
  const recommendation=page.getByRole("group",{name:"Recommendation"})
  await accept.waitFor()
  assert.ok(await recommendation.getByText(sample.questions[0].why).isVisible())
  assert.ok(await page.evaluate(async () => {
    await document.fonts.ready
    return Array.from(document.querySelectorAll("h1, #title, p, button, textarea")).every(el => {
      const css = getComputedStyle(el)
      return css.fontFamily.startsWith("Inter") && Number(css.fontWeight) >= 400 &&
        parseFloat(css.lineHeight) / parseFloat(css.fontSize) >= 1.39
    })
  }))
  const input = page.getByRole("textbox")
  assert.ok(await input.evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16))
  await input.fill("Keep my draft")
  await page.emulateMedia({colorScheme:"dark"})
  await page.waitForFunction(()=>matchMedia("(prefers-color-scheme: dark)").matches)
  assert.equal(await input.inputValue(),"Keep my draft")
  await accept.hover()
  await page.mouse.down()
  assert.equal(await accept.evaluate(el => getComputedStyle(el).scale),"none")
  await page.mouse.up()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  assert.ok(await recommendation.getByText(sample.questions[1].recommendation).isVisible())
  await page.getByRole("button",{name:"Skip"}).click()
  await page.getByText("Skipped",{exact:true}).waitFor()
  assert.deepEqual(await page.locator(".loading").evaluate(el=>el.getAnimations({subtree:true})
    .filter(animation=>animation.effect.getTiming().iterations === Infinity)),[])
})

test("the light panel uses the reference colors and primary actions invert in dark mode", async t => {
  const {page,dir} = await setup(t)
  const {url} = await browserTab(t,dir,sample)
  await page.goto(url)
  const accept = page.getByRole("button",{name:"Accept",exact:true})
  const stop = page.getByRole("button",{name:"Stop"})
  const other = page.getByRole("textbox")
  const color = locator => locator.evaluate(el=>getComputedStyle(el).backgroundColor)
  await accept.waitFor()
  assert.equal(await color(page.locator("body")), "rgb(239, 237, 233)")
  assert.equal(await color(page.locator(".interview")), "rgb(255, 255, 255)")
  assert.equal(await color(page.getByRole("group",{name:"Recommendation"})), "rgb(246, 245, 243)")
  assert.equal(await color(accept), "rgb(44, 44, 46)")
  assert.equal(await color(stop), "rgb(242, 241, 239)")
  assert.equal(await color(page.locator("form")), await color(stop))
  const header = await page.locator("header").boundingBox()
  const panel = await page.locator(".interview").boundingBox()
  assert.equal(header.x,panel.x)
  assert.equal(header.width,panel.width)
  await other.fill("Another approach")
  const send = page.getByRole("button",{name:"Send answer"})
  assert.equal(await color(send),await color(accept))
  await page.emulateMedia({colorScheme:"dark"})
  for (const action of [accept,send]) {
    assert.equal(await color(action),"rgb(242, 242, 242)")
    assert.equal(await action.evaluate(el=>getComputedStyle(el).color),"rgb(33, 33, 35)")
    await action.hover()
    assert.equal(await color(action),"rgb(255, 255, 255)")
  }
})

test("the decision leads, with the scenario separate and the full recommendation below", async t => {
  const {page,dir} = await setup(t)
  const first = {
    question:"Should the inquiry still show the full workshop?",
    context:"A client requests a two-day workshop. The organizer creates a proposal for a half-day introduction instead.",
    recommendation:"Yes. Prefill the offer from the inquiry. Edits to the offer change only what the organizer proposes. Keep the original request available for later sessions.",
    why:"Both parties may want to plan the remaining sessions later."
  }
  const {url} = await browserTab(t,dir,{title:"Inquiries and bookings", questions:[first,...sample.questions.slice(1)]})
  await page.setViewportSize({width:620,height:460})
  await page.goto(url)
  const heading = page.getByRole("heading",{level:1,name:first.question,exact:true})
  const context = page.getByText(first.context,{exact:true})
  await heading.waitFor()
  assert.ok(await context.isVisible())
  const box = await heading.boundingBox()
  const paragraph = await context.boundingBox()
  const advice = await page.getByRole("group",{name:"Recommendation"}).boundingBox()
  assert.ok(box.y + box.height <= paragraph.y && paragraph.y + paragraph.height < advice.y)
  assert.equal(box.x,paragraph.x)
  assert.equal(advice.x,box.x)
  assert.ok(await page.getByText(first.why).isVisible())
  assert.ok(await page.evaluate(()=>document.querySelector(".interview").getBoundingClientRect().bottom <= innerHeight))
  await screenshot(page,"decision")
  await page.getByRole("button",{name:"Yes",exact:true}).click()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  assert.ok(await page.getByRole("button",{name:"Accept",exact:true}).isVisible())
  assert.equal(await context.count(),0)
  await page.getByRole("button",{name:"Previous"}).click()
  await heading.waitFor()
  assert.ok(await page.getByRole("button",{name:"Yes",exact:true}).isVisible())
  assert.ok(await context.isVisible())
})

test("enlarged text keeps the answer field readable and navigation together in either direction", async t => {
  const {page,dir} = await setup(t)
  const {url} = await browserTab(t,dir,sample)
  await page.setViewportSize({width:320,height:900})
  await page.goto(url)
  await page.getByRole("button",{name:"Accept",exact:true}).click()
  await page.getByRole("button",{name:"Previous"}).waitFor()
  await page.locator(".stack-surface").first().waitFor({state:"detached"})
  await page.evaluate(() => document.documentElement.style.fontSize = "200%")
  await page.evaluate(() => document.fonts.ready)
  for (const dir of ["ltr","rtl"]) {
    await page.evaluate(dir => document.documentElement.dir = dir,dir)
    const input = page.getByRole("textbox")
    assert.ok(await input.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth))
    const previousButton = page.getByRole("button",{name:"Previous"})
    await previousButton.scrollIntoViewIfNeeded()
    const previous = await previousButton.boundingBox()
    const skip = await page.getByRole("button",{name:"Skip"}).boundingBox()
    assert.ok(previous.y >= 0 && previous.y + previous.height <= page.viewportSize().height)
    assert.equal(previous.y,skip.y)
    assert.ok(dir === "ltr" ? previous.x + previous.width < skip.x : skip.x + skip.width < previous.x)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
})

test("one to three compact decisions have numbered shortcuts that leave typing alone", async t => {
  const {page,dir} = await setup(t)
  await page.setViewportSize({width:720,height:760})
  for (const count of [1,2,3]) {
    const {url,store,session} = await browserTab(t,dir,sample)
    const other = store.interact(session,{kind:"other",id:store.read(session).current.id,text:"Can we discuss it?"})
    const choices = ["Use a draft","Keep the request","Link both"].slice(0,count)
    const context = count > 1 ? "A draft keeps the original request available." : undefined
    const offer = store.publish({session,revision:other.revision,answerId:other.answers[0].id,question:"Which approach?",context,choices})
    await page.goto(url)
    const group = page.getByRole("group",{name:"Choose a direction"})
    await group.waitFor()
    await page.evaluate(()=>document.fonts.ready)
    assert.equal(await group.evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(246, 245, 243)")
    const box = await group.boundingBox()
    const message = await group.getByText(offer.current.question,{exact:true}).boundingBox()
    assert.equal(await group.getByRole("heading").count(),0)
    const form = await page.locator("form").boundingBox()
    assert.ok(message.x > box.x && message.y > box.y)
    if (context) assert.equal((await group.getByText(context).boundingBox()).x,message.x)
    await checkReplyLayout(page)
    assert.equal(form.width,(await page.locator(".actions").boundingBox()).width)
    const nav = await page.locator(".navigation").boundingBox()
    assert.equal(nav.y - box.y - box.height,24)
    const textStart = await page.getByRole("textbox").evaluate(el=>el.getBoundingClientRect().x + parseFloat(getComputedStyle(el).paddingInlineStart))
    assert.equal(textStart,box.x)
    const buttons = group.getByRole("button")
    assert.equal(await buttons.count(),count)
    for (const [index,label] of choices.entries()) {
      const option = group.getByRole("button",{name:label,exact:true})
      assert.equal(await option.getAttribute("aria-keyshortcuts"),String(index + 1))
      assert.ok(await option.getByText(String(index + 1),{exact:true}).isVisible())
      const style = await option.evaluate(el=>{
        const css = getComputedStyle(el)
        const box = el.getBoundingClientRect()
        return {fill:css.backgroundColor,align:css.textAlign,x:box.x,width:box.width,height:box.height}
      })
      assert.equal(style.fill,index ? "rgb(242, 241, 239)" : "rgb(44, 44, 46)")
      assert.ok(["left","start"].includes(style.align))
      assert.equal(style.height,44)
      assert.ok(style.width < message.width / 2)
      if (!index) assert.equal(style.x,message.x)
    }
    if (count === 3) {
      await screenshot(page,"three-choices")
      await page.setViewportSize({width:320,height:320})
    }
    await page.keyboard.press("Control+1")
    await page.keyboard.press(String(count + 1))
    await page.keyboard.press("ArrowUp")
    await page.keyboard.type("123")
    const input = page.getByRole("textbox")
    assert.equal(await input.inputValue(),"123")
    assert.equal(store.read(session).revision,offer.revision)
    await input.fill("")
    if (count === 3) {
      // Focus can reach the first choice before the resize from leaving the field settles.
      await waitForLayout(page)
      await buttons.first().focus()
      await waitForLayout(page)
      const top = await page.locator("header").boundingBox()
      assert.ok((await buttons.first().boundingBox()).y >= top.y + top.height)
      await input.focus()
      for (let index = count - 1; index >= 0; index--) {
        await page.keyboard.press("Shift+Tab")
        const option = buttons.nth(index)
        assert.ok(await option.evaluate(el=>document.activeElement===el))
        const header = await page.locator("header").boundingBox()
        assert.ok((await option.boundingBox()).y >= header.y + header.height)
      }
    }
    await input.blur()
    await page.keyboard.press(String(count))
    await page.getByRole("listitem").waitFor()
    assert.equal(store.read(session).answers[0].text,choices.at(-1))
  }
})

test("the panel shows a plain recommendation, keeps chat open and acknowledges typed agreement without another vote", async t => {
  const {page,dir} = await setup(t,"en-US","dark")
  const {url,store,session} = await browserTab(t,dir,sample)
  const cli = (name, data) => JSON.parse(execFileSync(process.execPath,[join(dist,"bbq.cjs"),name],{
    env:{BBQ_DATA:dir,CODEX_THREAD_ID:"test"}, input:JSON.stringify({session,revision:store.read(session).revision,...data})
  }))
  const other = store.interact(session,{kind:"other",id:store.read(session).current.id,text:"What do you suggest?"})
  const message = "I’d keep the request and save the draft there.\n\nThat way the artist can come back to it without sending anything."
  cli("discuss_question",{answerId:other.answers[0].id,message,choices:["Keep the request","Create a draft"]})
  await page.goto(url)
  const options = page.getByRole("group",{name:"Choose a direction"})
  await options.getByRole("button",{name:"Keep the request",exact:true}).waitFor()
  assert.equal(await page.getByRole("heading").count(),0)
  assert.equal(await options.getByRole("button").count(),2)
  const input = page.getByRole("textbox")
  await input.fill("So when is the offer created?")
  await input.press("Enter")
  await page.getByRole("status").filter({hasText:"Thinking"}).waitFor()
  cli("update_status",{status:"Checking <draft> creation..."})
  await page.getByRole("status").filter({hasText:"Checking <draft> creation…"}).waitFor()
  assert.equal(await page.locator(".loading draft").count(),0)
  assert.deepEqual(await page.locator(".conversation").getByRole("listitem").allTextContents(),["Keep the request","Create a draft"])
  const reply = "Create booking makes a separate offer. The original request stays available."
  cli("discuss_question",{message:reply})
  const active = page.getByRole("group",{name:"Codex"}).getByText(reply,{exact:true})
  await active.waitFor()
  assert.equal(await active.evaluate(el=>getComputedStyle(el).fontWeight),"400")
  assert.equal(await page.getByRole("heading").count(),0)
  assert.equal(await options.count(),0)
  assert.equal(store.read(session).answers.length,0)
  await input.fill("OK, I agree.")
  await input.press("Enter")
  await page.getByRole("status").filter({hasText:"Thinking"}).waitFor()
  const decision = "Keep the draft on the request. Create booking makes a linked offer."
  cli("record_agreement",{decision,reply:"OK, I agree."})
  const recap = page.getByRole("group",{name:"Agreed",exact:true})
  await recap.getByText(decision,{exact:true}).waitFor()
  assert.ok(await page.getByText("OK, I agree.",{exact:true}).isVisible())
  assert.equal(await page.getByRole("textbox").count(),0)
  assert.equal(await page.getByRole("heading").count(),0)
  cli("plan_questions",{questions:[followUp]})
  await page.getByRole("heading",{name:followUp.question}).waitFor()
  assert.ok(await recap.getByText(decision,{exact:true}).isVisible())
  assert.equal(await recap.getByRole("button").count(),0)
  assert.equal(await options.count(),0)
  await page.getByRole("button",{name:"History"}).click()
  assert.ok(await page.getByRole("listitem").getByText(decision,{exact:true}).isVisible())
  assert.equal(await page.getByText("OK, I agree.",{exact:true}).count(),0)
  assert.equal(await page.getByText(reply,{exact:true}).count(),0)
  await page.getByRole("button",{name:"Change "+decision,exact:true}).click()
  await page.getByPlaceholder("Keep discussing…").waitFor()
  assert.ok(await page.getByText("OK, I agree.",{exact:true}).isVisible())
  assert.ok(await page.getByText(reply,{exact:true}).isVisible())
  assert.ok(await recap.getByText(decision,{exact:true}).isVisible())
  await input.fill("Can we still revise an offer?")
  await input.press("Enter")
  await page.getByRole("status").filter({hasText:"Thinking"}).waitFor()
  assert.equal(store.read(session).discussion.at(-1).reply,"Can we still revise an offer?")
})

test("Codex and the user can keep discussing after choices appear, then follow the selected direction", async t => {
  const {page,dir} = await setup(t)
  const client = await connectClient(t, dir, "codex-mcp-client")
  const call = async (name,args) => {
    const reply = await client.callTool({name,arguments:args})
    assert.ok(!reply.isError,JSON.stringify(reply.content).slice(0,250))
    return reply.structuredContent
  }
  const {session} = await call("start_interview",{...sample,skill:"bbq"})
  const shown = await client.callTool({name:"show_interview",arguments:{session}})
  const {frame} = await appHost(page,client,shown)
  const input = frame.getByRole("textbox")
  const reply = async text => {
    await input.fill(text)
    await input.press("Enter")
  }
  const ask = async (revision,turn) => {
    const state = await call("discuss_question",{session,revision,...turn})
    await frame.getByRole("group",{name:"Codex"}).getByText(turn.message ?? turn.question,{exact:true}).waitFor()
    assert.equal(await frame.getByRole("heading").count(),0)
    return state
  }
  const wait = after => call("wait_for_answer",{session,after})
  await reply("Could we treat a request as a draft? Let's think it through.")
  const other = await wait(1)
  assert.ok((await client.listTools()).tools.some(tool => tool.name === "discuss_question"))
  const first = await ask(other.revision,{answerId:other.answers[0].id,message:"Who should be able to start a draft?"})
  assert.equal(await frame.getByRole("group",{name:"Choose a direction"}).count(),0)
  assert.equal(await frame.getByRole("button",{name:"Accept",exact:true}).count(),0)
  assert.equal(await frame.getByText("5 prepared").count(),0)
  await reply("Both the customer and the team.")
  const second = await ask((await wait(first.revision)).revision,{
    context:"A draft could change after a request arrives.",question:"Would you need the original wording later?"
  })
  await reply("Yes, I want to see what the customer asked for.")
  const offer = {question:"Which approach should we take?",choices:["Use a draft","Keep the request"]}
  const options = await ask((await wait(second.revision)).revision,offer)
  const choose = frame.getByRole("button",{name:offer.choices[1]})
  assert.ok(await choose.isVisible())
  await page.keyboard.press("Enter")
  assert.equal((await call("wait_for_answer",{session})).revision,options.revision)
  await reply("Could we link the two records instead?")
  const more = await wait(options.revision)
  assert.equal(more.answers.length,0)
  assert.equal(more.discussion.at(-1).reply,"Could we link the two records instead?")
  await frame.getByRole("status").filter({hasText:"Thinking…"}).waitFor()
  const delays = await frame.locator(".loading").evaluate(el=>el.getAnimations({subtree:true})
    .filter(animation=>animation.effect.getTiming().iterations === Infinity)
    .map(animation=>animation.effect.getTiming().delay))
  assert.equal(new Set(delays).size,3)
  await screenshot(page,"thinking")
  assert.equal(await choose.count(),0)
  const final = await ask(more.revision,{
    question:"What should the team edit?", context:"We can keep the original request intact and link a separate draft to it.",
    choices:["Edit the request","Edit a linked draft"]
  })
  await page.setViewportSize({width:320,height:760})
  assert.ok(await frame.locator("html").evaluate(el=>el.scrollWidth <= el.clientWidth))
  assert.ok(await frame.getByText("Both the customer and the team.").isVisible())
  assert.ok(await frame.getByText(first.current.question).isVisible())
  assert.equal(await frame.locator("details").count(),0)
  // The embedded panel can finish resizing after the host's first frames.
  await t.waitFor(async () => {
    const replyBox = await input.boundingBox()
    const decision = await frame.getByRole("group",{name:"Choose a direction"}).boundingBox()
    assert.ok(replyBox.y - (decision.y + decision.height) >= 16)
    assert.ok(replyBox.y >= 0 && replyBox.y + replyBox.height <= 760)
  })
  await screenshot(page,"discussion-mobile")
  await page.setViewportSize({width:720,height:760})
  await screenshot(page,"discussion")
  assert.ok(await frame.getByText("Could we link the two records instead?").isVisible())
  await frame.getByRole("button",{name:"Edit a linked draft"}).click()
  const chosen = await wait(final.revision)
  assert.equal(chosen.answers.length,1)
  assert.equal(chosen.answers[0].text,"Edit a linked draft")
  assert.equal(chosen.answers[0].discussion.length,4)
  assert.equal(chosen.current,null)
  await call("plan_questions",{session,revision:chosen.revision,questions:[followUp]})
  await frame.getByRole("heading",{name:followUp.question}).waitFor()
  await frame.getByRole("button",{name:"History"}).click()
  const saved = frame.getByRole("listitem")
  assert.ok(await saved.getByText("Edit a linked draft",{exact:true}).isVisible())
  assert.equal(await saved.getByRole("group").count(),0)
  assert.equal(await saved.getByText("What should the team edit?").count(),0)
  await saved.getByRole("button",{name:"Change Edit a linked draft"}).click()
  assert.ok(await frame.getByText("Both the customer and the team.").isVisible())
  assert.ok(await frame.getByText("Could we link the two records instead?").isVisible())
  assert.ok(await frame.getByPlaceholder("Keep discussing…").isVisible())
  assert.equal(await frame.getByRole("button",{name:"Edit a linked draft"}).getAttribute("aria-current"),"true")
  await frame.getByRole("button",{name:"Cancel",exact:true}).click()
  assert.ok(await saved.getByText("Edit a linked draft",{exact:true}).isVisible())
  assert.equal(await frame.getByText("Both the customer and the team.").count(),0)
  await frame.getByRole("button",{name:"Back"}).click()
  await frame.getByRole("button",{name:"Previous"}).click()
  await frame.getByRole("button",{name:"Edit the request"}).click()
  const revised = await call("wait_for_answer",{session,after:chosen.revision+1})
  assert.equal(revised.answers.at(-1).text,"Edit the request")
  await call("review_interview",{session,revision:revised.revision,summary:"The team edits the request.",
    topics:["Which fields can change","Recovering an edit","Who sees previous edits"]})
  await frame.getByRole("button",{name:"Wrap up"}).click()
  await frame.getByRole("heading",{name:"Review your decisions"}).waitFor()
  assert.equal(await frame.getByRole("listitem").count(),0)
  assert.ok(await frame.getByText("The team edits the request.",{exact:true}).isVisible())
  await frame.getByRole("button",{name:"History (1)"}).click()
  assert.equal(await frame.getByRole("listitem").count(),1)
  assert.ok(await frame.getByText("Edit the request",{exact:true}).isVisible())
  assert.equal(await saved.getByText("What should the team edit?").count(),0)
  assert.equal(await frame.getByText("Could we link the two records instead?").count(),0)
  await saved.getByRole("button",{name:"Change Edit the request"}).click()
  assert.ok(await frame.getByText("Could we link the two records instead?").isVisible())
  await frame.getByRole("button",{name:"Cancel",exact:true}).click()
  await frame.getByRole("button",{name:"Back"}).click()
  assert.ok(await frame.getByRole("button",{name:"Confirm decisions"}).isVisible())
})

test("the Danish fallback restores an open conversation and lets the user keep talking", async t => {
  const {page,dir} = await setup(t,"da-DK","dark")
  const {url,store,session} = await browserTab(t,dir,{...sample,skill:"bbq-with-docs"})
  const cli = (name, data) => JSON.parse(execFileSync(process.execPath,[join(dist,"bbq.cjs"),name],{
    env:{BBQ_DATA:dir,CODEX_THREAD_ID:"test"}, input:JSON.stringify({session,...data})
  }))
  await page.setViewportSize({width:375,height:720})
  await page.goto(url)
  const input = page.getByRole("textbox")
  const idea = "Kan vi tale om det? " + "En længere forklaring. ".repeat(60).trim()
  await input.fill(idea)
  await input.press("Enter")
  await page.getByRole("button",{name:"Historik"}).click()
  const pending = store.read(session)
  const chat = cli("discuss_question",{
    revision:pending.revision,answerId:pending.answers[0].id,
    question:"Hvilken løsning passer bedst?",choices:["Gem et udkast","Behold forespørgslen"]
  })
  await page.getByRole("group",{name:"Codex"}).getByText(chat.current.question).waitFor()
  assert.ok(await page.getByText(idea).isVisible())
  assert.ok(await page.getByPlaceholder("Fortsæt samtalen…").isVisible())
  await continueLater(page,"da")
  const stopped = store.read(session)
  cli("resume_interview",{skill:"bbq-with-docs",revision:stopped.revision})
  await page.reload()
  await page.getByRole("group",{name:"Codex"}).getByText(chat.current.question).waitFor()
  assert.ok(await page.getByText(idea).isVisible())
  await page.keyboard.press("ArrowUp")
  assert.ok(await input.evaluate(el=>document.activeElement===el))
  const paper = page.locator(".paper")
  const header = page.locator("header")
  const top = (await header.boundingBox()).y
  await paper.evaluate(el=>el.scrollTo(0,0))
  await page.keyboard.insertText("En linje\n".repeat(8))
  await assertChatAtBottom(page)
  assert.equal((await header.boundingBox()).y,top)
  assert.equal(await page.evaluate(()=>window.scrollY),0)
  assert.ok(await header.evaluate(el=>{
    const fade = getComputedStyle(el,"::after")
    return fade.backgroundImage.includes("gradient") && fade.pointerEvents === "none"
  }))
  await input.fill("")
  const text = "Hvad sker der med <b>originalen</b>?"
  await page.keyboard.insertText(text)
  await assertChatAtBottom(page)
  await page.getByRole("button",{name:"Send besked"}).click()
  await page.getByText(text).waitFor()
  const next = store.read(session)
  assert.equal(next.answers.length,0)
  assert.equal(next.discussion.at(-1).reply,text)
  assert.equal(await page.locator("b").count(),0)
  await paper.evaluate(el=>el.scrollTo(0,0))
  assert.ok(await paper.evaluate(el=>el.scrollTop === 0 && el.scrollHeight > el.clientHeight))
  cli("discuss_question",{revision:next.revision,question:"Skal originalen altid kunne findes?"})
  await page.getByPlaceholder("Svar…").waitFor()
  await waitForLayout(page)
  assert.equal(await paper.evaluate(el=>el.scrollTop),0)
  assert.ok(await page.getByText(idea).isVisible())
  assert.equal(await page.getByRole("button",{name:"Gem et udkast"}).count(),0)
  await page.getByRole("button",{name:"Spring over"}).click()
  await page.getByText("Sprunget over",{exact:true}).waitFor()
  assert.ok(await page.getByRole("listitem").getByText(sample.questions[0].question,{exact:true}).isVisible())
  assert.equal(await page.getByText(idea).count(),0)
  assert.equal(store.read(session).answers[0].kind,"skip")
})

test("Claude sessions name Claude and its slash commands, fit an inline host and stay neutral in an unknown harness", async t => {
  const {page,dir} = await setup(t)
  const claude = await connectClient(t, dir, "claude-code")
  const empty = await claude.callTool({name:"show_interview",arguments:{}})
  assert.deepEqual(empty.structuredContent,{empty:true,host:{name:"Claude",sign:"/"}})
  const {session} = (await claude.callTool({name:"start_interview",arguments:sample})).structuredContent
  const shown = await claude.callTool({name:"show_interview",arguments:{session}})
  const {frame} = await appHost(page,claude,shown)
  await frame.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  await page.evaluate(() => {
    const frame = document.querySelector("iframe")
    frame.style.height = "200px"
    frame.contentWindow.postMessage({jsonrpc:"2.0",method:"ui/notifications/host-context-changed",params:{displayMode:"inline"}},"*")
  })
  await frame.locator(":root[data-inline]").waitFor()
  assert.equal(await frame.locator("main").evaluate(node => node.offsetHeight),640)
  await continueLater(frame)
  await frame.getByText("/bbq resume " + session,{exact:true}).waitFor()
  assert.equal(await frame.getByText(/Codex|\$bbq/).count(),0)
  const other = await connectClient(t, dir, "some-mcp-client")
  const {revision} = (await other.callTool({name:"wait_for_answer",arguments:{session}})).structuredContent
  const resumed = await other.callTool({name:"resume_interview",arguments:{session,revision}})
  assert.equal("host" in resumed.structuredContent,false)
  // The new interviewer is unnamed, so the reopened panel uses neutral wording.
  const reopened = await other.callTool({name:"show_interview",arguments:{session}})
  assert.equal("host" in reopened.structuredContent,false)
  await page.evaluate(() => document.querySelector("iframe").remove())
  const again = await page.context().browser().newPage()
  const {frame:neutral} = await appHost(again,other,reopened)
  await continueLater(neutral)
  await neutral.getByText("bbq resume " + session,{exact:true}).waitFor()
  assert.equal(await neutral.getByText(/Codex|Claude/).count(),0)
})

test("watch stays quiet until the interview changes", async t => {
  const dir = mkdtempSync(join(tmpdir(),"bbq-watch-"))
  const store = openStore(dir)
  t.after(() => { store.close(); rmSync(dir,{recursive:true,force:true}) })
  const {session,revision,current} = store.create(sample)
  const run = after => promisify(execFile)(process.execPath,[join(dist,"bbq.cjs"),"watch",session,...after],{env:{BBQ_DATA:dir}})
  await assert.rejects(run([]))
  const watching = run([String(revision)])
  let finished = false
  watching.then(() => { finished = true })
  // Outlast the 4.5 seconds after which a single wait reports an unopened panel.
  await new Promise(resolve => setTimeout(resolve,5500))
  assert.equal(finished,false)
  store.interact(session,{kind:"yes",id:current.id})
  const state = JSON.parse((await watching).stdout)
  assert.equal(state.revision,revision + 1)
  assert.equal(state.answers.length,1)
})

test("the harness is named from its own details and never from an identifier", () => {
  assert.deepEqual(identify({name:"claude-code",title:"Claude Code"}),{name:"Claude",sign:"/"})
  assert.deepEqual(identify({name:"codex-mcp-client"}),{name:"Codex",sign:"$"})
  assert.deepEqual(identify({name:"zed-client",title:"Zed"}),{name:"Zed",sign:""})
  assert.deepEqual(identify({name:"Visual Studio Code"}),{name:"Visual Studio Code",sign:""})
  for (const client of [undefined,{},{name:"some-mcp-client"}]) assert.equal(identify(client),undefined)
  assert.equal(identifyShell({CODEX_THREAD_ID:"1"}).name,"Codex")
  assert.equal(identifyShell({CLAUDECODE:"1"}).name,"Claude")
  assert.equal(identifyShell({AI_AGENT:"claude-code_agent"}).name,"Claude")
  assert.equal(identifyShell({}),undefined)
})

function projectCli(dir) {
  return (name,input) => JSON.parse(execFileSync(process.execPath,[join(dist,"bbq.cjs"),name], {
    cwd:dir,env:{BBQ_DATA:dir},input:JSON.stringify(input)
  }))
}

// An idle desktop checkbox is transparent but still in the tab order.
async function guidanceControls(card) {
  return card.evaluate(el=>{
    const visible = selector => el.querySelector(selector).checkVisibility({checkOpacity:true,checkVisibilityCSS:true})
    return {icon:visible(".guidance-icon svg"),check:visible(".guidance-check")}
  })
}

async function selectGuidance(page, change) {
  const [response] = await Promise.all([
    page.waitForResponse(r=>r.url().endsWith("/action") && r.request().postDataJSON().kind==="select_guidance"),
    change()
  ])
  const panel = await response.json()
  assert.ok(!panel.conflict)
  return panel.guidanceChanges.map(change=>change.selected)
}

test("project rule checkboxes identify the destination and update only that file's setup choice", async t => {
  const {page,dir} = await setup(t,"en-US","light",phone)
  const run = projectCli(dir)
  const {url,store,session} = await browserTab(t,dir,{
    skill:"bbq",title:"Product setup",project:run("project").project,setup:{},questions:[]
  })
  const paths = ["AGENTS.md",".cursor/rules/api/permission-checks.mdc"]
  const anchor = "Test denied access."
  const cursorRule = "---\nglobs: src/access/**\nalwaysApply: false\n---\n"+anchor
  run("review-setup",{session,revision:store.read(session).revision,findings:[anchor],
    sources:paths.map(path=>({path,role:"rules",audience:"all",access:"managed"})),
    lessons:paths.map((path,i)=>({path,role:"rules",anchor,after:i ? cursorRule : anchor}))})
  await page.goto(url)
  await page.getByRole("button",{name:"Start setup"}).tap()
  await page.getByRole("switch",{name:"Show guidance changes"}).tap()
  const group = page.locator(".findings .guidance-group")
  assert.deepEqual(await group.locator(".rule-path").allTextContents(),paths)
  assert.deepEqual(await group.locator(".rule-text").allTextContents(),[anchor,cursorRule])
  const check = group.getByRole("checkbox",{name:/Project rule.*permission-checks\.mdc/})
  assert.ok(await check.isChecked())
  assert.deepEqual(await selectGuidance(page,()=>check.tap()),[true,false])
  const rows = page.locator(".managed > li")
  await rows.nth(1).filter({hasText:"when you save the first rule"}).waitFor()
  assert.match(await rows.first().innerText(),/Create AGENTS.md .*maintain project rules/)
  assert.ok(await page.locator(".recap").evaluate(el=>el.scrollWidth <= el.clientWidth))
  assert.deepEqual(await selectGuidance(page,()=>check.tap()),[true,true])
  await rows.nth(1).filter({hasText:"maintain project rules"}).waitFor()
})

test("review shows principles, goals and glossary entries under their decisions only on request", async t => {
  const {page,dir} = await setup(t,"en-US","dark")
  const run = projectCli(dir)
  writeFileSync(join(dir,"BBQ.md"),"| Source | Audience | BBQ access |\n| --- | --- | --- |\n" +
    "| [Principles](PRINCIPLES.md) | All agents | Edit |\n| [Goals](GOALS.md) | All agents | Edit |\n| [Glossary](GLOSSARY.md) | All agents | Edit |\n")
  writeFileSync(join(dir,"PRINCIPLES.md"),"# Principles\n\nRequire an account.\n")
  writeFileSync(join(dir,"GOALS.md"),"# Goals\n\nReach 70% completion.\n")
  const guest = "**Guest**:\nA shopper without an account."
  writeFileSync(join(dir,"GLOSSARY.md"),"# Glossary\n\n## Language\n\n"+guest+"\n")
  const decision = "Let guests pay first."
  const {url,store,session} = await browserTab(t,dir,{
    skill:"bbq-a-plan-document",title:"Checkout",project:run("project").project,
    questions:[{question:"When should we offer signup?",recommendation:"Offer signup after payment."}]
  })
  const answer = store.interact(session,{kind:"yes",id:store.read(session).current.id})
  const entries = [
    {role:"goals",anchor:"Measures",before:"Reach 70% completion.",after:"Reach 75% completion."},
    {role:"principles",anchor:decision,before:"Require an account.",after:""},
    {role:"principles",anchor:decision,after:"Prioritize completed orders."},
    {role:"glossary",anchor:decision,before:guest,after:"**Guest**:\nA shopper who checks out without signing in."},
    {role:"goals",after:"Keep refunds flat."}
  ]
  const {revision} = run("stage-lessons",{session,revision:answer.revision,
    lessons:entries.map(entry=>({answerIds:[answer.answers[0].id],entry}))})
  const summary = "# Checkout\n\n## Decisions\n\n- "+decision+"\n- Send receipts.\n\n## Measures\nCount orders.\n\n## Checks\nTest payments."
  const planPath = "checkout.md"
  store.publish({session,revision,summary,planPath,topics:changeTopics})
  await page.goto(url)
  await page.getByRole("button",{name:"Wrap up"}).click()
  const toggle = page.getByRole("switch",{name:"Show guidance changes"})
  const review = page.getByRole("region",{name:"Review your plan",exact:true})
  const save = review.getByRole("button",{name:"Save guidance and stop"})
  const cards = review.locator(".guidance-card")
  const count = toggle.locator(".guidance-count")
  assert.equal(await toggle.getAttribute("aria-checked"),"false")
  assert.equal(await save.count(),0)
  assert.equal(await count.textContent(),"5 of 5 selected")
  assert.equal(await count.getAttribute("aria-live"),"polite")
  assert.equal(await toggle.getAttribute("aria-describedby"),await count.getAttribute("id"))
  assert.ok(await cards.first().isHidden())
  await toggle.press("Space")
  await cards.first().waitFor()
  assert.equal(await cards.count(),5)
  assert.equal(await review.getByRole("checkbox").count(),5)
  assert.equal(await cards.locator('input[type="checkbox"]:checked').count(),5)
  assert.equal(await page.getByRole("button",{name:/Clear all|Select all/i}).count(),0)
  const definition = cards.filter({hasText:"A shopper who checks out without signing in."})
  assert.deepEqual(await definition.locator("strong").allTextContents(),["Guest"])
  assert.equal(await definition.locator("del .markdown").textContent(),"A shopper without an account.")
  assert.equal(await definition.locator("ins .markdown").textContent(),"A shopper who checks out without signing in.")
  const content = await review.innerText()
  assert.match(content,/Let guests pay first.*Require an account.*Prioritize completed orders.*Send receipts/s)
  assert.match(content,/Count orders.*Reach 70%.*Reach 75%.*Test payments/s)
  const revised = cards.filter({hasText:"Reach 75%"})
  assert.match(await revised.locator("del").textContent(),/Reach 70%/)
  assert.match(await revised.locator("ins").textContent(),/Reach 75%/)
  assert.ok(await cards.filter({hasText:"Keep refunds flat."}).locator("ins").isVisible())
  assert.match(content,/Offer signup after payment.*Keep refunds flat/s)
  const removal = cards.filter({hasText:"Require an account."})
  assert.equal(await removal.locator("ins").count(),0)
  assert.equal(await removal.locator("del").evaluate(el=>getComputedStyle(el).textDecorationLine),"line-through")
  for (const [card,role,action,passage] of [
    [removal,"Principle","Removed","Require an account"],
    [revised,"Goal","Replacement","Reach 75% completion"],
    [definition,"Glossary","Replacement","Guest"],
    [cards.last(),"Goal","Added","Keep refunds flat"]
  ]) {
    for (const name of [role,action,passage]) assert.equal(await card.getByRole("checkbox",{name}).count(),1,name)
  }
  await page.mouse.move(0,0)
  await waitForLayout(page)
  assert.deepEqual(await guidanceControls(removal),{icon:true,check:false})
  const colors = await cards.locator(".guidance-icon").evaluateAll(icons=>icons.map(icon=>getComputedStyle(icon).color))
  assert.equal(new Set(colors).size,3)
  assert.ok(await cards.evaluateAll(rows=>rows.every(row=>getComputedStyle(row).borderWidth==="0px")))
  const background = await removal.evaluate(el=>getComputedStyle(el).backgroundColor)
  await screenshot(page,"guidance-cards")
  await removal.locator(".guidance-wording").hover()
  await waitForLayout(page)
  assert.deepEqual(await guidanceControls(removal),{icon:false,check:true})
  for (const [card,name] of [[removal,"Principle"],[revised,"Goal"],[definition,"Glossary"]]) {
    const check = card.getByRole("checkbox")
    // Scrolling the review dismisses open tooltips.
    await check.scrollIntoViewIfNeeded()
    await waitForLayout(page)
    await check.hover()
    const tip = page.getByRole("tooltip",{name})
    await tip.waitFor()
    assert.equal(await card.locator(".guidance-icon").evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)")
    const box = await check.boundingBox()
    const label = await tip.boundingBox()
    assert.ok(label.x <= box.x + box.width/2 && label.x + label.width >= box.x + box.width/2)
    assert.ok(label.y + label.height <= box.y || label.y >= box.y + box.height)
    assert.ok(await toggle.locator(".guidance-count").isVisible())
    await page.keyboard.press("Escape")
    await page.getByRole("tooltip").waitFor({state:"hidden"})
  }
  await selectGuidance(page,()=>removal.getByRole("checkbox").click())
  await count.filter({hasText:"4 of 5 selected"}).waitFor()
  await waitForLayout(page)
  assert.deepEqual(await guidanceControls(removal),{icon:false,check:true})
  assert.ok(!await removal.getByRole("checkbox").isChecked())
  await page.mouse.move(0,0)
  await waitForLayout(page)
  assert.deepEqual(await guidanceControls(removal),{icon:true,check:false})
  assert.deepEqual(await removal.evaluate(el=>{
    const style = getComputedStyle(el)
    return [style.opacity,style.filter,style.backgroundColor,style.borderWidth]
  }),["0.35","grayscale(1)",background,"0px"])
  await page.setViewportSize({width:520,height:520})
  await toggle.focus()
  await page.keyboard.press("Shift+Tab")
  assert.ok(await save.evaluate(el=>document.activeElement===el))
  await cards.last().scrollIntoViewIfNeeded()
  await waitForLayout(page)
  await page.keyboard.press("Shift+Tab")
  const last = cards.last().getByRole("checkbox")
  assert.ok(await last.evaluate(el=>document.activeElement===el))
  await page.getByRole("tooltip").filter({hasText:"Goal"}).waitFor()
  await waitForLayout(page)
  assert.deepEqual(await guidanceControls(cards.last()),{icon:false,check:true})
  await page.keyboard.press("Escape")
  const top = await review.evaluate(el=>el.scrollTop)
  assert.ok(top>0)
  const selected = await selectGuidance(page,()=>page.keyboard.press("Space"))
  assert.deepEqual(selected,[true,false,true,true,false])
  await count.filter({hasText:"3 of 5 selected"}).waitFor()
  await waitForLayout(page)
  assert.ok(await last.evaluate(el=>document.activeElement===el && !el.checked))
  assert.equal(await review.evaluate(el=>el.scrollTop),top)
  const input = page.getByPlaceholder("Request a change…")
  await input.fill("Keep the current guidance.")
  await selectGuidance(page,()=>revised.getByRole("checkbox").click())
  await count.filter({hasText:"2 of 5 selected"}).waitFor()
  await toggle.click()
  assert.equal(await cards.count(),0)
  assert.equal(await count.innerText(),"2 of 5 selected")
  await toggle.click()
  assert.equal(await cards.locator("input:checked").count(),2)
  await page.getByRole("button",{name:"History (1)"}).click()
  await page.getByRole("button",{name:"Back"}).click()
  assert.equal(await toggle.getAttribute("aria-checked"),"true")
  assert.ok(await revised.isVisible())
  assert.ok(!await revised.getByRole("checkbox").isChecked())
  assert.equal(await input.inputValue(),"Keep the current guidance.")
  await input.press("Enter")
  await page.getByText("Keep the current guidance.").waitFor()
  store.publish({session,revision:store.read(session).revision,summary,planPath})
  await review.waitFor()
  assert.equal(await toggle.count(),0)
  assert.equal(await cards.count(),0)
  await page.getByRole("button",{name:"Confirm plan"}).click()
  await page.getByRole("heading",{name:"Plan confirmed"}).waitFor()
  assert.equal(store.read(session).summary,summary)
})

async function openGuidanceUpdate(t) {
  const {page,dir} = await setup(t)
  const run = projectCli(dir)
  writeFileSync(join(dir,"BBQ.md"),"| Source | Audience | BBQ access |\n| --- | --- | --- |\n| [Goals](GOALS.md) | All agents | Edit |\n")
  writeFileSync(join(dir,"GOALS.md"),"# Goals\n")
  const planPath = "checkout.md"
  const planEdits = [{before:"Require signup.",after:"Allow guest checkout."}]
  const {url,store,session} = await browserTab(t,dir,{
    skill:"bbq-a-plan-document",title:"Checkout",project:run("project").project,
    existingPlan:{path:planPath,markdown:"# Checkout\n\n## Decisions\n\n- Require signup.\n"},
    questions:[{question:"Who can check out?",recommendation:"Allow guest checkout."}]
  })
  const reply = store.interact(session,{kind:"yes",id:store.read(session).current.id})
  const goals = ["Improve completion.","Reduce abandoned carts.","Keep refunds flat."]
  const {revision} = run("stage-lessons",{session,revision:reply.revision,
    lessons:goals.map(after=>({answerIds:[reply.answers[0].id],entry:{role:"goals",after}}))})
  store.publish({session,revision,planPath,planEdits,topics:changeTopics})
  await page.goto(url)
  await page.getByRole("button",{name:"Wrap up"}).click()
  await page.locator(".plan-edits summary").click()
  const toggle = page.getByRole("switch",{name:"Show guidance changes"})
  await toggle.click()
  const checks = page.getByRole("checkbox")
  const save = page.getByRole("button",{name:"Save guidance and stop"})
  const confirm = page.getByRole("button",{name:"Confirm update"})
  return {page,store,session,reply,planEdits,toggle,checks,save,confirm}
}

test("rapid guidance choices leave the plan diff open and can confirm with no guidance", async t => {
  const {page,store,session,reply,planEdits,toggle,checks,save,confirm} = await openGuidanceUpdate(t)
  const sent = []
  const release = Promise.withResolvers()
  await page.route("**/action",async route=>{
    const request = route.request().postDataJSON()
    if (request.kind === "select_guidance") {
      sent.push(request)
      if (sent.length === 1) await release.promise
    }
    await route.continue()
  })
  // Hold the first request while the user changes two more checkboxes.
  try {
    await Promise.all([
      page.waitForRequest(req=>req.url().endsWith("/action") && req.postDataJSON().kind==="select_guidance"),
      checks.nth(0).click()
    ])
    await checks.nth(1).click()
    assert.ok(await save.isDisabled())
    assert.ok(await confirm.isDisabled())
    await checks.nth(2).click()
    assert.equal(sent.length,1)
  } finally { release.resolve() }
  await toggle.locator(".guidance-count").filter({hasText:"0 of 3 selected"}).waitFor()
  await page.locator(".review .primary:enabled").waitFor()
  assert.deepEqual(sent.at(-1).selected,[])
  assert.ok(sent.at(-1).revision > sent[0].revision)
  assert.equal(await page.getByRole("alert").count(),0)
  assert.ok(await page.locator(".plan-edits[open]").isVisible())
  assert.ok(await save.isDisabled())
  const panel = store.interact(session,{kind:"read"})
  assert.deepEqual(panel.guidanceChanges.map(change=>change.selected),[false,false,false])
  assert.deepEqual(panel.answers,reply.answers)
  assert.deepEqual(panel.planEdits,planEdits)
  await page.reload()
  await toggle.locator(".guidance-count").filter({hasText:"0 of 3 selected"}).waitFor()
  await confirm.click()
  await page.getByRole("heading",{name:"Plan update confirmed"}).waitFor()
  assert.equal(store.read(session).done,true)
})

test("a failed guidance selection blocks approval until the panel rereads the choices and allows a retry", async t => {
  const {page,store,session,toggle,checks,save,confirm} = await openGuidanceUpdate(t)
  const count = toggle.locator(".guidance-count")
  const notice = page.getByRole("alert")
  const release = Promise.withResolvers()
  let rejected = false
  await page.route("**/action",async route=>{
    const {kind} = route.request().postDataJSON()
    if (kind === "select_guidance" && !rejected) {
      rejected = true
      return route.fulfill({status:503})
    }
    if (kind === "read" && rejected) await release.promise
    await route.continue()
  })
  try {
    await Promise.all([
      page.waitForRequest(req=>rejected && req.url().endsWith("/action") && req.postDataJSON().kind==="read"),
      checks.first().click()
    ])
    await notice.getByRole("button",{name:"Retry"}).waitFor()
    assert.ok(await save.isDisabled())
    assert.ok(await confirm.isDisabled())
    assert.equal(await count.textContent(),"2 of 3 selected")
    assert.ok(!await checks.first().isChecked())
    // Another tab changed the selection. Reverting the failed click alone would show all three.
    const panel = store.interact(session,{kind:"read"})
    const result = store.interact(session,{kind:"select_guidance",revision:panel.revision,selected:[panel.guidanceChanges[0].id]})
    assert.ok(!result.conflict)
  } finally { release.resolve() }
  await notice.filter({hasText:"This step has changed."}).waitFor()
  assert.deepEqual(await checks.evaluateAll(inputs=>inputs.map(input=>input.checked)),[true,false,false])
  assert.equal(await count.textContent(),"1 of 3 selected")
  assert.ok(await save.isEnabled())
  assert.ok(await confirm.isEnabled())
  const selected = await selectGuidance(page,()=>checks.first().click())
  await notice.waitFor({state:"hidden"})
  assert.deepEqual(selected,[false,false,false])
  assert.equal(await count.textContent(),"0 of 3 selected")
})

test("a narrow phone keeps saved guidance checked and counts only pending choices", async t => {
  const {page} = await setup(t,"en-US","light",{...phone,viewport:{width:320,height:568}})
  const session = crypto.randomUUID()
  const state = {
    session,skill:"bbq",revision:9,reviewRevision:4,title:"Checkout",current:null,answers:[],ready:0,
    summary:"Let guests pay first.",canSaveLessons:true,guidanceChanges:[
      {id:crypto.randomUUID(),role:"principles",before:"Require an account.",after:"",selected:true,saved:true},
      {id:crypto.randomUUID(),role:"goals",after:"Keep refunds flat.",selected:false,saved:false},
      {id:crypto.randomUUID(),role:"goals",after:"Improve completion.",selected:false,saved:false}
    ]
  }
  const client = {
    readResource:async()=>({contents:[{mimeType:"text/html;profile=mcp-app",text:html}]}),
    callTool:async()=>({structuredContent:state})
  }
  const {frame,calls} = await appHost(page,client,{structuredContent:{session}})
  const toggle = frame.getByRole("switch",{name:"Show guidance changes"})
  const count = toggle.locator(".guidance-count")
  await count.filter({hasText:"1 saved, 0 of 2 selected"}).waitFor()
  assert.equal(await toggle.getAttribute("aria-checked"),"true")
  assert.ok(await toggle.evaluate(el=>el.scrollWidth <= el.clientWidth))
  const saved = frame.locator(".guidance-card").filter({hasText:"Require an account."})
  const check = saved.getByRole("checkbox")
  assert.ok(await saved.getByText("Saved",{exact:true}).isVisible())
  assert.ok(await check.isChecked())
  assert.ok(await check.isDisabled())
  assert.equal(await frame.getByRole("checkbox",{checked:false,disabled:false}).count(),2)
  assert.ok(await frame.getByRole("button",{name:"Save guidance and stop"}).isDisabled())
  await check.tap({force:true})
  await toggle.tap()
  assert.equal(await count.textContent(),"1 saved, 0 of 2 selected")
  await toggle.tap()
  assert.ok(await check.isChecked())
  assert.equal(calls.includes("interview_panel"),false)
})

test("phone setup keeps each checkbox separate from its guidance tooltip", async t => {
  const {page,dir} = await setup(t,"en-US","light",phone)
  const client = await connectClient(t,dir,"codex")
  const run = projectCli(dir)
  const {session,revision} = (await client.callTool({name:"start_interview",arguments:{
    project:run("project").project,setup:{},title:"Checkout",questions:[]
  }})).structuredContent
  const findings = ["Improve guest checkout.","Keep return policies unchanged."]
  run("review-setup",{session,revision,findings,
    sources:[
      {role:"goals",access:"managed",path:"GOALS.md",audience:"all"},
      {role:"principles",access:"managed",path:"PRINCIPLES.md",audience:"all"}
    ],
    lessons:[
      {role:"goals",anchor:findings[0],after:"Complete 75% of guest checkouts."},
      {role:"principles",anchor:findings[0],after:"Let guests pay first."},
      {role:"glossary",anchor:findings[0],after:"**Guest checkout**: A shopper places a one-time order without signing in."}
    ]})
  const {frame,calls} = await appHost(page,client,await client.callTool({name:"show_interview",arguments:{session}}))
  await frame.getByRole("button",{name:"Start setup"}).tap()
  const toggle = frame.getByRole("switch",{name:"Show guidance changes"})
  const count = toggle.locator(".guidance-count")
  await count.filter({hasText:"3 of 3 selected"}).waitFor()
  await toggle.tap()
  const recap = frame.getByRole("region",{name:"Review product setup"})
  const goal = recap.getByRole("button",{name:"Goal",exact:true})
  const check = recap.getByRole("checkbox",{name:/Complete 75%/})
  await goal.waitFor()
  assert.ok(await check.isChecked())
  assert.deepEqual(await guidanceControls(recap.locator(".guidance-card.goals")),{icon:true,check:true})
  assert.equal(await frame.getByRole("button",{name:"Save guidance and stop"}).count(),0)
  assert.match(await recap.innerText(),/Improve guest checkout.*Complete 75%.*Keep return policies/s)
  assert.ok(await recap.evaluate(el=>el.scrollWidth <= el.clientWidth))
  const [first,second] = await recap.locator(".guidance-card").evaluateAll(cards=>cards.map(card=>{
    const {top,height} = card.getBoundingClientRect()
    return {top,height}
  }))
  assert.ok(first.height <= 42 && second.height <= 42)
  assert.ok(second.top - first.top >= 44)
  const target = await goal.evaluate(el=>getComputedStyle(el,"::before").height)
  assert.equal(target,"44px")
  const actions = () => calls.filter(name=>name==="interview_panel").length
  const initial = actions()
  await goal.tap()
  await frame.getByRole("tooltip").filter({hasText:"Goal"}).waitFor()
  assert.equal(await goal.evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)")
  await goal.tap()
  await frame.getByRole("tooltip").waitFor({state:"hidden"})
  const glossary = recap.getByRole("button",{name:"Glossary"})
  await glossary.tap()
  await frame.getByRole("tooltip",{name:"Glossary"}).waitFor()
  assert.equal(await glossary.evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)")
  assert.equal(actions(),initial)
  assert.equal(await recap.locator("input:checked").count(),3)
  await check.tap()
  await count.filter({hasText:"2 of 3 selected"}).waitFor()
  await frame.locator(".review .primary:enabled").waitFor()
  assert.equal(actions(),initial+1)
  const panel = (await client.callTool({name:"read_panel",arguments:{session}})).structuredContent
  assert.deepEqual(panel.guidanceChanges.map(change=>change.selected),[false,true,true])
  await toggle.tap()
  await frame.getByRole("tooltip").waitFor({state:"hidden"})
  await goal.waitFor({state:"hidden"})
  await page.setViewportSize({width:320,height:568})
  await waitForLayout(frame)
  assert.ok(await count.isVisible())
  assert.equal(await count.textContent(),"2 of 3 selected")
  assert.ok(await toggle.evaluate(el=>el.scrollWidth <= el.clientWidth))
  await toggle.tap()
  assert.ok(!await check.isChecked())
  assert.ok(await recap.evaluate(el=>el.scrollWidth <= el.clientWidth))
  await goal.tap()
  await frame.getByRole("tooltip",{name:"Goal"}).waitFor()
  assert.ok(!await check.isChecked())
  await toggle.tap()
  assert.equal(actions(),initial+1)
  await frame.getByRole("button",{name:"Confirm setup"}).tap()
  await page.locator("iframe[data-close-requested]").waitFor()
})

test("reviewing an existing plan shows exact edits and the full plan before confirming an update", async t => {
  const {page,dir} = await setup(t)
  const planPath = "docs/plans/gateway.md"
  const planEdits = [
    {before:"- Alert support after 30 minutes.",after:"- Alert support after 15 minutes."},
    {before:"- Never switch providers after a timeout.",after:"- Never switch providers after a timeout.\n- Count downtime toward the deadline."},
    {before:'<img src="https://example.invalid/old">',after:""}
  ]
  const markdown = "# Staff pilot\n\n## Decisions\n\n" + planEdits[0].before +
    "\n" + planEdits[1].before + "\n\n## Checks\n\nTrigger one alert.\n\n" + planEdits[2].before
  const {url,store,session} = await browserTab(t,dir,{
    skill:"bbq-a-plan-document",title:"Payment routing",existingPlan:{path:planPath,markdown},
    questions:[{question:"When should support hear about delays?",recommendation:"After 15 minutes."}]
  })
  const {revision} = store.interact(session,{kind:"yes",id:store.read(session).current.id})
  store.publish({session,revision,planPath,planEdits,topics:["Timeouts","First alert","Escalation"]})
  await page.goto(url)
  await page.getByRole("button",{name:"Wrap up"}).click()
  const review = page.getByRole("region",{name:"Review plan changes"})
  await review.getByText(planPath,{exact:true}).waitFor()
  assert.equal(await page.locator("form button").count(),1)
  assert.deepEqual(await review.getByRole("listitem").allTextContents(),[
    "Alert support after 15 minutes.","Never switch providers after a timeout.","Count downtime toward the deadline."
  ])
  const changes = review.locator("summary").filter({hasText:"Changes"})
  assert.deepEqual(await changes.locator(".diff-counts > span").allTextContents(),["Added +2","Removed −2"])
  assert.ok(await review.locator("del").first().isHidden())
  await changes.press("Enter")
  await review.locator("details[open]").waitFor()
  assert.deepEqual(await review.locator("del").allTextContents(),["Removed " + planEdits[0].before,"Removed " + planEdits[2].before])
  assert.deepEqual(await review.locator("ins").allTextContents(),["Added " + planEdits[0].after,"Added - Count downtime toward the deadline."])
  assert.deepEqual(await review.locator("mark").allTextContents(),["30","15"])
  assert.equal(await review.locator("img").count(),0)
  assert.equal(store.read(session).done,false)
  const colors = () => review.locator("details").evaluate(el => ["del","ins","del mark","ins mark"]
    .map(selector => getComputedStyle(el.querySelector(selector)).backgroundColor))
  const light = await colors()
  assert.equal(new Set(light).size,4)
  await page.emulateMedia({colorScheme:"dark"})
  await waitForLayout(page)
  const dark = await colors()
  assert.equal(new Set(dark).size,4)
  assert.notEqual(dark[0],light[0])
  assert.notEqual(dark[1],light[1])
  await page.getByRole("button",{name:"History (1)"}).click()
  await page.getByRole("button",{name:"Back"}).click()
  assert.ok(await review.locator("details[open]").isVisible())
  await page.setViewportSize({width:320,height:620})
  await waitForLayout(page)
  assert.ok(await review.evaluate(el=>el.scrollWidth <= el.clientWidth))
  await page.getByRole("button",{name:"Confirm update"}).click()
  await page.getByRole("heading",{name:"Plan update confirmed"}).waitFor()
  assert.equal(store.read(session).done,true)
})

test("the plan panel renders Markdown as inert content and confirms the complete reviewed file", async t => {
  const {page, dir} = await setup(t)
  const client = await connectClient(t, dir, "codex")
  const call = async (name, args) => {
    const reply = await client.callTool({name, arguments:args})
    assert.ok(!reply.isError,JSON.stringify(reply.content).slice(0,500))
    return reply.structuredContent
  }
  const network = []
  await page.route("**/*",route => { network.push(route.request().url()); return route.abort() })
  const code = 'const charge = await gateway.charge({ key: attempt.id, amount: order.total });\n\nif (charge.status === "pending") {\n  return waitForCallback();\n}'
  const example = "```ts\n" + code + "\n```"
  const question = {
    question:"Should we reuse `attempt.id` after a timeout?",
    context:"The proposed call uses one key per attempt.\n\n" + example,
    recommendation:"Yes. Keep **the same key** until the gateway returns a final result.",
    why:"- A timeout can hide a successful charge.\n- A new key could charge the customer twice."
  }
  const fallback = {
    question:"May checkout switch providers after a timeout?",
    recommendation:"No. Do not switch providers while the charge is uncertain.",
    why:"The first charge may have succeeded."
  }
  const {session} = await call("start_interview",{skill:"bbq-a-plan-document",title:"New payment gateway",questions:[question,fallback]})
  const shown = await client.callTool({name:"show_interview",arguments:{session}})
  const {frame} = await appHost(page,client,shown)
  assert.equal(await frame.locator("h1 code").textContent(),"attempt.id")
  const pre = frame.getByRole("region",{name:"Code block ts"})
  assert.equal(await pre.locator("code").textContent(),code)
  assert.equal(await frame.locator("#recommendation strong").textContent(),"the same key")
  assert.equal(await frame.getByRole("listitem").count(),2)
  await screenshot(page,"plan-question")
  await pre.focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowUp")
  assert.ok(await pre.evaluate(el => el === document.activeElement))
  assert.equal((await call("wait_for_answer",{session})).answers.length,0)
  await frame.getByRole("button",{name:"Yes",exact:true}).click()
  const accepted = await call("wait_for_answer",{session,after:1})
  assert.equal(accepted.answers[0].text,question.recommendation)
  await frame.getByRole("button",{name:"No",exact:true}).click()
  const excluded = await call("wait_for_answer",{session,after:accepted.revision})
  assert.equal(excluded.answers[1].text,fallback.recommendation)
  const attack = '<img src="https://example.invalid/x" onerror="alert(1)">'
  const summary = "# Add a payment gateway\n\n## Decisions\n\n- **Confirmed.** Reuse the key after a timeout.\n" +
    "- **Ruled out.** Do not switch providers while the charge is uncertain.\n" +
    "- **Open.** Ask when to alert support before setting the timer.\n\n## Handle timeouts\n\n1. Reuse `attempt.id`.\n2. Verify the second provider receives no calls.\n\n" + example +
    "\n\n| Result | Action |\n| --- | --- |\n| Pending | Wait |\n| Paid | Finish |\n\n" + attack + "\n\n![image](https://example.invalid/x) [link](javascript:alert(1))"
  const planPath = "docs/plans/gateway.md"
  const next = await call("review_interview",{session, revision:excluded.revision, planPath, summary, topics:["Late callbacks","Charge retries","Repeat refunds"]})
  await frame.getByRole("button",{name:"Wrap up"}).click()
  const review = frame.getByRole("region",{name:"Review your plan",exact:true})
  await review.getByText(planPath,{exact:true}).waitFor()
  assert.ok(await review.getByRole("heading",{name:"Decisions",exact:true}).isVisible())
  assert.deepEqual(await review.locator("ul > li").allTextContents(),[
    "Confirmed. Reuse the key after a timeout.",
    "Ruled out. Do not switch providers while the charge is uncertain.",
    "Open. Ask when to alert support before setting the timer."
  ])
  assert.equal(await review.locator("pre code").textContent(),code)
  assert.equal(await review.getByRole("columnheader").count(),2)
  assert.equal(await review.locator("img, a, script").count(),0)
  assert.ok((await review.textContent()).includes(attack))
  assert.deepEqual(network,[])
  await screenshot(page,"plan-review")
  for (const [width,scale] of [[320,2],[320,1],[680,1]]) {
    await page.setViewportSize({width,height:620})
    await frame.locator("html").evaluate((root, scale) => root.style.fontSize = scale + "em",scale)
    await waitForLayout(frame)
    assert.ok(await review.evaluate(el => el.scrollWidth <= el.clientWidth))
    assert.ok(await review.evaluate(el => [...el.querySelectorAll("h2, h3")].every(h =>
      parseFloat(getComputedStyle(h).fontSize) < parseFloat(getComputedStyle(el.querySelector("h1")).fontSize))))
    assert.ok(await frame.getByRole("button",{name:"Confirm plan"}).isVisible())
  }
  await frame.getByRole("button",{name:"Confirm plan"}).click()
  await frame.getByRole("heading",{name:"Plan confirmed"}).waitFor()
  const saved = await call("wait_for_answer",{session,after:next.revision})
  assert.equal(saved.done,true)
  assert.equal(saved.summary,summary)
  assert.equal(saved.planPath,planPath)
})

test("open checklists let the user type in checked rows, keep adding and edit their saved answer", async t => {
  const {page,dir} = await setup(t,"en-US","dark",phone)
  const question = {
    question:"Which setup tasks should the artist handle in step one?",
    recommendation:"Let the artist set up their workspace and publish the page.",
    checklist:["Create the workspace","Publish the page","Set hours"],
    checklistAdd:{label:"Add a task",placeholder:"Task name"}
  }
  const {url,store,session} = await browserTab(t,dir,{title:"First artist walkthrough",questions:[question]})
  await page.goto(url)
  const add = page.getByRole("button",{name:"Add a task",exact:true})
  const editors = page.getByRole("textbox",{name:"New option",exact:true})
  const first = editors.first()
  const notes = page.locator("#other")
  const send = page.getByRole("button",{name:"Send answer",exact:true})
  await page.getByRole("checkbox",{name:"Publish the page"}).check()
  await notes.fill("Only for the first visit.")
  await add.click()
  assert.ok(await first.evaluate(el=>el.isContentEditable && el === document.activeElement))
  assert.equal(await first.getAttribute("aria-placeholder"),"Task name")
  assert.ok(await page.locator(".custom-option input").isChecked())
  assert.equal(await page.locator(".checklist label button").count(),0)
  const remove = page.getByRole("button",{name:"Delete option",exact:true})
  const target = await remove.boundingBox()
  const field = await first.boundingBox()
  assert.ok(target.x >= field.x + field.width && target.width >= 44 && target.height >= 44)
  const checkColor = () => first.evaluate(el=>getComputedStyle(el.previousElementSibling).accentColor)
  const selectedColor = await page.locator(".checklist label input").first().evaluate(el=>getComputedStyle(el).accentColor)
  assert.equal(await checkColor(),selectedColor)
  assert.ok(await first.evaluate(el=>getComputedStyle(el,"::before").color !== getComputedStyle(el).color))
  const actionStyle = el => {
    const {backgroundColor,color,fontSize,fontWeight} = getComputedStyle(el)
    return [backgroundColor,color,fontSize,fontWeight,getComputedStyle(el.querySelector("svg")).backgroundColor]
  }
  const standardAction = await page.getByRole("button",{name:"Skip",exact:true}).evaluate(actionStyle)
  assert.deepEqual(await add.evaluate(actionStyle),standardAction)
  assert.deepEqual(await remove.evaluate(actionStyle),standardAction)
  await setVisualViewport(page,{height:390})
  await waitForLayout(page)
  const bar = await page.locator(".response").boundingBox()
  const button = await add.boundingBox()
  assert.ok(button.y + button.height <= bar.y + 1)
  assert.ok((await first.boundingBox()).y >= (await page.locator(".paper").boundingBox()).y)
  await first.fill("Set hours")
  await waitForLayout(page)
  const withError = await add.boundingBox()
  assert.ok(withError.y + withError.height <= bar.y + 1)
  await setVisualViewport(page,{height:null})
  await first.fill("Send a test inquiry")
  assert.equal(await checkColor(),selectedColor)
  await first.press("ArrowUp")
  await first.press("ArrowRight")
  assert.ok(await first.evaluate(el=>el===document.activeElement))
  await first.click()
  assert.ok(await page.getByRole("checkbox",{name:"Send a test inquiry"}).isChecked())
  await first.press("Enter")
  assert.equal(await editors.count(),2)
  assert.ok(await editors.last().evaluate(el=>el===document.activeElement))
  assert.ok((await add.boundingBox()).y > (await editors.last().boundingBox()).y)
  const widths = await page.locator(".checklist label, .custom-option").evaluateAll(rows=>rows.map(row=>{
    const label=row.querySelector("span"), style=getComputedStyle(label)
    return [row.offsetHeight,label.getBoundingClientRect().x,style.fontSize,style.fontWeight,style.color]
  }))
  for (const size of widths.slice(1)) assert.deepEqual(size,widths[0])
  await screenshot(page,"inline-checklist")
  await editors.last().fill("Check the calendar")
  await page.getByRole("checkbox",{name:"Check the calendar"}).uncheck()
  await add.click()
  await editors.last().fill("Connect email")
  assert.equal(store.read(session).answers.length,0)
  await page.reload()
  await first.waitFor()
  assert.deepEqual(await editors.allTextContents(),["Send a test inquiry","Check the calendar","Connect email"])
  assert.ok(!await page.getByRole("checkbox",{name:"Check the calendar"}).isChecked())
  await page.getByRole("button",{name:"Delete option Check the calendar"}).click()
  await page.reload()
  await first.waitFor()
  assert.deepEqual(await editors.allTextContents(),["Send a test inquiry","Connect email"])
  assert.equal(await notes.inputValue(),"Only for the first visit.")
  await add.click()
  await send.click()
  const change = page.getByRole("button",{name:/^Change /})
  await change.waitFor()
  const answer = store.read(session).answers[0]
  assert.equal(answer.text,"- Publish the page\n- Send a test inquiry\n- Connect email\n\nOnly for the first visit.")
  assert.equal(answer.customCount,2)
  await change.click()
  await first.waitFor()
  assert.deepEqual(await editors.allTextContents(),["Send a test inquiry","Connect email"])
  assert.equal(await notes.inputValue(),"Only for the first visit.")
  await page.getByRole("checkbox",{name:"Publish the page"}).uncheck()
  await first.fill("Send a real inquiry")
  await page.getByRole("button",{name:"Delete option Connect email"}).press("Enter")
  assert.ok(await add.evaluate(el=>el===document.activeElement))
  await add.click()
  await editors.last().press("Backspace")
  assert.equal(await editors.count(),1)
  await send.click()
  await change.waitFor()
  assert.equal(store.read(session).answers[0].text,"- Send a real inquiry\n\nOnly for the first visit.")
  await change.click()
  await first.waitFor()
  assert.equal(await first.textContent(),"Send a real inquiry")
  assert.equal(await notes.inputValue(),"Only for the first visit.")
})

test("custom checklist text stays on one line and blank or invalid labels cannot be sent", async t => {
  const {page,dir} = await setup(t,"da-DK")
  const question = {
    question:"Hvilke kanaler?", recommendation:"Start med web.",
    checklist:["Web","App"], checklistAdd:{label:"Tilføj en kanal"}
  }
  const {url,store,session} = await browserTab(t,dir,{title:"Kanaler",questions:[question]})
  await page.goto(url)
  const add = page.getByRole("button",{name:"Tilføj en kanal"})
  await add.click()
  const editor = page.getByRole("textbox",{name:"Ny valgmulighed"})
  const send = page.locator(".send")
  assert.equal(await editor.getAttribute("aria-placeholder"),"Ny valgmulighed")
  const remove = page.getByRole("button",{name:"Slet valgmulighed",exact:true})
  const skipHeight = await page.getByRole("button",{name:"Spring over"}).evaluate(el=>el.offsetHeight)
  assert.equal(await add.evaluate(el=>el.offsetHeight),skipHeight)
  assert.deepEqual(await remove.evaluate(el=>[el.offsetWidth,el.offsetHeight]),[skipHeight,skipHeight])
  assert.equal(await add.locator("svg").evaluate(el=>el.clientWidth),18)
  assert.equal(await remove.locator("svg").evaluate(el=>el.clientWidth),16)
  assert.ok(await page.locator(".actions .primary").isVisible())
  await editor.fill("  web  ")
  assert.ok(await send.isDisabled())
  assert.ok(await page.getByText("Denne valgmulighed er allerede på listen.").isVisible())
  await page.getByRole("button",{name:"Slet valgmulighed web"}).click()
  assert.equal(await editor.count(),0)
  assert.equal(await page.locator(".checklist-error").textContent(),"")
  await add.click()
  await editor.fill("a".repeat(101))
  assert.ok(await send.isDisabled())
  await editor.fill("")
  await page.keyboard.insertText("I\nbutikken")
  assert.equal(await editor.textContent(),"I butikken")
  assert.ok(await send.isEnabled())
  await page.locator("#other").fill("a".repeat(7987))
  await editor.fill("I butikkerne")
  assert.ok(await send.isDisabled())
  await page.locator("#other").fill("")
  await editor.fill("I butikken")
  await editor.press("Enter")
  await send.click()
  await page.locator(".decisions").waitFor()
  assert.equal(store.read(session).answers[0].text,"- I butikken")
})

test("a checklist and multiline code survive draft recovery, history edits and discussion", async t => {
  const {page,dir} = await setup(t,"en-US","dark",phone)
  const question = {
    question:"Which channels need the new gateway at launch?",
    context:"| Channel | Today |\n| --- | --- |\n| Web | Cards |\n| App | Wallet |",
    checklist:["Web","Mobile app","In store"],
    recommendation:"Start with web checkout."
  }
  const {url,store,session} = await browserTab(t,dir,{skill:"bbq-a-plan-document",title:"Payment channels",questions:[question]})
  await page.goto(url)
  const web = page.getByRole("checkbox",{name:"Web"})
  const app = page.getByRole("checkbox",{name:"Mobile app"})
  const input = page.getByRole("textbox")
  await web.check()
  assert.equal(await page.locator(".checklist button, .checklist [contenteditable]").count(),0)
  await app.check()
  assert.equal(await page.getByRole("button",{name:"Accept",exact:true}).count(),0)
  await screenshot(page,"plan-checklist")
  await input.fill("Only for new orders.\n```")
  assert.equal(await page.locator("form button").count(),1)
  await input.press("Enter")
  await page.keyboard.insertText("if (newOrder) {")
  await input.press("Enter")
  await page.keyboard.insertText("  pay();")
  await input.press("Enter")
  await page.keyboard.insertText("}\n```")
  const code = "if (newOrder) {\n  pay();\n}"
  const note = "Only for new orders.\n```\n" + code + "\n```"
  assert.equal(await input.inputValue(),note)
  assert.equal(store.read(session).answers.length,0)
  await page.reload()
  assert.ok(await web.isChecked())
  assert.ok(await app.isChecked())
  assert.equal(await input.inputValue(),note)
  await page.getByRole("button",{name:"Send answer"}).click()
  await page.locator(".decisions pre").waitFor()
  assert.equal(store.read(session).answers[0].text,"- Web\n- Mobile app\n\n" + note)
  await page.getByRole("button",{name:/^Change /}).click()
  assert.ok(await web.isChecked())
  assert.equal(await input.inputValue(),note)
  await app.uncheck()
  await page.getByRole("button",{name:"Send answer"}).click()
  await page.locator(".decisions pre").waitFor()
  const state = store.read(session)
  assert.equal(state.answers[0].text,"- Web\n\n" + note)
  store.publish({session,revision:state.revision,answerId:state.answers[0].id,
    message:"Use the order flag.\n\n```js\nif (order.isNew) pay();\n```",choices:["Use the flag"]})
  await page.reload()
  assert.equal(await page.locator(".reply pre code").textContent(),code)
  assert.equal(await page.locator(".decision pre code").textContent(),"if (order.isNew) pay();")
  await screenshot(page,"plan-discussion")
})

test("borderless fenced code follows the panel theme and keeps filenames and snippets copyable", async t => {
  const {page,dir} = await setup(t)
  const fence = (label, text) => "```" + label + "\n" + text + "\n```"
  const snippet = [
    "// example-checkout.ts",
    "const payment = await gateway.lookup(order.id)",
    "",
    "// Keep the order open while we wait.",
    'if (payment.status === "pending") {',
    "  return checkAgain(15)",
    "}"
  ].join("\n")
  const question = {
    question:"When should checkout check the payment again?",
    context:fence("ts",snippet),
    recommendation:"Check again after 15 seconds.",
    why:"A delayed payment can still settle without another charge."
  }
  const {url,store,session} = await browserTab(t,dir,{skill:"bbq-a-plan-document",title:"Payment status",questions:[question]})
  await page.goto(url)
  const code = page.getByRole("region",{name:"Code block ts"}).locator("code")
  const palette = () => code.locator("span").evaluateAll(tokens => tokens.map(token => getComputedStyle(token).color))
  const checkSurface = async light => {
    const surface = await code.evaluate(node => {
      const block = node.closest(".code-block")
      const rgb = el => getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number)
      return {
        block:rgb(block), panel:rgb(node.closest(".interview")),
        border:getComputedStyle(block).borderWidth, text:block.textContent
      }
    })
    assert.equal(surface.text,snippet)
    assert.equal(surface.border,"0px")
    assert.ok(surface.block.every((c,i) => light ? c > surface.panel[i] : c < surface.panel[i]))
  }
  assert.equal(await code.textContent(),snippet)
  await checkSurface(true)
  const light = await palette()
  assert.ok(new Set(light).size >= 4)
  await screenshot(page,"syntax-light")
  await page.emulateMedia({colorScheme:"dark"})
  await waitForLayout(page)
  await checkSurface(false)
  const dark = await palette()
  assert.ok(dark.length === light.length && dark.every((color,index) => color !== light[index]))
  assert.equal(await code.textContent(),snippet)
  await screenshot(page,"syntax-dark")

  const markup = '<img src="https://example.invalid/x" onerror="alert(1)"> &amp; </code>'
  const blocks = [["html",markup],["diff","- old\n+ new"],["PY title","return True"],["unknown",markup],["",snippet]]
  const reply = blocks.map(([label, text]) => fence(label,text)).join("\n\n")
  await page.getByRole("textbox").fill(reply)
  await page.getByRole("button",{name:"Send answer"}).click()
  const history = page.locator(".decisions pre code")
  await history.first().waitFor()
  assert.equal(store.read(session).answers[0].text,reply)
  assert.deepEqual(await history.allTextContents(),blocks.map(([,text]) => text))
  assert.equal(await history.locator(":not(span)").count(),0)
  assert.deepEqual(await history.evaluateAll(nodes => nodes.map(node => node.childElementCount > 0)),[true,true,true,false,false])
  const diff = history.nth(1)
  assert.equal(await diff.innerText(),blocks[1][1])
  const rows = await diff.locator("span").evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor))
  assert.notEqual(rows[0],rows[1])
})

test("the setup welcome explains the three steps before showing any interview questions", async t => {
  const {page,dir} = await setup(t,"en-US","dark",{viewport:{width:692,height:570}})
  const {url,store,session} = await browserTab(t,dir,{
    ...sample,title:"Product setup",project:{directory:dir,version:"initial"},setup:{}
  })
  await page.goto(url)
  await page.getByRole("heading",{name:"Welcome to BBQ",level:1}).waitFor()
  assert.ok(await page.getByText("Save your team’s priorities for future chats.").isVisible())
  const steps = page.getByRole("listitem")
  assert.equal(await page.getByRole("heading").count(),1)
  assert.deepEqual(await steps.locator("p").allTextContents(),[
    "BBQ reads your project docs first.",
    "You choose which decisions to save.",
    "You review and approve file changes."
  ])
  assert.deepEqual(await steps.locator(".step-number").allTextContents(), ["01","02","03"])
  assert.deepEqual(await page.getByRole("button").allTextContents(),["Set up later","Start setup"])
  assert.equal(await page.getByRole("textbox").count(),0)
  assert.doesNotMatch(await page.locator("body").innerText(),/Product setup|Question 1|cancel|prepared|Skip/i)
  await screenshot(page,"setup-welcome")
  await page.keyboard.press("Enter")
  await page.getByRole("button",{name:"Start setup"}).press("Enter")
  await page.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  assert.equal(await page.locator("#step").innerText(),"Question 1")
  assert.equal(await page.locator(".welcome").count(),0)
  assert.equal(await page.locator(".setup-cover").count(),0)
  assert.ok(await page.getByText(sample.questions[1].question).isVisible())
  assert.deepEqual(store.read(session).answers,[])
  await page.reload()
  await page.getByRole("heading",{name:sample.questions[0].question}).waitFor()
  assert.equal(await page.getByText("Welcome to BBQ").count(),0)
})

test("the setup steps and both actions fit on a small phone and in a short desktop panel", async t => {
  const {page,dir} = await setup(t,"en-US","light",{reducedMotion:"reduce"})
  const {url} = await browserTab(t,dir,{...sample,project:{directory:dir,version:"initial"},setup:{}})
  await page.goto(url)
  await page.getByRole("button",{name:"Start setup"}).waitFor()
  for (const [colorScheme,cover] of [["light","day"],["dark","night"]]) {
    await page.emulateMedia({colorScheme})
    const image = await page.locator(".setup-cover").evaluate(el => getComputedStyle(el).backgroundImage)
    assert.ok(image.includes(readFileSync(`site/cover-${cover}.webp`, "base64")), `Embedded ${cover} cover`)
  }
  for (const viewport of [{width:884,height:334},{width:375,height:665},{width:320,height:568}]) {
    await page.setViewportSize(viewport)
    await waitForLayout(page)
    assert.ok(await page.locator(".paper").evaluate(el => {
      const {top,bottom} = el.getBoundingClientRect()
      return top >= 0 && bottom <= innerHeight && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight
    }), JSON.stringify(viewport))
  }
  // At double text size the steps can scroll, but both setup actions must stay usable.
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%" })
  await waitForLayout(page)
  assert.ok(await page.locator(".paper").evaluate(el => {
    const buttons = [...el.querySelectorAll(".welcome button")].map(button => button.getBoundingClientRect())
    return el.scrollWidth <= el.clientWidth && buttons.length === 2 &&
      buttons[0].bottom <= buttons[1].top && buttons[0].top >= 0 && buttons[1].bottom <= innerHeight
  }))
})

test("Danish setup on a phone can be deferred without an answer or a resume prompt", async t => {
  const {page,dir} = await setup(t,"en-US","light",{...phone,viewport:{width:320,height:568}})
  const client = await connectClient(t,dir,"codex")
  const {session} = (await client.callTool({name:"start_interview",arguments:{
    ...sample,language:"da",project:projectCli(dir)("project").project,setup:{}
  }})).structuredContent
  const {frame} = await appHost(page,client,await client.callTool({name:"show_interview",arguments:{session}}))
  await frame.getByRole("heading",{name:"Velkommen til BBQ"}).waitFor()
  assert.ok(await frame.getByText("Du vælger, hvilke beslutninger der skal gemmes.").isVisible())
  assert.ok(await frame.getByRole("button",{name:"Start opsætning"}).isVisible())
  assert.ok(await frame.locator(".paper").evaluate(el=>el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight))
  await frame.getByRole("button",{name:"Sæt op senere"}).tap()
  await page.locator("iframe[data-close-requested]").waitFor()
  assert.match(await frame.locator(".handoff").innerText(),/\$bbq-setup/)
  const end = (await client.callTool({name:"wait_for_answer",arguments:{session}})).structuredContent
  assert.ok(end.done && end.setupDeferred && !end.stopped)
  assert.deepEqual(end.answers,[])
  assert.equal(end.current,null)
  assert.deepEqual(end.ahead,[])
})

test("product setup reviews findings and access in plain language with one confirmation", async t => {
  const {page,dir} = await setup(t,"en-US","light",{viewport:{width:375,height:720}})
  const client = await connectClient(t,dir,"codex")
  const run = projectCli(dir)
  const {project} = run("project")
  const start = await client.callTool({name:"start_interview",arguments:{
    project,setup:{},skill:"bbq",title:"Checkout",questions:[{question:"Help other agents find this?",recommendation:"Yes.",agentFile:"AGENTS.md"}]
  }})
  const {session} = start.structuredContent
  const {frame} = await appHost(page,client,await client.callTool({name:"show_interview",arguments:{session}}))
  await frame.getByRole("button",{name:"Start setup"}).click()
  assert.equal(await frame.locator("#recommendation p code").textContent(),"AGENTS.md")
  assert.equal(await frame.locator("#recommendation pre code").textContent(),instruction)
  assert.ok(await frame.getByRole("button",{name:"No",exact:true}).isVisible())
  await screenshot(page,"setup-question")
  await frame.getByRole("button",{name:"Yes",exact:true}).click()
  assert.equal(await frame.locator(".decisions pre code").textContent(),instruction)
  await screenshot(page,"setup-answer")
  const {revision,answers} = (await client.callTool({name:"wait_for_answer",arguments:{session,after:1}})).structuredContent
  run("review-setup",{session,revision,findings:["Keep guest checkout visible."],sources:[
    {role:"principles",access:"managed",path:"PRINCIPLES.md",audience:"all"},
    {role:"goals",access:"managed",path:".bbq/docs/GOALS.md",audience:"bbq"}
  ],excluded:["GOALS.md"],linkAnswer:answers[0].id})
  const region = frame.getByRole("region",{name:"Review product setup"})
  await region.getByRole("heading",{name:"Files BBQ will maintain"}).waitFor()
  assert.match(await region.innerText(),/Create PRINCIPLES.md for all agents when you agree on a principle\./)
  assert.match(await region.innerText(),/Create .bbq\/docs\/GOALS.md for BBQ interviews only when you set a goal\./)
  assert.match(await region.innerText(),/Create GLOSSARY.md for all agents/)
  assert.match(await region.innerText(),/Instruction to add to AGENTS.md/)
  assert.doesNotMatch(await region.innerText(),/[\u00b7\u2022\u2014]/)
  assert.ok(await region.evaluate(el => [...el.querySelectorAll("h2")].every(h =>
    parseFloat(getComputedStyle(h).fontSize) < parseFloat(getComputedStyle(el.querySelector("h1")).fontSize))))
  assert.equal(await region.locator("pre code").textContent(),instruction)
  assert.equal(await region.locator("textarea").count(),0)
  assert.ok(await frame.getByPlaceholder("Request a change…").isVisible())
  await screenshot(page,"product-setup")
  await frame.getByRole("button",{name:"Confirm setup"}).click()
  await page.locator("iframe[data-close-requested]").waitFor()
  assert.match(await frame.locator(".handoff").innerText(),/^Setup confirmed\./)
  assert.equal(await frame.getByRole("heading").count(),0)
  assert.equal((await client.callTool({name:"wait_for_answer",arguments:{session}})).structuredContent.done,true)
})

test("BBQ Review opens directly on the current guidance and closes without a setup prompt", async t => {
  const {page,dir} = await setup(t)
  const client = await connectClient(t,dir,"codex")
  const run = projectCli(dir)
  writeFileSync(join(dir,"BBQ.md"),"| Source | Audience | BBQ access |\n| --- | --- | --- |\n| [Goals](GOALS.md) | All agents | Read only |\n| [Glossary](GLOSSARY.md) | All agents | Read only |\n")
  writeFileSync(join(dir,"GLOSSARY.md"),"# Glossary\n")
  const {project} = run("project")
  const {session,revision} = (await client.callTool({name:"start_interview",arguments:{
    project,setup:{},skill:"bbq",title:"Product guidance",questions:[]
  }})).structuredContent
  run("review-setup",{session,revision,current:true,findings:["Keep guest checkout visible."]})
  const {frame} = await appHost(page,client,await client.callTool({name:"show_interview",arguments:{session}}))
  const region = frame.getByRole("region",{name:"Review product guidance"})
  await region.getByText("Keep guest checkout visible.").waitFor()
  assert.ok(await region.getByText("GOALS.md is missing.").isVisible())
  assert.ok(await region.getByText("Read definitions from GLOSSARY.md for all agents.").isVisible())
  assert.ok(await frame.getByPlaceholder("Request a change…").isVisible())
  assert.equal(await frame.getByRole("button",{name:"Confirm setup"}).count(),0)
  await frame.getByRole("button",{name:"Close review"}).click()
  await page.locator("iframe[data-close-requested]").waitFor()
  assert.equal(await frame.locator(".handoff").innerText(),"Continue in chat.")
  assert.equal((await client.callTool({name:"wait_for_answer",arguments:{session}})).structuredContent.done,true)
})

test("setup requests closure immediately, even when another interview will follow", async t => {
  const {page,dir} = await setup(t)
  const store = openStore(dir)
  t.after(()=>store.close())
  const client = await connectClient(t,dir,"codex")
  const present = session => client.callTool({name:"show_interview",arguments:{session}})
  const begin = setup => store.create({title:"Checkout",skill:"bbq",project:{directory:dir,version:"v1"},questions:[],setup})
  const finish = (s,changed) => store.publish({session:s.session,revision:s.revision,summary:"BBQ.md",
    setupReview:{managed:[],references:[],excluded:[],findings:["Keep guest checkout visible."]},setupBatch:changed?[{}]:null})
  const pending = {skill:"bbq-a-plan-document",request:"Simplify checkout"}
  const start = begin({pending})
  finish(start,true)
  const {frame,show} = await appHost(page,client,await present(start.session))
  const closed = page.locator("iframe[data-close-requested]")
  const handoff = frame.locator(".handoff")
  await frame.getByRole("button",{name:"Start setup"}).click()
  await frame.getByRole("button",{name:"Confirm setup"}).click()
  await closed.waitFor()
  assert.equal(await handoff.innerText(),"Setup confirmed. You can close this tab and continue in chat.")
  assert.equal(await frame.locator(".loading").count(),0)
  assert.equal(await frame.getByRole("heading").count(),0)
  assert.deepEqual(store.read(start.session).setup.pending,pending)

  // A host can ignore the close request and reuse this tab for the next interview.
  await closed.evaluate(el => delete el.dataset.closeRequested)
  const original = store.create({...sample,skill:"bbq-a-plan-document"})
  await show(await present(original.session))
  await frame.getByRole("heading",{name:original.current.question}).waitFor()
  assert.ok(await handoff.isHidden())
  assert.equal(await page.locator("iframe").getAttribute("data-close-requested"),null)
  assert.ok(!store.read(original.session).done)

  const deferred = begin({pending})
  await show(await present(deferred.session))
  await frame.getByRole("button",{name:"Set up later"}).click()
  await closed.waitFor()
  assert.equal(await handoff.innerText(),"Continue in chat.")
  assert.deepEqual(store.read(deferred.session).setup.pending,pending)
  await closed.evaluate(el => delete el.dataset.closeRequested)

  const repeated = begin({})
  await show(await present(repeated.session))
  await frame.getByRole("heading",{name:"Welcome to BBQ"}).waitFor()
  finish(repeated,false)
  await closed.waitFor()
  assert.equal(await handoff.innerText(),"Continue in chat.")
  assert.equal(await frame.getByRole("heading").count(),0)
  assert.equal(await frame.getByRole("button").count(),0)
})

test("Danish Stop lets the user cancel discard and resume a docs interview with its draft", async t => {
  const {page,dir} = await setup(t,"da-DK","dark",{viewport:{width:360,height:720}})
  const store = openStore(dir)
  t.after(()=>store.close())
  const start = store.create({...sample,skill:"bbq-with-docs",project:{directory:dir,version:"v1"}})
  const {session,revision,answers} = store.interact(start.session,{kind:"yes",id:start.current.id})
  const stagedLessons = {items:[{answerIds:[answers[0].id],entry:{role:"principles",after:"Allow online cancellations."}}]}
  const staged = store.publish({session,revision,stagedLessons})
  const client = await connectClient(t,dir,"codex")
  const {frame} = await appHost(page,client,await client.callTool({name:"show_interview",arguments:{session}}))
  const stop = frame.locator("#stop")
  const options = frame.getByRole("dialog",{name:"Vælg, hvordan du vil stoppe"})
  const discard = options.getByRole("button",{name:"Stop og kassér"})
  await frame.getByRole("heading",{name:staged.current.question}).waitFor()
  await stop.press("Enter")
  await discard.waitFor()
  assert.equal(await stop.locator("svg").count(),1)
  assert.ok(await options.getByRole("button",{name:"Rund af"}).isVisible())
  assert.ok(await discard.evaluate(el=>document.activeElement===el))
  await page.keyboard.press("ArrowDown")
  assert.ok(await options.getByRole("button",{name:"Rund af"}).evaluate(el=>document.activeElement===el))
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("Enter")
  const confirm = frame.getByRole("dialog",{name:"Kassér interviewet?"})
  await confirm.waitFor()
  assert.ok(await confirm.getByRole("button",{name:"Kassér",exact:true}).isVisible())
  assert.ok(await confirm.getByRole("button",{name:"Annuller"}).evaluate(el=>document.activeElement===el))
  await page.keyboard.press("Escape")
  await discard.waitFor()
  assert.ok(await discard.evaluate(el=>document.activeElement===el))
  await page.keyboard.press("Escape")
  await options.waitFor({state:"hidden"})
  assert.ok(await stop.evaluate(el=>document.activeElement===el))
  assert.equal(store.read(session).revision,staged.revision)

  await page.setViewportSize({width:320,height:400})
  const field = frame.getByRole("textbox")
  await field.fill("En anden mulighed")
  await waitForLayout(frame)
  const {x,y,width,height} = await stop.boundingBox()
  await stop.click()
  await discard.waitFor()
  await waitForLayout(frame)
  const button = await discard.boundingBox()
  assert.ok(button.x<=x+width/2 && button.x+button.width>=x+width/2)
  assert.ok(button.y<=y+height/2 && button.y+button.height>=y+height/2)
  const status = await options.locator("#save-status").boundingBox()
  const last = await options.getByRole("button").last().boundingBox()
  assert.ok(status.y>=last.y+last.height,"Autosave belongs below all three buttons when the popover opens downward")
  await screenshot(page,"stop-options")
  await options.getByRole("button",{name:"Fortsæt senere"}).click()
  await frame.getByRole("heading",{name:"Fremskridt gemt"}).waitFor()
  assert.equal(await frame.locator("pre code").textContent(),"bbq-with-docs resume "+session)
  assert.equal(store.read(session).saveLessonsOnStop,undefined)
  assert.equal(store.read(session).done,false)
  await frame.getByRole("button",{name:"Genoptag interview"}).click()
  await frame.getByRole("heading",{name:staged.current.question}).waitFor()
  assert.equal(await field.inputValue(),"En anden mulighed")
  assert.deepEqual(store.read(session).lessons,stagedLessons)
})

test("a double click on Stop asks before discarding the interview and its draft", async t => {
  const {page,dir} = await setup(t,"en-US","light",{viewport:{width:536,height:498}})
  const {url,store,session} = await browserTab(t,dir,sample)
  await page.goto(url)
  const stop = page.locator('#stop[aria-haspopup="dialog"]')
  const options = page.getByRole("dialog",{name:"Choose how to stop"})
  await stop.click()
  await options.waitFor()
  assert.equal(await options.locator("#save-status").innerText(),"Progress is autosaved")
  assert.equal(await options.getByRole("button",{name:"Wrap up"}).count(),0)
  await page.keyboard.press("Escape")
  await page.getByRole("button",{name:"Accept",exact:true}).click()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  const field = page.getByRole("textbox")
  await field.fill("Only after approval")
  assert.match(await page.evaluate(id=>sessionStorage.getItem("bbq:"+id),session),/Only after approval/)
  await page.evaluate(()=>sessionStorage.setItem("bbq:elsewhere","Another draft"))
  await waitForLayout(page)
  const before = store.read(session)
  const {x,y,width,height} = await stop.boundingBox()
  await page.mouse.dblclick(x+width/2,y+height/2)
  const confirm = page.getByRole("dialog",{name:"Discard this interview?"})
  const cancel = confirm.getByRole("button",{name:"Cancel"})
  await cancel.waitFor()
  assert.match(await confirm.innerText(),/1 answer and your draft/)
  assert.ok(await cancel.evaluate(el=>document.activeElement===el))
  assert.equal(store.read(session).revision,before.revision)
  await cancel.click()
  await options.waitFor()
  const discard = options.getByRole("button",{name:"Stop and discard"})
  await discard.click()
  await confirm.waitFor()
  await page.mouse.click(2,2)
  await confirm.waitFor({state:"hidden"})
  assert.equal(await field.inputValue(),"Only after approval")
  assert.equal(store.read(session).revision,before.revision)

  await stop.click()
  await discard.click()
  await screenshot(page,"discard")
  await confirm.getByRole("button",{name:"Discard",exact:true}).click()
  await page.getByRole("heading",{name:"Interview discarded"}).waitFor()
  assert.equal(await page.locator(".resume-command").count(),0)
  assert.equal(await page.getByRole("button",{name:/History|Resume interview|Stop/}).count(),0)
  assert.equal(await page.evaluate(id=>sessionStorage.getItem("bbq:"+id),session),null)
  assert.equal(await page.evaluate(()=>sessionStorage.getItem("bbq:elsewhere")),"Another draft")
})

test("phone Stop keeps the draft as guidance arrives and Continue later preserves it across reloads", async t => {
  const {page,dir} = await setup(t,"en-US","light",phone)
  const {url,store,session} = await browserTab(t,dir,{...sample,skill:"bbq-a-plan-document",project:{directory:dir,version:"v1"}})
  await page.goto(url)
  await page.getByRole("button",{name:"Accept",exact:true}).tap()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  const field = page.getByRole("textbox")
  await field.fill("Unsaved suggestion")
  const {revision,answers} = store.read(session)
  const stagedLessons = {items:[{answerIds:[answers[0].id],entry:{role:"principles",after:"Allow online cancellations."}}]}
  store.publish({session,revision,stagedLessons})
  const refreshed = page.waitForResponse(response=>response.url().endsWith("/action"))
  await page.evaluate(()=>window.dispatchEvent(new Event("online")))
  await (await refreshed).finished()
  await waitForLayout(page)
  assert.equal(await field.inputValue(),"Unsaved suggestion")
  const stop = page.locator('#stop[aria-haspopup="dialog"]')
  const options = page.getByRole("dialog",{name:"Choose how to stop"})
  const {x,y,width,height} = await stop.boundingBox()
  await page.touchscreen.tap(x+width/2,y+height/2)
  assert.equal(await options.locator("#save-status").innerText(),"1 answer and 1 edit autosaved")
  const buttons = options.getByRole("button")
  assert.equal(await buttons.count(),3)
  for (const name of ["Wrap up","Continue later","Stop and discard"]) {
    await reachable(options.getByRole("button",{name,exact:true}))
  }
  const widths = await buttons.evaluateAll(items=>items.map(el=>el.offsetWidth))
  assert.equal(new Set(widths).size,1)
  await page.touchscreen.tap(x+width/2,y+height/2)
  const confirm = page.getByRole("dialog",{name:"Discard this interview?"})
  await confirm.waitFor()
  await reachable(confirm.getByRole("button",{name:"Discard",exact:true}))
  await reachable(confirm.getByRole("button",{name:"Cancel"}))
  await confirm.getByRole("button",{name:"Cancel"}).tap()
  await options.getByRole("button",{name:"Continue later"}).tap()
  await page.getByRole("heading",{name:"Progress saved"}).waitFor()
  assert.equal(await page.locator("pre code").textContent(),"$bbq-a-plan-document resume "+session)
  await page.setViewportSize({width:320,height:680})
  for (const dir of ["ltr","rtl"]) {
    await page.evaluate(dir=>{document.dir=dir},dir)
    await waitForLayout(page)
    assert.ok(await page.locator(".resume-command").evaluate(block=>{
      const copy = block.querySelector("button").getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(block.querySelector("code"))
      return [...range.getClientRects()].every(r=>r.right<=copy.left || r.left>=copy.right)
    }))
  }
  assert.equal(store.read(session).saveLessonsOnStop,undefined)
  assert.equal(store.read(session).done,false)
  await page.reload()
  const resume = page.locator("header").getByRole("button",{name:"Resume interview"})
  await resume.waitFor()
  await reachable(resume)
  await resume.tap()
  await page.getByRole("heading",{name:sample.questions[1].question}).waitFor()
  assert.equal(await field.inputValue(),"Unsaved suggestion")
  assert.deepEqual(store.read(session).answers,answers)
  assert.deepEqual(store.read(session).lessons,stagedLessons)
})
