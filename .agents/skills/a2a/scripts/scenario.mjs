import { existsSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { recorder } from "./inspect.mjs"

// Both clients use the same request boundaries and evidence checkpoints.
// The runner sees the user's side of one request at a time.
export function scenario(run, { show, hide, read }) {
  const requests = JSON.parse(readFileSync(join(run, "requests.json"), "utf8"))
  const record = recorder(run, read)
  const handoff = join(run, "panel.session")
  let step = 0, session, failure

  async function next() {
    if (failure) throw failure
    if (step > requests.length) throw new Error("The run has ended.")
    const request = requests[step]
    let previous
    if (!step) previous = await record(1, "start", request.resume)
    else {
      if (existsSync(handoff) && readFileSync(handoff, "utf8").trim() !== session) {
        throw new Error("Open the new panel before finishing this request.")
      }
      if (!session && requests[step - 1].resume) throw new Error("The requested interview was never reopened.")
      previous = await record(step, "complete", session)
      await hide()
      rmSync(handoff, { force: true })
    }
    if (request?.resume && (previous?.session !== request.resume || !previous.stopped)) {
      throw new Error("The requested session must have stopped before resuming.")
    }
    step++
    session = undefined
    if (!request) return "Run complete"
    return { interview: request.interview, tester: request.tester }
  }

  async function open() {
    if (failure) throw failure
    const request = requests[step - 1]
    if (!request) throw new Error("No active request.")
    if (!existsSync(handoff)) throw new Error("Wait for the interviewer to present the panel.")
    const id = readFileSync(handoff, "utf8").trim()
    if (request.resume && id !== request.resume) throw new Error("The panel does not match the requested session.")
    if (session === id) throw new Error("This panel is already open.")
    if (session) {
      // Setup and the original request share one interviewer, but have separate deliveries.
      await record(step, "handoff", session)
      await hide()
    }
    async function before(action, visible) {
      if (failure) throw failure
      try {
        await record(step, "before", id, { action, visible })
      } catch (error) {
        failure = new Error("Could not record evidence. Submission blocked.", { cause: error })
        throw failure
      }
    }
    try {
      const visible = await show(id, before)
      await record(step, "open", id, { visible })
      session = id
      return visible
    } catch (error) {
      await hide()
      throw error
    }
  }

  return { next, open }
}
