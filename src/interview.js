import { existsSync, mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { setTimeout as sleep } from "node:timers/promises"
import { agentIdleMs, createEngine, panelTitle } from "./engine.js"
export * from "./engine.js"

export function sessionDirectory() {
  if (process.env.BBQ_DATA) return process.env.BBQ_DATA
  // Keep older installs on one database while existing interviews are live.
  if (process.env.GRILL_DATA) return process.env.GRILL_DATA
  const state = join(homedir(), ".local", "state")
  const current = join(state, "bbq")
  const previous = join(state, "grill")
  if (!existsSync(join(current, "sessions.sqlite")) && existsSync(join(previous, "sessions.sqlite"))) return previous
  return current
}

// One local store connects the agent's tools, the desktop panel and the optional
// browser tab. Each write compares the snapshot it used in a single SQL update.
export function openStore(directory = sessionDirectory()) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(directory, "sessions.sqlite"), { timeout: 5000 })
  db.exec(`CREATE TABLE IF NOT EXISTS interviews (
    id TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL, seen INTEGER, agent INTEGER
  );
  CREATE TABLE IF NOT EXISTS panels (scope TEXT PRIMARY KEY, id TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS dismissed_setup (root TEXT PRIMARY KEY);`)

  // The host supplies the canonical repository root. An empty key is the
  // single global preference. These choices do not affect release checks.
  function offer({ root, dismiss }) {
    const has = db.prepare("SELECT 1 FROM dismissed_setup WHERE root = ?")
    if (has.get("") || has.get(root)) return { choices: [] }
    const previous = db.prepare("SELECT 1 FROM dismissed_setup LIMIT 1").get()
    if (dismiss) {
      if (dismiss === "everywhere" && !previous) throw new Error("Offer a repository dismissal first.")
      db.prepare("INSERT OR IGNORE INTO dismissed_setup(root) VALUES(?)").run(dismiss === "repository" ? root : "")
      return { choices: [] }
    }
    return { choices: ["Yes", "Not right now", ...(previous
      ? ["No, don't ask in this folder again", "No, never ask again"]
      : ["No, don't ask again"])] }
  }

  function insert(state) {
    db.prepare("INSERT INTO interviews(id, version, data, agent) VALUES(?,?,?,?)")
      .run(state.session, state.revision, JSON.stringify(state), Date.now())
  }

  function read(id) {
    const row = db.prepare("SELECT data FROM interviews WHERE id = ?").get(id)
    if (!row) throw new Error("Interview unavailable")
    // Sessions saved without a skill came from the original documentation workflow.
    const state = JSON.parse(row.data)
    state.skill ??= "bbq-with-docs"
    return state
  }

  function replace(state, version) {
    // Continue later ends the agent's wait. Resuming in the panel can restore
    // the question immediately, but the agent must check in again from chat.
    return db.prepare(`UPDATE interviews SET version = ?, data = ?, agent = CASE WHEN ? THEN NULL ELSE agent END
      WHERE id = ? AND version = ?`)
      .run(state.revision, JSON.stringify(state), state.stopped ? 1 : 0, state.session, version).changes === 1
  }

  function markActive(id) {
    db.prepare("UPDATE interviews SET agent = ? WHERE id = ?").run(Date.now(), id)
  }

  const engine = createEngine({ insert, read, replace, markActive })

  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE")
    try {
      const result = fn()
      db.exec("COMMIT")
      return result
    } catch (error) {
      db.exec("ROLLBACK")
      throw error
    }
  }

  // Commit a rebuilt draft before the first write. Resume and other CLI
  // processes must not change its approval while files are being delivered.
  function deliver(id, save, prepare) {
    function commit(state) {
      const expected = state.revision++
      if (!replace(state, expected)) throw new Error("The interview changed during delivery.")
    }
    const revision = transaction(() => {
      const state = read(id)
      if (prepare?.(state)) commit(state)
      return state.revision
    })
    return transaction(() => {
      const state = read(id)
      if (state.revision !== revision) throw new Error("The interview changed during delivery.")
      const pending = state.setupBatch || state.setup?.pending || (state.lessons && (state.done || state.saveLessonsOnStop))
      const result = save(state)
      if (pending) commit(state)
      return result
    })
  }

  function interact(id, input) {
    const now = Date.now()
    const row = db.prepare("SELECT seen, agent FROM interviews WHERE id = ?").get(id)
    if (!row) throw new Error("Interview unavailable")
    if (!row.seen || now - row.seen > 30000) db.prepare("UPDATE interviews SET seen = ? WHERE id = ?").run(now, id)
    return { ...engine.interact(id, input), idle: row.agent === null || now - row.agent > agentIdleMs }
  }

  async function wait({ session: id, after }, signal, timeout = 40000) {
    const state = read(id)
    if (state.stopped || state.done) return state
    markActive(id)
    if (after !== state.revision) return state
    const until = Date.now() + timeout
    let openedBy
    const check = db.prepare("SELECT version, seen FROM interviews WHERE id = ?")
    for (;;) {
      const row = check.get(id)
      if (!row) throw new Error("Interview unavailable")
      if (after !== row.version) return read(id)
      const now = Date.now()
      // Another panel may open partway through this wait and reset seen.
      if (row.seen) {
        openedBy = undefined
        if (now - row.seen > 300000) return { revision: after, disconnected: true }
      } else {
        openedBy ??= now + 4500
        if (now >= openedBy) return { revision: after, unopened: true }
      }
      if (now >= until) return { revision: after, unchanged: true }
      await sleep(120, undefined, { signal })
    }
  }

  // A thread tab is opened with empty arguments. Only bind it to a session
  // explicitly shown in that conversation, never the latest interview globally.
  function panel(scope, id) {
    const reopening = Boolean(id)
    if (!id && scope) id = db.prepare("SELECT id FROM panels WHERE scope = ?").get(scope)?.id
    if (!id) return { empty: true }
    const state = read(id)
    if (!reopening && state.setup && state.done) return { empty: true }
    if (reopening) db.prepare("UPDATE interviews SET seen = NULL WHERE id = ?").run(id)
    if (scope) db.prepare("INSERT OR REPLACE INTO panels (scope, id) VALUES (?,?)").run(scope, id)
    const view = { session: state.session, title: panelTitle(state.title) }
    if (state.language) view.language = state.language
    return view
  }

  return { ...engine, interact, wait, panel, offer, deliver, close: () => db.close() }
}
