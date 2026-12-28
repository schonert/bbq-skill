import { main } from "./server.js"

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
