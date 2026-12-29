import { randomBytes } from "node:crypto"
import { createServer } from "node:http"

// A fresh key in the URL fragment authorizes one interview without appearing in request URLs.
export async function serve({ store, session, html, action, port = 0 }) {
  const key = randomBytes(32).toString("base64url")
  let expires = Date.now() + 10 * 60000
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; font-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    const reject = code => res.writeHead(code).end()
    if (req.headers.host !== url.host) return reject(403)
    if (req.method === "GET" && req.url === "/") {
      // Reload the local panel after a rebuild without rotating the interview link.
      let page
      try { page = typeof html === "function" ? html() : html }
      catch { return reject(503) }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      return res.end(page)
    }
    if (req.method !== "POST" || req.url !== "/action") return reject(404)
    if (req.headers.authorization !== "Bearer " + key || req.headers.origin !== url.origin) return reject(403)
    try {
      let body = ""
      req.setEncoding("utf8")
      for await (const part of req) {
        body += part
        if (body.length > 65536) return reject(413)
      }
      const result = store.interact(session, action.parse(JSON.parse(body)))
      expires = Date.now() + (result.done || result.interviewDiscarded ? 30000 : result.stopped ? 10 * 60000 : 60 * 60000)
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify(result))
    } catch {
      reject(400)
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen({ port, host: "127.0.0.1" }, resolve)
  })
  // Give the new link the same opening window as a freshly shown desktop panel.
  try {
    if (store.panel(undefined, session).empty) throw new Error("Interview unavailable")
  } catch (error) {
    server.close()
    throw error
  }
  const { address, port: boundPort } = server.address()
  const url = new URL(`http://${address}:${boundPort}/#${key}`)
  const timer = setInterval(() => { if (Date.now() > expires) server.close() }, 5000)
  server.on("close", () => clearInterval(timer))
  return { url: url.href, server }
}
