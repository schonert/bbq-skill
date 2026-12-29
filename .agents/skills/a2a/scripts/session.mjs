import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

// One private stdio connection to the selected build and this workspace's store.
export async function connect(run) {
  const command = join(run, "bbq")
  const client = new Client({ name: "bbq", version: "1.0.0" })
  async function call(name, args) {
    const result = await client.callTool({ name, arguments: args })
    if (result.isError) throw new Error(result.content[0].text)
    return result.structuredContent
  }
  try {
    await client.connect(new StdioClientTransport({ command, args: ["mcp"], cwd: join(run, "project") }))
    return { call, close: () => client.close() }
  } catch (error) {
    await client.close()
    throw error
  }
}

// Use the selected build's own IDs, revisions and Stop transition.
export async function stoppedSession(run, skill, { title, accepted, questions }) {
  const { call, close } = await connect(run)
  try {
    await call("get_release_check", {})
    const { project } = JSON.parse(execFileSync(join(run, "bbq"), ["project"]))
    const { session } = await call("start_interview", { skill, title, questions, project, language: "en" })
    await call("show_interview", { session })
    let panel = await call("read_panel", { session })
    for (let i = 0; i < accepted; i++) {
      panel = await call("interview_panel", { session, action: { kind: "yes", id: panel.current.id } })
    }
    const stopped = await call("interview_panel", { session, action: { kind: "stop" } })
    if (!stopped.stopped || stopped.answers.length !== accepted || !stopped.current) {
      throw new Error("Could not pause the prepared interview.")
    }
    return session
  } finally {
    await close()
  }
}
