import { action, createEngine } from "../engine.js"
import { interviewTools } from "../commands.js"

// This view owns exactly one interview. Copy on both sides of the storage
// boundary so a failed tool or a consumer retaining an old view cannot edit it.
export function memoryInterview() {
  let saved
  const store = createEngine({
    insert(state) {
      if (saved) throw new Error("Open another panel to start a new interview")
      saved = structuredClone(state)
    },
    read(id) {
      if (!saved || saved.session !== id) throw new Error("Interview unavailable")
      return structuredClone(saved)
    },
    replace(state, expected) {
      if (saved.session !== state.session || saved.revision !== expected) return false
      saved = structuredClone(state)
      return true
    }
  })
  const commands = interviewTools(() => store, "Prepare the first card and up to five follow-ups in this view.")
  function run(name, input) {
    if (!Object.hasOwn(commands, name)) throw new Error("Unknown interview tool")
    const { schema, run } = commands[name]
    return run(schema.parse(input))
  }
  function interact(input = {kind:"read"}) {
    return store.interact(saved?.session, action.parse(input))
  }
  return { commands, run, interact, read: () => store.read(saved?.session) }
}
