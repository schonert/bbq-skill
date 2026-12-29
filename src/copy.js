import { command } from "./host.js"
import { languages, locales } from "./locales.js"

// The interview language can differ from the panel language.
const openings = new Map()
for (const copy of Object.values(locales)) {
  for (const key of ["yes", "no"]) openings.set(copy[key].toLowerCase(), key)
}

function matchLanguage(locale) {
  const parts = (locale ?? "").toLowerCase().split(/[-_]/)
  while (parts.length) {
    const tag = parts.join("-")
    const match = languages.find(language => language.toLowerCase() === tag)
    if (match) return match
    parts.pop()
  }
  return "en"
}

export function localize(locale, host, language) {
  const selected = Object.hasOwn(locales, language) ? language : matchLanguage(locale)
  document.documentElement.lang = selected
  const copy = locales[selected]
  const values = {
    agent: host?.name ?? copy.theAgent,
    bbq: command("bbq", host),
    bbqPlan: command("bbq-a-plan-document", host),
    bbqWithDocs: command("bbq-with-docs", host)
  }
  const format = (text, skill) => text.replace(/\{(\w+)\}/g, (_, key) => key === "skill" ? command(skill, host) : values[key])
  return {
    ...copy,
    agent: host?.name ?? copy.agent,
    saved: skill => format(copy.saved, skill),
    paused: skill => format(copy.paused, skill),
    empty: format(copy.empty),
    caution: format(copy.caution),
    resend: format(copy.resend),
    accept(recommendation) {
      const first = recommendation.trimStart().split(/[\s.,:;!?…–—]/, 1)[0].toLowerCase()
      return copy[openings.get(first) ?? "accept"]
    }
  }
}
