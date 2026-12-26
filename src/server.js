import { spawn } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { z } from "zod"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server"
import { openStore, sessionDirectory, action, start, plan, discuss, agreement, review, resume, watch } from "./interview.js"
import { updateCache, withUpdates } from "./updates.js"
import { serve } from "./browser.js"
import { identify, identifyShell } from "./host.js"
import pkg from "../plugin/plugin.json"

const directory = sessionDirectory()
const interviews = openStore(directory)
let updates
if (!process.env.BBQ_NO_UPDATE_CHECK && existsSync(join(__dirname, "release.json"))) {
  try { updates = updateCache(directory, pkg.version) } catch { /* Optional cache. */ }
}
const store = withUpdates(interviews, updates, () => {
  const child = spawn(process.execPath, [__filename, "refresh-update-cache"], {
    stdio: "ignore", detached: true, windowsHide: true
  })
  child.on("error", () => {})
  child.unref()
})
const uri = "ui://bbq/interview.html"
const html = () => readFileSync(join(__dirname, "panel.html"), "utf8")
const operations = {
  start_interview: {
    description: "Start a private interview about any idea, plan or decision with the requested skill (default bbq). Prepare the first question and up to five follow-ups valid along the Yes path. Call show_interview next.",
    schema: start, run: (data, host) => store.create(data, host)
  },
  resume_interview: {
    description: "Resume a stopped interview only when the user asks to continue it. Supply the invoked skill and saved revision. Reopen the same session.",
    schema: resume, run: (data, host) => store.resume(data, host)
  },
  plan_questions: {
    description: "Replace only prepared follow-ups with a newly verified Yes path. If current is null, include the next question first. On conflict, re-evaluate the returned state.",
    schema: plan, run: data => store.publish(data)
  },
  discuss_question: {
    description: "When current is null, send a plain chat message. Answer first. Offer short choices as soon as you can recommend a direction or explain alternatives, even on the first turn. Wait for the reply. For explicit agreement use record_agreement instead.",
    schema: discuss, run: data => store.publish(data)
  },
  record_agreement: {
    description: "After an unambiguous typed decision in a discussion, record it once and continue with plan_questions or review_interview. If the reply is tentative, qualified or asks a question, keep discussing. Never approve the final review here.",
    schema: agreement, run: data => store.publish(data)
  },
  review_interview: {
    description: "Offer a final summary in the panel once all relevant branches are settled. Wait for confirmation or corrections.",
    schema: review, run: data => store.publish(data)
  },
  wait_for_answer: {
    description: "Read a BBQ interview. Set after to the latest revision to wait for an answer or confirmation (up to 40 seconds). If stopped, end the interview without confirming or waiting again. If unchanged, wait again. If unopened, use the browser fallback.",
    schema: watch, run: (data, host, signal) => store.wait(data, signal)
  }
}

function result(value) {
  return { structuredContent: value, content: [{ type: "text", text: JSON.stringify(value) }] }
}

async function connect() {
  const server = new McpServer({ name: pkg.name, version: pkg.version }, {
    instructions: "Follow the BBQ panel skill and read its private grilling instructions before starting or resuming. For bbq-with-docs also read its domain-modeling instructions. Leave the user's files untouched for bbq. A rough idea is enough to start. No project or repository is required. Use plain chat replies in discuss_question. Offer choices as soon as the alternatives are clear. A button or explicit typed decision settles a discussion. Use record_agreement for the latter and continue without asking again. Keep checking wait_for_answer until the user confirms or stops. A stopped interview stays saved until explicitly resumed."
  })
  const host = () => identify(server.server.getClientVersion())
  for (const [name, op] of Object.entries(operations)) {
    server.registerTool(name, {
      description: op.description, inputSchema: op.schema,
      annotations: { readOnlyHint: name === "wait_for_answer", destructiveHint: false, openWorldHint: false },
      _meta: { ui: { visibility: ["model"] } }
    }, async (input, ctx) => result(await op.run(input, host(), ctx.signal)))
  }

  registerAppResource(server, "BBQ", uri, {}, async () => ({
    contents: [{
      uri, mimeType: RESOURCE_MIME_TYPE, text: html(),
      _meta: {
        ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } },
        "openai/ui": { availableDisplayModes: ["fullscreen"], preferredDisplayMode: "fullscreen" }
      }
    }]
  }))
  registerAppTool(server, "show_interview", {
    title: "BBQ", description: "Open the interactive BBQ panel. Supply the session returned by start_interview.",
    inputSchema: { session: z.string().uuid().optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: uri }, "openai/ui": { entrypoints: [{ type: "thread" }] } }
  }, async ({ session }, ctx) => {
    const panel = store.panel(ctx._meta?.["openai/session"], session)
    const client = host()
    if (client) panel.host = client
    return result(panel)
  })

  server.registerTool("read_panel", {
    description: "Refresh the current question and the titles of prepared follow-ups.",
    inputSchema: { session: z.string().uuid() },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { visibility: ["app"] } }
  }, async input => result(store.interact(input.session, { kind: "read" })))
  server.registerTool("interview_panel", {
    description: "Record the user's panel action or discussion reply.",
    inputSchema: { session: z.string().uuid(), action },
    annotations: { destructiveHint: false, openWorldHint: false },
    _meta: { ui: { visibility: ["app"] } }
  }, async input => result(store.interact(input.session, input.action)))
  await server.connect(new StdioServerTransport())
}

// Harnesses that get called back when a background command exits can run this
// instead of repeated waits. It stays quiet until the interviewer has something to do.
async function watchInterview(input) {
  const openBy = Date.now() + 10 * 60000
  for (;;) {
    const state = await store.wait(input)
    if (state.unopened && Date.now() < openBy) await sleep(1000)
    else if (!state.unchanged) return state
  }
}

// The CLI shares exactly the same validation and state as MCP, including
// when a thread was opened before plugin installation and has no BBQ tools.
async function main() {
  const [command, session, argument] = process.argv.slice(2)
  if (!command) return connect()
  if (command === "refresh-update-cache") {
    await updates?.refresh().catch(() => {})
    return
  }
  if (command === "serve") {
    const port = z.coerce.number().int().min(1).max(65535).optional().parse(argument)
    const { url } = await serve({ store, session, html: html(), action, port })
    console.log(url)
    return
  }
  if (command === "watch") {
    console.log(JSON.stringify(await watchInterview(watch.required().parse({ session, after: Number(argument) }))))
    return
  }
  if (!Object.hasOwn(operations, command)) throw new Error("Unknown BBQ command")
  const op = operations[command]
  const input = op.schema.parse(JSON.parse(readFileSync(0, "utf8")))
  console.log(JSON.stringify(await op.run(input, identifyShell(process.env))))
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
