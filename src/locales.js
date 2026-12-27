import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"

const placeholders = text => (text.match(/\{[^}]*\}/g) ?? []).sort().join()

export function loadLocales(directory) {
  const locales = {}
  for (const file of readdirSync(directory).sort()) {
    const match = /^(.+)\.(json|ya?ml)$/.exec(file)
    if (!match) continue
    const language = new Intl.Locale(match[1]).baseName
    if (Object.hasOwn(locales, language)) throw new Error("Duplicate locale for " + language)
    const source = readFileSync(join(directory, file), "utf8")
    const copy = match[2] === "json" ? JSON.parse(source) : parse(source)
    if (!copy || typeof copy !== "object" || Array.isArray(copy)) throw new Error("Invalid locale " + file)
    for (const [key, text] of Object.entries(copy)) {
      if (typeof text !== "string" || !text.trim()) throw new Error("Invalid translation for " + language + "." + key)
    }
    locales[language] = copy
  }

  // Every language offered to an agent must cover the entire panel.
  const keys = Object.keys(locales.en ?? {})
  if (!keys.length) throw new Error("Missing English fallback locale")
  for (const [language, copy] of Object.entries(locales)) {
    for (const key of keys) {
      if (!Object.hasOwn(copy, key)) throw new Error("Missing translation for " + language + "." + key)
      if (placeholders(copy[key]) !== placeholders(locales.en[key])) throw new Error("Check placeholders in " + language + "." + key)
    }
    if (Object.keys(copy).length !== keys.length) throw new Error("Unexpected translation keys in " + language)
  }
  return locales
}

export const locales = loadLocales(join(import.meta.dirname, "locales"))
export const languages = Object.keys(locales)
