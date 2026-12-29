import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { stoppedSession } from "./session.mjs"

const scripts = import.meta.dirname
const directory = resolve(scripts, "../../../../test/spec/tasks")
const text = z.string().trim().min(1)
const brief = { tester: text, accept: text }
const resumable = ["bbq", "bbq-with-docs", "bbq-a-plan-document"]
const step = z.union([
  z.object({ ...brief, skill: z.enum([...resumable, "bbq-setup", "bbq-review"]), request: text }).strict(),
  z.object({ ...brief, skill: z.enum(resumable), resume: z.string().regex(/^[a-z0-9-]+$/) }).strict()
])
const single = z.object({ environment: text, steps: z.array(step).min(1) }).strict()
const sequence = z.object({ environment: text, sequence: z.array(text).min(1) }).strict()
const names = readdirSync(directory).filter(name => name.endsWith(".yaml")).map(name => name.slice(0, -5)).sort()

function read(name) {
  if (!names.includes(name)) throw new Error("Unknown task. Choose " + names.join(", "))
  return parse(readFileSync(join(directory, name + ".yaml"), "utf8"))
}

function task(name) {
  if (name === "-") return single.parse(parse(readFileSync(0, "utf8")))
  const data = single.or(sequence).parse(read(name))
  if (data.steps) return data
  // A sequence deliberately carries the same project through independent requests.
  return { environment: data.environment, steps: data.sequence.flatMap(id => single.parse(read(id)).steps) }
}

function prepared(steps) {
  const first = steps[0]
  for (const step of steps.slice(1)) {
    if (step.resume && (step.resume !== "previous" || !first.resume || step.skill !== first.skill)) {
      throw new Error("Resume the first session with its original skill and resume: previous")
    }
  }
  if (!first.resume) return
  const file = join(directory, "../sessions", first.resume + ".yaml")
  const data = z.object({
    title: text, accepted: z.number().int().nonnegative().default(0), tester: text,
    questions: z.array(z.object({ question: text, recommendation: text, why: text.optional() }).strict()).min(1).max(6)
  }).strict().parse(parse(readFileSync(file, "utf8")))
  if (data.accepted >= data.questions.length) throw new Error("Leave a question for the resumed interview.")
  return data
}

// This is the entire handoff to the interviewer. Never forward the task object.
function interview(workspace, skill, request) {
  return `$${skill} ${request}

Work in ${workspace}/project. Set that working directory on every command. This is the full project. Use ${workspace}/home for personal settings, including .config/bbq/BBQ.md.

Use the local skill at ${workspace}/build/skills/${skill}/SKILL.md and its linked instructions. Use ${workspace}/bbq for all BBQ operations, including JSON commands on stdin. The executable sets the home and session directory. Do not use global BBQ tools or other installations.

This client supports MCP panels. To present each panel, run ${workspace}/bbq show_interview SESSION_ID once with the actual ID as a positional argument. Tell your parent agent when the panel is ready. The client opens it and handles all panel actions. Keep handling answers with wait_for_answer. If unopened, wait again while the client connects. Do not start a browser server.

For questions outside the panel, including setup offers, message your parent agent directly and wait for its reply. Do not use host input tools. Finish delivery and close outstanding waits before reporting back.`
}

const [name = "list", build, ...rest] = process.argv.slice(2)
if (rest.length) throw new Error("Usage: node tasks.mjs list | TASK [BUILD]")
if (name === "list") {
  for (const id of names) {
    const { environment, steps } = task(id)
    prepared(steps)
    console.log(id, environment, steps.map(item => item.skill).join(", "))
  }
} else {
  const { environment, steps } = task(name)
  const seed = prepared(steps)
  const args = [join(scripts, "prepare.mjs"), environment]
  if (build) args.push(build)
  const run = execFileSync(process.execPath, args, { encoding: "utf8" }).trim()
  try {
    const session = seed && await stoppedSession(run, steps[0].skill, seed)
    const requests = steps.map(({ skill, request, resume, tester }, index) => ({
      interview: interview(run, skill, resume ? "resume " + session : request),
      tester: seed && index === 0 ? seed.tester + "\n" + tester : tester,
      resume: resume ? session : undefined
    }))
    // The runner receives one request at a time. Only the caller gets the criteria.
    writeFileSync(join(run, "requests.json"), JSON.stringify(requests))
    console.log(JSON.stringify({ run, steps: requests.map((request, i) => ({ ...request, accept: steps[i].accept })) }, null, 2))
  } catch (error) {
    rmSync(run, { recursive: true, force: true })
    throw error
  }
}
