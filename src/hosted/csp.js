// Set this before creating any schemas, including those in the SDK. Strict
// browser policies forbid the Function constructor Zod can use for parsing.
import { z } from "zod"
z.config({ jitless: true })
