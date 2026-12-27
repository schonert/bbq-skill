import { readFileSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { z } from "zod"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server"
import { openStore, action, start, plan, discuss, agreement, review, resume, watch } from "./interview.js"
import { serve } from "./browser.js"
import { identify, identifyShell } from "./host.js"
import { languages } from "./locales.js"
import pkg from "../plugin/plugin.json"
import { latestReleaseUrl } from "../release.mjs"

const uri = "ui://bbq/interview.html"
const html = () => readFileSync(join(__dirname, "panel.html"), "utf8")

// The harness can ask about an update before BBQ touches the session directory.
let store
function getStore() {
  return store ??= openStore()
}

const releaseCheck = process.env.BBQ_NO_UPDATE_CHECK ? false : { installed: pkg.version, url: latestReleaseUrl }

// Keep the hint on resume and for older skills that read it on start.
function opened(state) {
  if (state.conflict) return state
  return { ...state, releaseCheck }
}

const operations = {
  list_languages: {
    description: "List available panel language codes for start_interview and resume_interview.",
    schema: z.object({}).strict(), readOnly: true, run: () => ({ languages })
  },
  get_release_check: {
    description: "Get the running BBQ version and release URL before a new interview. If releaseCheck is false, skip the check. Otherwise use the harness to check once. For a newer stable package, ask whether to update and wait for the user before starting.",
    schema: z.object({}).strict(), readOnly: true, run: () => ({ releaseCheck })
  },
  start_interview: {
    description: "Call get_release_check first. If an update is available, wait for the user to choose to continue on the current version. Start a private interview with the requested skill (default bbq). Prepare the first question and up to five follow-ups assuming the user accepts each recommendation. Call show_interview next.",
    schema: start, run: (data, host) => opened(getStore().create(data, host))
  },
  resume_interview: {
    description: "Resume a stopped interview only when the user asks to continue it. Supply the invoked skill and saved revision. Reopen the same session.",
    schema: resume, run: (data, host) => opened(getStore().resume(data, host))
  },
  plan_questions: {
    description: "Replace prepared follow-ups after checking that each still applies if the user accepts the preceding recommendations. If current is null, include the next question first. On conflict, re-evaluate the returned state.",
    schema: plan, run: data => getStore().publish(data)
  },
  discuss_question: {
    description: "When current is null, send a plain chat message. Answer first. Offer short choices as soon as you can recommend a direction or explain alternatives, even on the first turn. Wait for the reply. For explicit agreement use record_agreement instead.",
    schema: discuss, run: data => getStore().publish(data)
  },
  record_agreement: {
    description: "After an unambiguous typed decision in a discussion, record it once and continue with plan_questions or review_interview. If the reply is tentative, qualified or asks a question, keep discussing. Never approve the final review here.",
    schema: agreement, run: data => getStore().publish(data)
  },
  review_interview: {
    description: "Prepare the summary and exactly three follow-ups, each extending the same topic the user just explored. The panel first asks whether to wrap up or keep going. Wrap up opens the review. Keep going opens the topic discussion. Revised summaries open directly.",
    schema: review, run: data => getStore().publish(data)
  },
  wait_for_answer: {
    description: "Read a BBQ interview. Set after to the latest revision to wait up to 40 seconds. If stopped, stop without confirming or waiting again. Wait again on unchanged or while current.purpose is closing or topic. When nextTopic appears, ask about it in the same interview. If unopened, use the browser fallback.",
    schema: watch, readOnly: true, run: (data, host, signal) => getStore().wait(data, signal)
  }
}

function result(value) {
  return { structuredContent: value, content: [{ type: "text", text: JSON.stringify(value) }] }
}

async function connect() {
  const server = new McpServer({ name: pkg.name, version: pkg.version }, {
    instructions: "Follow the BBQ panel skill and read its private grilling instructions before starting or resuming. Before start_interview, call get_release_check and use the harness to check releaseCheck.url once if provided. Only for a newer stable package, ask whether to update and wait for the reply before creating a session. Never install automatically or interrupt a resume. For bbq-with-docs also read its domain-modeling instructions. Leave the user's files untouched for bbq. A rough idea is enough to start. No project or repository is required. Use plain chat replies in discuss_question. Offer choices as soon as the alternatives are clear. A decision button or explicit typed decision settles a discussion. Use record_agreement for the latter and continue without asking again. Supply three distinct follow-ups on the latest substantive decision with each review. Keep all three on the current subject, even after a documentation approval. Keep going opens the topic discussion automatically. When nextTopic appears, ask about it without counting it as a decision. Keep checking wait_for_answer until the user confirms or stops. A stopped interview stays saved until explicitly resumed."
  })
  const host = () => identify(server.server.getClientVersion())
  for (const [name, op] of Object.entries(operations)) {
    server.registerTool(name, {
      description: op.description, inputSchema: op.schema,
      annotations: { readOnlyHint: op.readOnly ?? false, destructiveHint: false, openWorldHint: false },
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
    const panel = getStore().panel(ctx._meta?.["openai/session"], session)
    const client = host()
    if (client) panel.host = client
    return result(panel)
  })

  server.registerTool("read_panel", {
    description: "Refresh the current question and the titles of prepared follow-ups.",
    inputSchema: { session: z.string().uuid() },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { visibility: ["app"] } }
  }, async input => result(getStore().interact(input.session, { kind: "read" })))
  server.registerTool("interview_panel", {
    description: "Record the user's panel action or discussion reply.",
    inputSchema: { session: z.string().uuid(), action },
    annotations: { destructiveHint: false, openWorldHint: false },
    _meta: { ui: { visibility: ["app"] } }
  }, async input => result(getStore().interact(input.session, input.action)))
  await server.connect(new StdioServerTransport())
}

// Harnesses that get called back when a background command exits can run this
// instead of repeated waits. It stays quiet until the interviewer has something to do.
async function watchInterview(input) {
  const openBy = Date.now() + 10 * 60000
  for (;;) {
    const state = await getStore().wait(input)
    if (state.unopened && Date.now() < openBy) await sleep(1000)
    else if (!state.unchanged) return state
  }
}

// The CLI shares exactly the same validation and state as MCP, including
// when a thread was opened before plugin installation and has no BBQ tools.
async function main() {
  const [command, session, argument] = process.argv.slice(2)
  if (!command) return connect()
  if (command === "serve") {
    const port = z.coerce.number().int().min(1).max(65535).optional().parse(argument)
    const { url } = await serve({ store: getStore(), session, html, action, port })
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
