import { readFileSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { z } from "zod"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server"
import { interviewTools } from "./commands.js"
import { openStore, action, watch } from "./interview.js"
import { readPlan, savePlan } from "./plan-files.js"
import { project, prepareGuidance, prepareDelivery, saveGuidance, setupDraft, lessonDraft } from "./guidance-files.js"
import { previousChanges, visibleChanges } from "./guidance-selection.js"
import { serve } from "./browser.js"
import { identify, identifyShell } from "./host.js"
import { languages } from "./locales.js"
import pkg from "../plugin/plugin.json"
import { latestReleaseUrl } from "../release.mjs"

const uri = `ui://bbq/${pkg.version}/interview.html`
const html = () => readFileSync(join(__dirname, "panel.html"), "utf8")

// The harness can ask about an update before BBQ touches the session directory.
let store
function getStore() {
  return store ??= openStore()
}

const releaseCheck = process.env.BBQ_NO_UPDATE_CHECK ? false : { installed: pkg.version, url: latestReleaseUrl }
const research = "Before drafting questions, run local project --context when available, read the glossary and research the topic in relevant docs, decisions, code and tests. Read applicable project rules. For plans, read the matching planning guide before asking. Use the team's terms and ask only about unresolved choices."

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
    description: "Get the running BBQ version and update policy. Follow the panel skill. Skip false, use the installed check-update command for standalone packages and check release metadata once for Node packages.",
    schema: z.object({}).strict(), readOnly: true, run: () => ({ releaseCheck })
  },
  ...interviewTools(getStore,
    "Call get_release_check first and follow the panel skill. " + research + " Start a private interview with the requested skill (default bbq). Prepare the first question and up to five follow-ups assuming the user accepts each recommendation. For an existing plan capture the original with start_interview --plan PATH or supply existingPlan. For bbq-review use skill bbq, setup {}, project and questions [], then run local review-setup with current true before show_interview.", opened),
  wait_for_answer: {
    description: "Read a BBQ interview. Set after to the latest revision to wait up to 40 seconds. If setupDeferred, leave project files alone and continue any pending request. If interviewDiscarded, end immediately without saving or offering resume. If stopped, save only explicitly requested lessons and stop waiting. If wrapRequested, prepare the review now without asking more questions. Wait again on unchanged, setupWelcome, an open summary with changed guidance selections, or while current.purpose is closing or topic. When nextTopic appears, ask about it in the same interview. If unopened, use the browser fallback.",
    schema: watch, readOnly: true, run: (data, host, signal) => getStore().wait(data, signal)
  }
}

// Keep the full original available on start and resume without returning it
// alongside every answer or later draft.
function agentView(command, value) {
  const { setupBatch, lessons, guidance, wrapReturn, workingStatus, ...view } = value
  if (lessons) view.lessons = lessons.items
  const previous = previousChanges(guidance)
  if (previous.length && !view.done && !view.stopped) view.previousGuidance = visibleChanges(previous)
  if (guidance?.approved) {
    const skipped = guidance.cards.filter(card => !card.saved && !card.selected).length
    if (skipped) view.skippedGuidance = skipped
  }
  if (view.existingPlan && command !== "start_interview" && command !== "resume_interview") {
    view.existingPlan = { path: view.existingPlan.path }
  }
  return view
}

function result(value) {
  return { structuredContent: value, content: [{ type: "text", text: JSON.stringify(value) }] }
}

async function connect() {
  const server = new McpServer({ name: pkg.name, version: pkg.version }, {
    instructions: "On start and resume, follow the BBQ panel skill, its private grilling instructions and both applicable BBQ.md files. Before start_interview, call get_release_check and follow the panel skill’s release check for the installed package. " + research +
      " During longer waits for your reply, use update_status to briefly name the current work as it changes." +
      " Never change update preferences or interrupt a resume. For bbq-with-docs also read its domain-modeling instructions. For bbq-a-plan-document review a new plan or focused planEdits to an existingPlan and save only after done is true. Ordinary bbq skips the setup offer. In every interview with managed files, pass project and stage agreed principles, goals, glossary definitions and project rules each round. Save only after confirmation or explicit Save guidance and stop. Follow the product guidance workflow for bbq-setup, bbq-review, setup offers before new plan or docs requests, and managed lessons. Use the local CLI for all project access. A rough idea is enough to start. No project or repository is required. Use concise replies in discuss_question, with Markdown examples when helpful. Offer choices as soon as the alternatives are clear. A decision button or explicit typed decision settles a discussion. Use record_agreement for the latter and continue without asking again. For setup and guidance review use local review-setup. For other reviews supply three distinct follow-ups on the latest substantive decision. Keep all three on the current subject, even after a documentation approval. Keep going opens the topic discussion automatically. When nextTopic appears, ask about it without counting it as a decision. Keep checking wait_for_answer until the user confirms or stops. On wrapRequested, review the decisions so far now. Continue later preserves the interview. Always put the resume command alone in a fenced code block with the host’s skill syntax and the saved session ID. When interviewDiscarded is true, end without saving or offering resume."
  })
  const host = () => identify(server.server.getClientVersion())
  for (const [name, op] of Object.entries(operations)) {
    server.registerTool(name, {
      description: op.description, inputSchema: op.schema,
      annotations: { readOnlyHint: op.readOnly ?? false, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { visibility: ["model"] } }
    }, async (input, ctx) => result(agentView(name, await op.run(input, host(), ctx.signal))))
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
    description: "Apply a panel action, including a confirmed request to discard this interview.",
    inputSchema: { session: z.string().uuid(), action },
    annotations: { destructiveHint: true, openWorldHint: false },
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
export async function main(standalone = false) {
  if (standalone && releaseCheck) releaseCheck.standalone = true
  const [command, session, argument] = process.argv.slice(2)
  if (!command || command === "mcp") return connect()
  if (command === "save-plan") return console.log(savePlan(getStore().read(watch.shape.session.parse(session))))
  if (command === "project") return console.log(JSON.stringify(project(session === "--context")))
  if (command === "review-setup" || command === "stage-lessons") {
    const setup = command === "review-setup"
    const input = (setup ? setupDraft : lessonDraft).parse(JSON.parse(readFileSync(0, "utf8")))
    return console.log(JSON.stringify(agentView(command, prepareGuidance(getStore(), input, setup))))
  }
  if (command === "save-setup" || command === "save-lessons") {
    const id = watch.shape.session.parse(session)
    const setup = command === "save-setup"
    return console.log(JSON.stringify(getStore().deliver(id, state => saveGuidance(state, setup),
      state => prepareDelivery(state, setup, argument))))
  }
  if (command === "serve") {
    const port = z.coerce.number().int().min(1).max(65535).optional().parse(argument)
    const { url } = await serve({ store: getStore(), session, html, action, port })
    console.log(url)
    return
  }
  if (command === "watch") {
    console.log(JSON.stringify(agentView(command, await watchInterview(watch.required().parse({ session, after: Number(argument) })))))
    return
  }
  if (!Object.hasOwn(operations, command)) throw new Error("Unknown BBQ command")
  const op = operations[command]
  const data = JSON.parse(readFileSync(0, "utf8"))
  const fromDisk = command === "start_interview" && session === "--plan"
  if (fromDisk) {
    if (data.existingPlan) throw new Error("Use either --plan or existingPlan.")
    const { path, markdown } = readPlan(argument)
    data.existingPlan = { path, markdown }
  }
  const input = op.schema.parse(data)
  if (fromDisk) input.existingPlan.directory = process.cwd()
  console.log(JSON.stringify(agentView(command, await op.run(input, identifyShell(process.env)))))
}
