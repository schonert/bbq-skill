// Local MCP endpoint, real AppBridge and scripted host. Synthetic data only.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { once } from "node:events"
import { build } from "esbuild"
import { chromium, webkit } from "playwright"
import { z } from "zod"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server"

import { test as check } from "node:test"
import pkg from "../package.json" with { type: "json" }

const html = readFileSync(`release/bbq-panel-${pkg.version}.html`,"utf8")
const host = (await build({entryPoints:["test/host-bridge.js"],bundle:true,minify:true,write:false})).outputFiles[0].text
const uri = "ui://bbq/hosted-test.html"
const requests = []
const flags = {readOnlyHint:true,destructiveHint:false,openWorldHint:false}
function endpoint(control) {
  const server = new McpServer({name:"bbq-test",version:"0.1.0"})
  registerAppResource(server,"Interview",uri,{},async()=>({
    contents:[{uri,mimeType:RESOURCE_MIME_TYPE,text:html,_meta:{ui:{csp:{resourceDomains:[],connectDomains:[]}}}}]
  }))
  registerAppTool(server,"open_bbq",{
    title:"Open the blank BBQ panel",description:"Open an empty interview view.",
    inputSchema:z.object({}).strict(),annotations:flags,_meta:{ui:{resourceUri:uri}}
  },async()=>({content:[{type:"text",text:"Panel ready."}],structuredContent:{ready:true}}))
  if (control) {
    registerAppTool(server,"render_card",{
      title:"Test only",description:"Demonstrate the data received by a stateless tool.",
      inputSchema:z.object({question:z.string()}).strict(),annotations:flags,_meta:{ui:{resourceUri:uri}}
    },async()=>({content:[{type:"text",text:"OK"}]}))
  }
  return server
}
// Observe bytes ahead of tool schema validation. Do not retain real user input.
const http = createServer(async(req,res)=>{
  if (!["/mcp","/control"].includes(req.url) || req.method!=="POST") return res.writeHead(405).end()
  try {
    let raw = ""
    for await(const chunk of req) { raw += chunk; if (raw.length>65536) return res.writeHead(413).end() }
    const body=JSON.parse(raw)
    requests.push({path:req.url,headers:req.headers,raw,method:body.method,tool:body.params?.name})
    const server=endpoint(req.url==="/control")
    const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true})
    res.once("close",()=>{ void server.close() })
    await server.connect(transport)
    await transport.handleRequest(req,res,body)
  } catch(e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end() }
})
let base
async function connect(path) {
  const client=new Client({name:"test-host",version:"0.1.0"})
  await client.connect(new StreamableHTTPClientTransport(new URL(base+path)))
  return client
}
const marker="BBQTEST_"
const q1="BBQTEST_FIRST Should our event be a potluck?"
const q2="BBQTEST_SECOND Which day should we choose?"
const reply="BBQTEST_REPLY We can only book the hall on Sunday."
const q3="BBQTEST_ADAPTED What time on Sunday?"
const summary="BBQTEST_REVIEW A potluck on Sunday at noon."
const questions=[{question:q1,recommendation:"Plan a potluck."},{question:q2,recommendation:"Choose Saturday."}]
async function test(type,profile,width) {
  const start=requests.length
  const client=await connect("/mcp")
  const browser=await type.launch()
  try {
    const tools=(await client.listTools()).tools
    assert.deepEqual(tools.map(t=>t.name),["open_bbq"])
    assert.equal(tools[0].inputSchema.additionalProperties,false)
    const result=await client.callTool({name:"open_bbq",arguments:{}})
    assert(!result.isError)
    const resource=await client.readResource({uri:tools[0]._meta.ui.resourceUri})
    assert.equal(resource.contents[0].text,html)
    const opened=requests.length
    const context=await browser.newContext({viewport:{width,height:820},hasTouch:width<600,
      locale:"en-US",reducedMotion:"reduce",serviceWorkers:"block"})
    const page=await context.newPage()
    page.setDefaultTimeout(5000)
    const activity=[], errors=[]
    page.on("pageerror", e=>errors.push(String(e)))
    page.on("websocket", ws=>activity.push(ws.url()))
    context.on("request", r=>{ if(r.url()!==base+"/host") activity.push(r.url().slice(0,80)) })
    await context.route("**/*",route=>route.request().url()===base+"/host"
      ? route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body></body>'})
      : route.abort())
    await context.addInitScript(()=>{
      addEventListener("securitypolicyviolation", e=>parent.postMessage({violation:[e.effectiveDirective,e.blockedURI,e.lineNumber,e.columnNumber]},"*"))
    })
    await page.goto(base+"/host")
    await page.exposeFunction("toServer",params=>client.callTool(params))
    await page.addScriptTag({content:host})
    const mount=()=>page.evaluate(({view,result,profile})=>window.mount(view,result,profile),
      {view:resource.contents[0].text,result,profile})
    await mount()
    const frame=page.frameLocator("iframe")
    const click=name=>frame.getByRole("button",{name,exact:true}).click()
    const heading=name=>frame.getByRole("heading",{name,exact:true}).waitFor()
    const tool=async(name,args)=>page.evaluate(({name,args})=>window.runTool(name,args),{name,args})
    const until=count=>page.waitForFunction(n=>window.trace.messages.length===n,count)
    await frame.getByText("Ask for the first question in chat.").waitFor()
    if (profile !== "no-tools") {
      const first=await tool("start_interview",{title:"BBQTEST_TITLE",questions,language:"en"})
      assert(!first.isError,JSON.stringify(first))
      const { session } = JSON.parse(first.content[0].text)
      await heading(q1)
      await click("Accept")
      await heading(q2)
      assert.equal(await page.evaluate(()=>window.trace.messages.length),0)
      await frame.getByRole("textbox").fill(reply)
      await click("Send answer")
      if(profile==="accepted") {
        await until(1)
        const answer=await page.evaluate(()=>window.trace.messages[0])
        assert(answer.includes(reply)&&answer.includes("Plan a potluck."))
        const moved=await tool("plan_questions",{session,revision:3,questions:[{question:q3,recommendation:"Start at noon."}]})
        assert(!moved.isError,JSON.stringify(moved))
        await heading(q3)
        const stale=await tool("plan_questions",{session,revision:3,questions:[questions[0]]})
        assert(stale.isError)
        await heading(q3)
        await click("Accept")
        await until(2)
        const asked=await tool("discuss_question",{session,revision:5,message:"Should we set a time?",choices:["Noon","One"]})
        assert(!asked.isError,JSON.stringify(asked))
        const definite="BBQTEST_TYPED Noon works for us."
        await frame.getByRole("textbox").fill(definite)
        await click("Send reply")
        await until(3)
        assert((await page.evaluate(()=>window.trace.messages[2])).includes(definite))
        const agreed=await tool("record_agreement",{session,revision:7,reply:definite,decision:"We meet at noon."})
        assert(!agreed.isError,JSON.stringify(agreed))
        const reviewed=await tool("review_interview",{session,revision:8,summary,topics:["Cleanup","Table layout","Seating"]})
        assert(!reviewed.isError,JSON.stringify(reviewed))
        await click("Wrap up")
        await heading("Review your decisions")
        await frame.getByText(summary).waitFor()
        await click("Stop")
        await heading("Interview stopped")
        assert(!(await tool("resume_interview",{session,revision:11,skill:"bbq"})).isError)
        await heading("Review your decisions")
        await click("Confirm decisions")
        await heading("Decisions confirmed")
        await until(4)
      } else if (profile==="ack-only") {
        await until(1)
        await frame.getByText(/Waiting for the next question/).waitFor()
        assert.deepEqual(await page.evaluate(()=>window.trace.calls),["start_interview"])
        assert.equal(await frame.getByRole("heading",{name:q3}).count(),0)
      } else {
        await frame.getByText("Continue in chat. Your reply is still in this panel.").waitFor()
        assert.equal(await page.evaluate(()=>window.trace.messages.length),profile==="no-message"?0:1)
      }
    } else {
      assert.equal(await frame.getByRole("heading",{name:q1}).count(),0)
    }
    const trace=await page.evaluate(()=>window.trace)
    assert(trace.capabilities.tools)
    assert.equal(trace.proxyCalls,0)
    assert.deepEqual(trace.violations,[])
    if(profile==="accepted") {
      await mount()
      await frame.getByText("Ask for the first question in chat.").waitFor()
      assert.equal(await frame.getByText(summary).count(),0)
    }
    await context.close()
    assert.deepEqual(activity,[])
    assert.deepEqual(errors,[])
    const during=requests.slice(start)
    assert(!JSON.stringify(during).includes(marker))
    assert.equal(requests.length,opened)
  } finally {await client.close();await browser.close()}
}
check("the hosted panel runs the shared interview in the view with no follow-up HTTP requests", async t => {
  http.listen(0, "127.0.0.1")
  await once(http, "listening")
  base = "http://127.0.0.1:" + http.address().port
  t.after(() => { http.close(); http.closeAllConnections() })
  const type = { chromium, webkit }[process.env.BBQ_BROWSER ?? "chromium"]
  for (const profile of ["accepted","no-tools","no-message","declined","ack-only"]) {
    await test(type,profile,390)
  }
  await test(type,"accepted",1080)
  const control=await connect("/control")
  const exposed=await control.callTool({name:"render_card",arguments:{question:q1}})
  assert(!exposed.isError)
  const rejected=await control.callTool({name:"open_bbq",arguments:{question:q1}})
  assert(rejected.isError)
  await control.close()
  const exposedInControls=requests.filter(r=>r.path==="/control" && r.raw.includes(q1)).map(r=>r.tool)
  assert.deepEqual(exposedInControls,["render_card","open_bbq"])
})
