import { readMarkdown, writeMarkdown } from "./markdown-files.js"
import { planPath } from "./plans.js"

export function readPlan(path) {
  const file = readMarkdown(process.cwd(), planPath.parse(path))
  if (!file) throw new Error("Expected an existing regular Markdown file at " + path + ".")
  return file
}

function updatePlan({ existingPlan, planPath, planEdits, summary }) {
  if (existingPlan.path !== planPath || !planEdits?.length) throw new Error("Confirm edits to the original plan before saving.")
  if (existingPlan.directory && existingPlan.directory !== process.cwd()) throw new Error("Run save-plan from the original working directory.")

  const current = readPlan(planPath)
  const changed = "The plan changed since the interview started. Review the latest file before applying changes."
  if (current.markdown !== existingPlan.markdown) throw new Error(changed)
  writeMarkdown(process.cwd(), planPath, current, summary, changed)
}

export function savePlan(state) {
  if (state.skill !== "bbq-a-plan-document" || !state.done || !state.summary) throw new Error("Confirm the plan before saving it.")
  if (state.existingPlan) updatePlan(state)
  else writeMarkdown(process.cwd(), state.planPath, null, state.summary + "\n")
  return state.planPath
}
