import { closeSync, fchmodSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { planPath } from "./plans.js"

// Only the CLI has a working directory chosen by the user. MCP and panel
// actions operate on the saved snapshot and never open workspace paths.
function checkPath(value, create) {
  const path = planPath.parse(value)
  let directory = process.cwd()
  for (const part of path.split("/").slice(0, -1)) {
    directory = join(directory, part)
    const entry = lstatSync(directory, { throwIfNoEntry: false })
    if (!entry && create) mkdirSync(directory)
    else if (!entry?.isDirectory()) throw new Error("Expected a directory at " + directory + ". Links and files are left untouched.")
  }
  return path
}

export function readPlan(path) {
  path = checkPath(path, false)
  const file = lstatSync(path, { throwIfNoEntry: false })
  if (!file?.isFile()) throw new Error("Expected an existing regular Markdown file at " + path + ".")
  const bytes = readFileSync(path)
  const markdown = bytes.toString("utf8")
  if (!bytes.equals(Buffer.from(markdown))) throw new Error("The existing plan must use UTF-8.")
  return { path, markdown, mode: file.mode & 0o777 }
}

function updatePlan({ existingPlan, planPath, planEdits, summary }) {
  if (existingPlan.path !== planPath || !planEdits?.length) throw new Error("Confirm edits to the original plan before saving.")
  if (existingPlan.directory && existingPlan.directory !== process.cwd()) throw new Error("Run save-plan from the original working directory.")

  const current = readPlan(planPath)
  const changed = "The plan changed since the interview started. Review the latest file before applying changes."
  if (current.markdown !== existingPlan.markdown) throw new Error(changed)

  // Stage next to the file so a write failure cannot truncate the user's plan.
  const temporary = join(dirname(planPath), ".bbq-" + crypto.randomUUID() + ".tmp")
  const fd = openSync(temporary, "wx", 0o600)
  try {
    try {
      writeFileSync(fd, summary)
      fchmodSync(fd, current.mode)
    } finally {
      closeSync(fd)
    }
    const latest = readPlan(planPath)
    if (latest.markdown !== current.markdown || latest.mode !== current.mode) throw new Error(changed)
    renameSync(temporary, planPath)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

export function savePlan(state) {
  if (state.skill !== "bbq-a-plan-document" || !state.done || !state.summary) throw new Error("Confirm the plan before saving it.")
  if (state.existingPlan) updatePlan(state)
  else writeFileSync(checkPath(state.planPath, true), state.summary + "\n", { flag: "wx" })
  return state.planPath
}
