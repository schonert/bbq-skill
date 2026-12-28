import "./csp.js"
// Prototype only. The client must support tools registered by the view.
// The remote launcher's only inputs are {}. It never runs the interview tools.
import { App } from "@modelcontextprotocol/ext-apps"
import { createView } from "./view.js"
import { version } from "../../plugin/plugin.json"

const app = new App({ name:"BBQ", version }, { availableDisplayModes:["fullscreen"] })
const room = createView(sendTurn)
const fallback = "Continue in chat. Your reply is still in this panel."

async function sendTurn(state) {
  if (state.stopped) return
  const {session, revision, answers, discussion, feedback, nextTopic, reconsider, done} = state
  // Only report user-visible decisions and changes. Don't include withdrawn
  // recommendations or a prepared summary that has not been opened yet.
  const share = a => ({id:a.id, question:a.question, kind:a.kind, text:a.text})
  const data = {session, revision, answers:answers.map(share), discussion, feedback,
    nextTopic, reconsider:reconsider?.map(share), done}
  const text = done ? "I confirm the review." : "Continue this interview in the open BBQ panel.\n"+JSON.stringify(data)
  const hint = message => {
    if (!done && room.read().revision === revision) room.ui.notify(message)
  }
  if (!app.getHostCapabilities()?.message?.text) return hint(fallback)
  try {
    const reply = await app.sendMessage({ role:"user", content:[{type:"text",text}] })
    if (reply.isError) hint(fallback)
    else hint("Waiting for the next question. If it doesn't appear, continue in chat.")
  } catch { hint(fallback) }
}

for (const [name, op] of Object.entries(room.commands)) {
  app.registerTool(name,{description:op.description,inputSchema:op.schema},data=>{
    const {session,revision,conflict} = room.run(name, data)
    return {isError:!!conflict, content:[{type:"text",text:JSON.stringify({session,revision,conflict})}]}
  })
}
room.ui.waiting("Ask for the first question in chat.")
app.onhostcontextchanged = room.ui.theme
app.connect().catch(()=>room.ui.waiting("Open this panel inside an interview host or continue in chat."))
