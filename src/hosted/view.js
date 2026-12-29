import { openMemoryPanel } from "../panel.js"
import { memoryInterview } from "./memory.js"

// Another interviewer turn is needed only when there is no prepared card
// or review to show. A read or stale click never sends another message.
export function createView(onTurn) {
  const room = memoryInterview()
  const ui = openMemoryPanel(async input => {
    const view = room.interact(input)
    if (input.kind !== "read" && !view.conflict &&
        (view.done || view.stopped || (!view.current && !view.summary))) {
      const current = room.read()
      setTimeout(() => {
        if (room.read().revision === current.revision) onTurn(current)
      }, 0)
    }
    return view
  })
  function run(name, input) {
    const state = room.run(name, input)
    if (!state.conflict) ui.display(room.interact())
    return state
  }
  return { ui, run, commands:room.commands, read:room.read }
}
