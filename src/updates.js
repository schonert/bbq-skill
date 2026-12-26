import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { latestRelease, stable } from "../release.mjs"

const day = 24 * 60 * 60 * 1000

// Only a validated version number reaches the panel or the agent.
export function updateCache(directory, installed) {
  const db = new DatabaseSync(join(directory, "updates.sqlite"))
  db.exec(`CREATE TABLE IF NOT EXISTS releases (id INTEGER PRIMARY KEY, checked INTEGER, latest TEXT);
    CREATE TABLE IF NOT EXISTS notices (
      version TEXT PRIMARY KEY, session TEXT, revision INTEGER,
      agent INTEGER DEFAULT 0, panel INTEGER DEFAULT 0
    )`)

  // Multiple harnesses and short-lived CLI processes can open the same cache.
  function due(now = Date.now()) {
    return db.prepare(`INSERT INTO releases (id, checked) VALUES (1, ?)
      ON CONFLICT(id) DO UPDATE SET checked = excluded.checked
      WHERE checked <= ? OR checked > ?`).run(now, now - day, now).changes === 1
  }

  async function refresh(request = fetch) {
    const { version } = await latestRelease(request, 3000)
    db.prepare("UPDATE releases SET latest = ? WHERE id = 1").run(version)
  }

  function notify(state, audience) {
    if (!state.done && !state.stopped) return state
    const latest = db.prepare("SELECT latest FROM releases WHERE id = 1").get()?.latest
    if (!stable.test(latest) || latest.localeCompare(installed, "en", { numeric: true }) <= 0) return state
    // Deliver to the panel and its interviewer once each, even in separate processes.
    const side = audience === "panel" ? "panel" : "agent"
    const result = db.prepare(`INSERT INTO notices (version, session, revision, ${side}) VALUES (?, ?, ?, 1)
      ON CONFLICT(version) DO UPDATE SET ${side} = 1
      WHERE session = excluded.session AND revision = excluded.revision AND ${side} = 0`)
      .run(latest, state.session, state.revision)
    return result.changes ? { ...state, update: { installed, latest } } : state
  }

  return { due, refresh, notify, close: () => db.close() }
}

// No network wait on the interview path, including the one-shot shell fallback.
// A disabled, locked or offline cache must never prevent an interview.
export function withUpdates(store, cache, launch) {
  if (!cache) return store
  function started(state) {
    try { if (!state.conflict && cache.due()) launch() } catch {}
    return state
  }
  function finish(state, audience) {
    try { return cache.notify(state, audience) } catch { return state }
  }
  return {
    ...store,
    create: (...args) => started(store.create(...args)),
    resume: (...args) => started(store.resume(...args)),
    publish: (...args) => finish(store.publish(...args), "agent"),
    async wait(input, ...args) {
      const state = await store.wait(input, ...args)
      // Reading a stopped interview to resume it is not the end of a new interview.
      return input.after === undefined ? state : finish(state, "agent")
    },
    interact(id, action) {
      const state = store.interact(id, action)
      return action.kind === "read" ? state : finish(state, "panel")
    }
  }
}
