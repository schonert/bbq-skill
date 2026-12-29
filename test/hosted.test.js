// Local MCP endpoint, real AppBridge and scripted host. Synthetic data only.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { once } from "node:events"
import { DatabaseSync } from "node:sqlite"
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
const worker = execFileSync(process.execPath, ["scripts/build-hosted.mjs"], { maxBuffer: 4 * 1024 * 1024 })
const { default: launcher } = await import("data:text/javascript;base64," + worker.toString("base64"))
const host = (await build({entryPoints:["test/host-bridge.js"],bundle:true,minify:true,write:false})).outputFiles[0].text
const uri = "ui://bbq/hosted-test.html"
const requests = []
const flags = {readOnlyHint:true,destructiveHint:false,openWorldHint:false}
function controlEndpoint() {
  const server = new McpServer({name:"bbq-test",version:"0.1.0"})
  registerAppResource(server,"Interview",uri,{},async()=>({
    contents:[{uri,mimeType:RESOURCE_MIME_TYPE,text:html,_meta:{ui:{csp:{resourceDomains:[],connectDomains:[]}}}}]
  }))
  registerAppTool(server,"open_bbq",{
    title:"Open the blank BBQ panel",description:"Open an empty interview view.",
    inputSchema:z.object({}).strict(),annotations:flags,_meta:{ui:{resourceUri:uri}}
  },async()=>({content:[{type:"text",text:"Panel ready."}],structuredContent:{ready:true}}))
  registerAppTool(server,"render_card",{
    title:"Test only",description:"Demonstrate the data received by a stateless tool.",
    inputSchema:z.object({question:z.string()}).strict(),annotations:flags,_meta:{ui:{resourceUri:uri}}
  },async()=>({content:[{type:"text",text:"OK"}]}))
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
    if (req.url === "/mcp") {
      const response = await launcher.fetch(new Request(base + req.url, {method: "POST", body: raw}))
      return res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text())
    }
    const server=controlEndpoint()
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

check("the phone launcher offers independent direct, relay and interview views without inputs", async () => {
  const home = await launcher.fetch(new Request("https://example.test/"))
  assert.equal(home.status, 200)
  const instructions = await home.text()
  assert.match(instructions, /<img src="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+"/)
  assert.equal((await launcher.fetch(new Request("https://example.test/mcp"))).status, 405)
  async function rpc(method, params) {
    const request = new Request("https://example.test/mcp", {
      method: "POST",
      headers: { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method },
      body: JSON.stringify({ jsonrpc: "2.0", id: 0, method, params })
    })
    const { result } = await (await launcher.fetch(request)).json()
    assert.equal(result.resultType, "complete")
    if (method !== "tools/call") {
      assert.equal(result.ttlMs, 0, method)
      assert.equal(result.cacheScope, "private", method)
    }
    return result
  }
  const discovery = await rpc("server/discover")
  assert.deepEqual(discovery.supportedVersions, ["2026-07-28"])
  assert.deepEqual(discovery.capabilities, { tools: {}, resources: {} })
  const { tools } = await rpc("tools/list")
  const { resources } = await rpc("resources/list")
  assert.deepEqual((await rpc("resources/templates/list")).resourceTemplates, [])
  const views = tools.filter(t => t._meta.ui.resourceUri)
  const launchers = Object.fromEntries(views.filter(t => !t._meta.ui.visibility).map(t => [t.name,t]))
  const {open_bbq: general, open_bbq_direct: direct, open_bbq_interview: interviewTool, open_bbq_relay: relayTool} = launchers
  assert.equal(Object.keys(launchers).length, 4)
  for (const {inputSchema, _meta} of views) {
    assert.equal(_meta["openai/outputTemplate"], _meta.ui.resourceUri)
    assert.ok(resources.some(r => r.uri === _meta.ui.resourceUri && r.mimeType === RESOURCE_MIME_TYPE))
    assert.deepEqual(inputSchema, {type:"object", properties:{}, additionalProperties:false})
  }
  for (const [tool, preferredModelDisplayMode] of [[general, "inline"], [direct, "inline"], [interviewTool, "fullscreen"], [relayTool, "inline"]]) {
    const ui = tool._meta["openai/ui"]
    assert.equal(ui.preferredModelDisplayMode, preferredModelDisplayMode)
    assert.deepEqual(ui.entrypoints, tool === general ? undefined : [{type:"thread"}])
    const {contents} = await rpc("resources/read", {uri:tool._meta.ui.resourceUri})
    assert.equal(contents[0]._meta.ui.preferredDisplayMode, preferredModelDisplayMode)
    assert.equal(contents[0]._meta["openai/ui"].preferredDisplayMode, preferredModelDisplayMode)
    assert.ok(contents[0]._meta.ui.availableDisplayModes.includes(preferredModelDisplayMode))
  }
  const opened = await rpc("tools/call", {name: "open_bbq_direct", arguments: {}})
  const { build } = opened.structuredContent
  assert.equal(opened.structuredContent.view, "connection")
  assert.match(build, /^[0-9a-f]{8}$/)
  assert.ok(instructions.includes("Build " + build))
  assert.ok(opened.content[0].text.includes("Build " + build))
  assert.equal(direct._meta.ui.resourceUri, `ui://widget/bbq-check-${build}.html`)
  const { contents } = await rpc("resources/read", { uri: direct._meta.ui.resourceUri })
  const fingerprint = text => createHash("sha256").update(text).digest("hex").slice(0,8)
  const relay = await rpc("tools/call", {name: "open_bbq_relay", arguments: {}})
  assert.equal(relay.structuredContent.view, "relay")
  const relayBuild = relay.structuredContent.build
  assert.ok(instructions.includes("Build " + relayBuild))
  const relayUri = `ui://widget/bbq-relay-${relayBuild}.html`
  assert.equal(relayTool._meta.ui.resourceUri, relayUri)
  const [panel] = (await rpc("resources/read", {uri:relayUri})).contents
  const defaultUri = general._meta.ui.resourceUri
  assert.equal(defaultUri, `ui://widget/bbq-mobile-${relayBuild}.html`)
  assert.deepEqual(await rpc("tools/call", {name:"open_bbq",arguments:{}}), relay)
  const [defaultCard] = (await rpc("resources/read", {uri:defaultUri})).contents
  assert.equal(defaultCard.text, panel.text)
  assert.match(defaultCard.text.split("<script>")[0], /Test relay/)
  assert.doesNotMatch(defaultCard.text.split("<script>")[0], /Test connection/)
  assert.equal(fingerprint(panel.text.replace("Build " + relayBuild, "Build RELAY_BUILD")), relayBuild)
  assert.match(panel.text, /connect-src 'none'/)
  assert.ok(Buffer.byteLength(panel.text) < 400000)
  const operations = tools.filter(t => !t._meta.ui.resourceUri)
  assert.deepEqual(operations.map(t => t.name), ["begin_bbq_relay","return_bbq_relay_code","check_bbq_relay"])
  for (const { name, inputSchema, _meta } of operations) {
    const app = name !== "return_bbq_relay_code"
    assert.deepEqual(_meta.ui.visibility, app ? ["model","app"] : ["model"])
    assert.equal(_meta["openai/widgetAccessible"] === true, app)
    assert.equal(_meta["openai/outputTemplate"], undefined)
    assert.equal(inputSchema.additionalProperties, false)
  }
  assert.ok(contents[0].text.includes("Build " + build))
  assert.equal(fingerprint(contents[0].text.replace("Build " + build, "Build CHECK_BUILD")), build)
  const interview = await rpc("tools/call", {name: "open_bbq_interview", arguments: {}})
  assert.deepEqual(interview.structuredContent, { view: "interview", build: fingerprint(html) })
  assert.equal(interviewTool._meta.ui.resourceUri, `ui://widget/bbq-interview-${fingerprint(html)}.html`)
  assert.equal(contents[0].mimeType, RESOURCE_MIME_TYPE)
  assert.deepEqual(contents[0]._meta.ui.csp, { connectDomains: [], resourceDomains: [] })
  const display = {availableDisplayModes:["inline","fullscreen"], preferredDisplayMode:"inline"}
  assert.deepEqual(contents[0]._meta["openai/ui"], display)
  assert.deepEqual(contents[0]._meta.ui.availableDisplayModes, display.availableDisplayModes)
  assert.match(contents[0].text, /connect-src 'none'/)
  assert.ok(Buffer.byteLength(contents[0].text) < 10000)
  assert.match(contents[0].text.split("<script>")[0], /Test connection/)
  for (const [uri, expected] of [
    ["ui://bbq/mobile/0.15.1/panel.html", opened],
    ["ui://widget/bbq-check-v2.html", opened],
    ["ui://widget/bbq-check-67a07e0d.html", opened],
    ["ui://widget/bbq-interview-0.15.1.html", interview]
  ]) {
    const alias = tools.find(t => t._meta.ui.resourceUri === uri)
    assert.deepEqual(alias._meta.ui.visibility, ["app"])
    assert.equal(alias._meta["openai/ui"], undefined)
    assert.deepEqual(await rpc("tools/call", {name: alias.name, arguments: {}}), expected)
    const legacy = await rpc("resources/read", { uri })
    assert.equal(legacy.contents[0].uri, uri)
    assert.equal(legacy.contents[0].text, expected === opened ? contents[0].text : html)
  }
  assert.ok(Buffer.byteLength(html) < 400000)
  for (const [name, args] of [...Object.keys(launchers).map(name => [name, {questions}]), ["return_bbq_code", {code:"123456"}], ["start_interview", {questions}]]) {
    const result = await rpc("tools/call", {name, arguments: args})
    assert.equal(result.isError, true)
    assert(!JSON.stringify(result).includes(marker))
  }
})

// Exercise the deployed SQL with SQLite and the D1 methods used by the Worker.
function relayHost(t) {
  const sql = new DatabaseSync(":memory:")
  t.after(() => sql.close())
  sql.exec(readFileSync("src/hosted/drizzle/0000_bbq_relay.sql", "utf8"))
  const DB = {
    prepare(query) {
      const stmt = sql.prepare(query)
      return {bind: (...args) => ({
        run: () => ({meta:stmt.run(...args)}), first: () => stmt.get(...args)
      })}
    },
    batch: statements => statements.map(statement => statement.run())
  }
  async function rpc(method, params, user = "test-owner") {
    const request = new Request("https://example.test/mcp", {
      method:"POST", headers:user ? {"oai-authenticated-user-id":user} : {},
      body:JSON.stringify({jsonrpc:"2.0", id:1, method, params})
    })
    return (await (await launcher.fetch(request, {DB})).json()).result
  }
  const call = (name, args = {}, user) => rpc("tools/call", {name,arguments:args}, user)
  return {call, rpc, sql}
}

check("interview bundles exclude mobile test tools and opening a card leaves relay storage empty", async t => {
  const { call, rpc, sql } = relayHost(t)
  const { tools } = await rpc("tools/list")
  const mobile = [...tools.map(tool => tool.name), "return_bbq_code"]
  for (const file of ["plugin/dist/bbq.cjs", "plugin/dist/panel.html", `release/bbq-panel-${pkg.version}.html`]) {
    const text = readFileSync(file, "utf8")
    assert.deepEqual(mobile.filter(name => text.includes(name)), [], file)
  }
  for (const tool of tools.filter(tool => tool._meta.ui.resourceUri)) {
    assert.ok(!(await call(tool.name)).isError)
    await rpc("resources/read", {uri:tool._meta.ui.resourceUri})
  }
  assert.equal(sql.prepare("SELECT count(*) AS total FROM bbq_relay").get().total, 0)
})

check("a relay code belongs to one caller, expires after two minutes and can be returned only once", async t => {
  const { call, sql } = relayHost(t)
  const rows = () => sql.prepare("SELECT * FROM bbq_relay").all()
  const begin = () => call("begin_bbq_relay")
  const state = async (code, user) => (await call("check_bbq_relay", {code}, user)).structuredContent.state
  const send = (code, user) => call("return_bbq_relay_code", {code}, user)
  assert.ok((await call("begin_bbq_relay", {}, null)).isError)
  assert.ok((await call("begin_bbq_relay", {questions})).isError)
  assert.equal(rows().length, 0)
  const started = Date.now()
  const {code, lifetimeMs} = (await begin()).structuredContent
  assert.match(code, /^BBQ-[A-F0-9]{16}$/)
  assert.equal(lifetimeMs, 120000)
  const [row] = rows()
  assert.match(row.test_key, /^[0-9a-f]{64}$/)
  assert.equal(row.returned, 0)
  assert.ok(row.expires_at >= started + lifetimeMs && row.expires_at <= Date.now() + lifetimeMs)
  assert.ok(!JSON.stringify(rows()).includes("test-owner"))
  assert.ok(!JSON.stringify(rows()).includes(code))
  for (const name of ["check_bbq_relay","return_bbq_relay_code"]) {
    for (const args of [null, [], {}, {code,questions}, {code:"123456"}, {code:q1}]) {
      const result = await call(name, args)
      assert.ok(result.isError)
      assert.ok(!JSON.stringify(result).includes(marker))
    }
  }
  assert.equal(await state(code), "waiting")
  assert.equal(await state(code, "other"), "expired")
  assert.ok((await send(code, "other")).isError)
  const other = (await begin()).structuredContent.code
  assert.notEqual(other, code)
  const replies = await Promise.all([send(code),send(code)])
  assert.equal(replies.filter(result => result.structuredContent?.state === "returned").length, 1)
  assert.equal(replies.filter(result => result.isError).length, 1)
  assert.equal(await state(code), "returned")
  assert.equal(await state(other), "waiting")
  assert.ok((await send(code)).isError)
  sql.exec("UPDATE bbq_relay SET expires_at = 0")
  assert.equal(await state(code), "expired")
  assert.equal(await state(other), "expired")
  assert.ok((await send(other)).isError)
  await begin()
  assert.equal(rows().length, 1)
})

check("the relay returns to the original card without discovery of any view tools", async t => {
  const {call, rpc} = relayHost(t)
  const launch = await call("open_bbq")
  const { tools } = await rpc("tools/list")
  const uri = tools.find(t => t.name === "open_bbq")._meta.ui.resourceUri
  const view = (await rpc("resources/read",{uri})).contents[0].text
  const page = await webHost(t, () => {
    Object.defineProperty(document, "modelContext", {value:undefined})
  })
  const frame = page.frameLocator("iframe")
  const calls = []
  let fail = false
  await page.exposeFunction("toServer", async params => {
    calls.push(params.name)
    if (fail) return {isError:true,content:[]}
    return rpc("tools/call", params)
  })
  await page.clock.install()
  const mount = profile => page.evaluate(({view,launch,profile}) => window.mount(view, launch, profile), {view,launch,profile})
  const click = name => frame.getByRole("button", {name}).click()
  const messages = () => page.evaluate(() => window.trace.messages)
  const success = frame.getByRole("heading", {name:"Relay confirmed"})
  const getCode = prompt => prompt.match(/return_bbq_relay_code once with \{"code":"(BBQ-[A-F0-9]{16})"\}/)[1]
  await mount("no-tools")
  assert.deepEqual(calls, [])
  await click("Test relay")
  await frame.getByText(/Waiting for the reply/).waitFor()
  const [first] = await messages()
  assert.deepEqual(calls, ["begin_bbq_relay","check_bbq_relay"])
  assert.equal(await success.count(),0)
  assert.equal(await page.evaluate(() => !!window.runTool),false)
  const second = (await call("begin_bbq_relay")).structuredContent.code
  await call("return_bbq_relay_code", {code:second})
  await click("Check reply")
  assert.equal(await success.count(),0)
  const code = getCode(first)
  assert.equal((await call("return_bbq_relay_code", {code})).structuredContent.state,"returned")
  await page.clock.fastForward(9000)
  await success.waitFor()
  const count = calls.length
  await page.clock.fastForward(130000)
  await success.waitFor()
  assert.equal(calls.length,count)
  assert.ok(calls.slice(1).every(name => name === "check_bbq_relay"))
  assert.deepEqual(await messages(),[first])

  await mount("stay-inline")
  fail = true
  await click("Test relay")
  await frame.getByText(/couldn’t start a test/).waitFor()
  assert.deepEqual(await messages(),[])
  fail = false
  await click("Try again")
  await frame.getByText(/Waiting for the reply/).waitFor()
  fail = true
  await click("Check reply")
  await frame.getByText(/Couldn’t read the relay/).waitFor()
  fail = false
  await click("Check reply")
  await frame.getByText(/Waiting for the reply/).waitFor()
  assert.equal((await messages()).length,1)
  const old = getCode((await messages())[0])
  await page.clock.fastForward(121000)
  await frame.getByText(/test code expired/).waitFor()
  await click("Try again")
  await frame.getByText(/Waiting for the reply/).waitFor()
  assert.notEqual(old,getCode((await messages())[1]))
  await call("return_bbq_relay_code",{code:old})
  await click("Check reply")
  assert.equal(await success.count(),0)

  await mount("no-message")
  await click("Test relay")
  await frame.getByText(/paste it there once/).waitFor()
  assert.deepEqual(await messages(),[])
  await call("return_bbq_relay_code", {code:getCode(await frame.locator("#copy").innerText())})
  await click("Check reply")
  await frame.getByRole("heading",{name:"Relay reply received"}).waitFor()
  assert.equal(await success.count(),0)
  assert.ok(!calls.includes("return_bbq_relay_code"))
})

async function webHost(t, init) {
  const type = { chromium, webkit }[process.env.BBQ_BROWSER ?? "chromium"]
  const browser = await type.launch()
  const page = await browser.newPage({viewport:{width:390,height:810},hasTouch:true})
  const activity = [], errors = []
  t.after(async () => {
    await browser.close()
    assert.deepEqual(activity,[])
    assert.deepEqual(errors,[])
  })
  page.on("pageerror", e => errors.push(String(e)))
  // Give srcdoc a secure parent so the interview can use crypto.randomUUID.
  const url = "https://example.test/host"
  await page.route("**/*", route => {
    if (route.request().url() === url && route.request().frame() === page.mainFrame()) {
      return route.fulfill({contentType:"text/html", body:"<!doctype html><body></body>"})
    }
    activity.push(route.request().url())
    return route.abort()
  })
  await page.addInitScript(init)
  page.setDefaultTimeout(5000)
  await page.goto(url)
  await page.addScriptTag({content:host})
  return page
}

check("an expanded card can receive a direct WebMCP reply without an MCP Apps tool list request", async t => {
  const page = await webHost(t, () => {
    // Simulate a host that only exposes WebMCP when switching to fullscreen.
    Object.defineProperty(document, "modelContext", { configurable:true, value:undefined })
  })
  const response = await launcher.fetch(new Request("https://example.test/mcp", {
    method:"POST", body:JSON.stringify({jsonrpc:"2.0", id:1, method:"resources/read",
      params:{uri:"ui://widget/bbq-check-v2.html"}})
  }))
  const view = (await response.json()).result.contents[0].text
  const frame = page.frameLocator("iframe")
  const expand = frame.getByRole("button", {name:"Open fullscreen"})
  for (const profile of ["stay-inline","expand"]) {
    await page.evaluate(({view,profile}) => window.mount(view, {content:[]}, profile), {view,profile})
    await frame.getByText("Inline", {exact:true}).waitFor()
    assert.equal(await frame.locator("header").evaluate(el => el.getBoundingClientRect().top), 16)
    await frame.getByText(/WebMCP is unavailable/).waitFor()
    const active = page.frames()[1]
    await active.evaluate(reject => {
      window.registrations = 0
      Object.defineProperty(document, "modelContext", { value:{
        async registerTool(tool) {
          window.registrations++
          if (reject) throw new Error("Registration refused")
          window.replyTool = tool
        }
      }})
    }, profile === "stay-inline")
    await expand.click()
    if (profile === "stay-inline") {
      await frame.getByText(/host didn’t confirm fullscreen/).waitFor()
      await frame.getByText("Inline", {exact:true}).waitFor()
      await frame.getByText(/WebMCP could not register/).waitFor()
      assert.equal(await frame.getByRole("button",{name:"Test connection"}).isEnabled(), true)
      continue
    }
    await frame.getByText("Fullscreen", {exact:true}).waitFor()
    await active.waitForFunction(() => document.querySelector("header").getBoundingClientRect().top >= 140)
    await frame.getByText(/WebMCP registered/).waitFor()
    assert.equal(await expand.count(),0)
    assert.equal(await active.evaluate(() => window.registrations),1)
    assert.equal(await active.evaluate(() => window.replyTool.name),"return_bbq_code")
    await frame.getByRole("button",{name:"Test connection"}).click()
    await frame.getByText(/Chat accepted the message/).waitFor()
    await frame.getByText(/No request for the tool list/).waitFor()
    const prompt = await page.evaluate(() => window.trace.messages[0])
    const code = prompt.match(/"code":"(\d{6})"/)[1]
    const send = code => active.evaluate(code => window.replyTool.execute({code}),code)
    assert.ok((await send("000000")).isError)
    assert.equal(await frame.getByText("Two-way connection confirmed").count(),0)
    assert.ok(!(await send(code)).isError)
    await frame.getByText("Two-way connection confirmed").waitFor()
    await frame.getByText(/through WebMCP/).waitFor()
    assert.ok((await send(code)).isError)
    await page.waitForFunction(() => window.trace.toolUpdates === 2)
    assert.equal(await page.evaluate(() => window.trace.proxyCalls),0)
  }
})

check("an expanded interview can use the same commands through WebMCP alone", async t => {
  const page = await webHost(t, () => {
    window.registered = {}
    Object.defineProperty(document, "modelContext", {value:{
      async registerTool(spec) { window.registered[spec.name] = spec }
    }})
  })
  await page.evaluate(view => window.mount(view, {content:[]}, "no-tools"), html)
  const active = page.frames()[1]
  await active.waitForFunction(() => Object.keys(window.registered).length === 6)
  const schema = await active.evaluate(() => window.registered.start_interview.inputSchema)
  assert.deepEqual(schema.required, ["title","questions"])
  const start = args => active.evaluate(args => window.registered.start_interview.execute(args),args)
  const missing = await active.evaluate(async () => {
    try { await window.registered.start_interview.execute({title:"Incomplete"}) }
    catch (error) { return error.issues?.[0]?.path }
  })
  assert.deepEqual(missing, ["questions"])
  const opened = await start({title:"Weekend plans", questions, language:"en"})
  assert.ok(!opened.isError)
  const panel = page.frameLocator("iframe")
  await panel.getByRole("heading",{name:q1}).waitFor()
  await panel.getByRole("button",{name:"Accept"}).click()
  await panel.getByRole("heading",{name:q2}).waitFor()
  assert.equal(await page.evaluate(() => window.trace.proxyCalls),0)
})

async function test(type,profile,width) {
  const start=requests.length
  const client=await connect("/mcp")
  const browser=await type.launch()
  try {
    const tools=(await client.listTools()).tools
    async function openPanel(name) {
      const result = await client.callTool({ name, arguments: {} })
      assert(!result.isError)
      const uri = tools.find(t => t.name === name)._meta.ui.resourceUri
      const resource = await client.readResource({ uri })
      return { result, view: resource.contents[0].text, profile }
    }
    const card = await openPanel("open_bbq_direct")
    const opened = requests.length
    const context=await browser.newContext({viewport:{width,height:820},hasTouch:width<600,
      locale:"en-US",reducedMotion:"reduce",serviceWorkers:"block"})
    const page=await context.newPage()
    await page.clock.install()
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
    const mount = params => page.evaluate(({view,result,profile}) => window.mount(view,result,profile), params)
    await mount(card)
    const frame=page.frameLocator("iframe")
    const click=name=>frame.getByRole("button",{name,exact:true}).click()
    const heading=name=>frame.getByRole("heading",{name,exact:true}).waitFor()
    const tool=async(name,args)=>page.evaluate(({name,args})=>window.runTool(name,args),{name,args})
    const until=count=>page.waitForFunction(n=>window.trace.messages.length===n,count)
    const initial = () => heading("Can ChatGPT reply in this panel?")
    const success = "Two-way connection confirmed"
    await initial()
    await frame.getByText("Build " + card.result.structuredContent.build, {exact:true}).waitFor()
    await frame.getByText("Fullscreen", {exact:true}).waitFor()
    if (width === 390) {
      assert.ok(await frame.locator("header").evaluate(el => el.getBoundingClientRect().top >= 112))
    }
    await frame.getByText(profile === "no-tools" ? /No request for the tool list/ : /requested this panel’s tool list/).waitFor()
    const manual = profile === "no-message" || profile === "declined"
    await click(profile === "no-message" ? "Show test prompt" : "Test connection")
    if (manual) await frame.getByText(/Copy this into the same chat/).waitFor()
    else await frame.getByText(/Chat accepted the message/).waitFor()
    const sent = await page.evaluate(() => window.trace.messages)
    assert.equal(sent.length, profile === "no-message" ? 0 : 1)
    const prompt = manual ? await frame.locator(".summary").innerText() : sent[0]
    const code = prompt.match(/"code":"(\d{6})"/)[1]
    assert.equal(await frame.getByText(success).count(), 0)
    if (profile === "no-tools" || profile === "ack-only") {
      await page.clock.fastForward(21000)
      await frame.getByText(/No code has returned yet/).waitFor()
      if (profile === "no-tools") await frame.getByText(/hasn’t detected a direct way to reply/).waitFor()
      assert.equal(await frame.getByText(success).count(), 0)
    }
    if (profile !== "no-tools") {
      assert((await tool("return_bbq_code", {code: "000000"})).isError)
      await initial()
      assert(!(await tool("return_bbq_code", {code})).isError)
      await heading(manual ? "Panel tool confirmed" : success)
      assert((await tool("return_bbq_code", {code})).isError)
    }
    const cardTrace = await page.evaluate(() => window.trace)
    assert(cardTrace.capabilities.tools.listChanged)
    assert.deepEqual(cardTrace.capabilities.availableDisplayModes, ["inline","fullscreen"])
    assert.equal(cardTrace.proxyCalls, 0)
    assert.deepEqual(cardTrace.violations, [])
    assert.equal(requests.length, opened)

    // The host explicitly opens a second resource. No test code or topic
    // crosses that boundary. The interview itself uses no more requests.
    const interview = await openPanel("open_bbq_interview")
    assert.equal(interview.view, html)
    const started = requests.length
    await mount(interview)
    await frame.getByText(/Tell ChatGPT what you want to decide/).waitFor()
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
      await mount(interview)
      await frame.getByText(/Tell ChatGPT what you want to decide/).waitFor()
      await mount(card)
      await initial()
      assert.equal(await frame.getByText(summary).count(),0)
      assert((await tool("return_bbq_code", {code})).isError)
      // A loaded document without a host handshake must remain legible.
      // Use a fresh iframe so the previous bridge cannot answer it.
      await page.evaluate(view => {
        const blank = document.createElement("iframe")
        blank.setAttribute("sandbox", "allow-scripts")
        blank.srcdoc = view
        document.body.replaceChildren(blank)
      }, card.view)
      await frame.getByText(/Script started/).waitFor()
      await page.clock.fastForward(11000)
      await frame.getByText(/The card loaded, but ChatGPT didn’t connect/).waitFor()
      assert.equal(await frame.getByText(success).count(), 0)
    }
    await context.close()
    assert.deepEqual(activity,[])
    assert.deepEqual(errors,[])
    const during=requests.slice(start)
    assert(!JSON.stringify(during).includes(code))
    assert(!JSON.stringify(during).includes(marker))
    assert.equal(requests.length,started)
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
