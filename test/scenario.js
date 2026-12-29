import assert from "node:assert/strict"
import { execFile, execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { promisify } from "node:util"

export const scripts = resolve(".agents/skills/a2a/scripts")
export const prepare = join(scripts, "prepare.mjs")
export const tasks = join(scripts, "tasks.mjs")
export const bundle = resolve("plugin/dist/bbq.cjs")

export function startTask(t, name, input) {
  const task = JSON.parse(execFileSync(process.execPath, [tasks, name, bundle], { input, stdio: "pipe" }))
  return { ...task, workspace: workspace(t, task.run) }
}

export async function createRun(t, environment, ...build) {
  const { stdout } = await promisify(execFile)(process.execPath, [prepare, environment, ...build])
  return workspace(t, stdout.trim())
}

function workspace(t, root) {
  assert.equal(dirname(root), realpathSync(tmpdir()))
  const project = join(root, "project")
  const cli = join(root, "bbq")
  const servers = []
  t.after(async () => {
    for (const server of servers) {
      if (server.exitCode === null && server.signalCode === null) {
        server.kill()
        await once(server, "exit")
      }
    }
    rmSync(root, { recursive: true, force: true })
  })
  const file = path => join(project, path)
  const read = path => readFileSync(file(path), "utf8")
  const run = (command, input, ...args) => execFileSync(cli, [command, ...args], {
    input: JSON.stringify(input), encoding: "utf8", stdio: "pipe",
    env: { ...process.env, BBQ_DATA: join(root, "wrong-store") }
  }).trim()
  const call = (...args) => JSON.parse(run(...args))
  const inspect = (...args) => execFileSync(process.execPath, [join(scripts, "inspect.mjs"), root, ...args], { encoding: "utf8" })
  async function serve(session) {
    const path = join(root, "panel.url")
    const old = existsSync(path) && readFileSync(path, "utf8").trim()
    servers.push(spawn(cli, ["serve", session]))
    return t.waitFor(() => {
      const link = readFileSync(path, "utf8").trim()
      assert.ok(link && link !== old)
      return link
    }, { timeout: 5000 })
  }
  async function show(browser, session) {
    const url = await serve(session)
    const page = await browser.newPage({ locale: "en-US" })
    page.setDefaultTimeout(7500)
    await page.goto(url)
    return { page, port: new URL(url).port, click: name => page.getByRole("button", { name, exact: true }).click() }
  }
  assert.deepEqual(call("get_release_check", {}), { releaseCheck: false })
  const { project: info } = call("project")
  assert.equal(info.cwd, project)
  const evidence = () => readdirSync(join(root, "evidence")).sort()
    .map(name => JSON.parse(readFileSync(join(root, "evidence", name), "utf8")))
  return { root, project: info, file, read, run, call, serve, show, inspect, evidence }
}

export function pausedTask(t, name) {
  const { workspace, steps } = startTask(t, name)
  const [skill, command, session] = steps[0].interview.split("\n")[0].split(" ")
  assert.equal(command, "resume")
  const state = workspace.call("wait_for_answer", { session })
  assert.equal(skill, "$" + state.skill)
  assert.equal(state.stopped, true)
  assert.equal(state.answers.length, 1)
  assert.equal(state.ahead.length, 4)
  assert.equal(state.project.cwd, workspace.project.cwd)
  assert.ok(!JSON.stringify(state).includes(steps[0].tester))
  assert.doesNotMatch(steps[0].interview, /ten minutes|station repairs|session[s]?\/workshop/i)
  return { ...workspace, steps, session, state }
}
