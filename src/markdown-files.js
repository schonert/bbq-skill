import { closeSync, fchmodSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { markdownPath } from "./plans.js"

// Only called by the local CLI. The directory comes from the user's working
// directory or an ancestor inside the same checkout, never a tool argument.
function checkPath(directory, value, create) {
  const path = markdownPath.parse(value)
  let parent = directory
  for (const part of path.split("/").slice(0, -1)) {
    parent = join(parent, part)
    const entry = lstatSync(parent, { throwIfNoEntry: false })
    if (!entry && create) mkdirSync(parent)
    else if (!entry) return
    else if (!entry.isDirectory()) throw new Error("Expected a directory at " + parent + ". Links and files are left untouched.")
  }
  return join(directory, path)
}

export function readMarkdown(directory, path) {
  const target = checkPath(directory, path)
  const file = target && lstatSync(target, { throwIfNoEntry: false })
  if (!file) return null
  if (!file.isFile()) throw new Error("Expected a regular Markdown file at " + path + ".")
  const bytes = readFileSync(target)
  const markdown = bytes.toString("utf8")
  if (!bytes.equals(Buffer.from(markdown)) || markdown.includes("\0")) throw new Error("Expected UTF-8 text at " + path + ".")
  return { path, markdown, mode: file.mode & 0o777 }
}

export function writeMarkdown(directory, path, original, markdown, changed) {
  const target = checkPath(directory, path, !original)
  if (!original) return writeFileSync(target, markdown, { flag: "wx" })
  if (!target) throw new Error(changed)

  // Stage next to the file so a write failure cannot truncate the original.
  const temporary = join(dirname(target), ".bbq-" + crypto.randomUUID() + ".tmp")
  const fd = openSync(temporary, "wx", 0o600)
  try {
    try {
      writeFileSync(fd, markdown)
      fchmodSync(fd, original.mode)
    } finally {
      closeSync(fd)
    }
    const latest = readMarkdown(directory, path)
    if (latest?.markdown !== original.markdown || latest.mode !== original.mode) throw new Error(changed)
    renameSync(temporary, target)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}
