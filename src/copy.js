import { command } from "./host.js"
import { languages, locales } from "./locales.js"

// The interview language can differ from the panel language.
const openings = new Map()
for (const copy of Object.values(locales)) {
  for (const key of ["yes", "no"]) openings.set(copy[key].toLowerCase(), key)
}

export function opening(recommendation) {
  const first = recommendation.trimStart().split(/[\s.,:;!?…–—]/, 1)[0].toLowerCase()
  return openings.get(first)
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
    bbqSetup: command("bbq-setup", host),
    bbqReview: command("bbq-review", host),
    bbqPlan: command("bbq-a-plan-document", host),
    bbqWithDocs: command("bbq-with-docs", host)
  }
  const format = (text, skill) => text.replace(/\{(\w+)\}/g, (_, key) => key === "skill" ? skill : values[key])
  return {
    ...copy,
    agent: host?.name ?? copy.agent,
    source(item) {
      if (item.status === "missing") return copy.missingSource.replace("{path}", () => item.path)
      const action = item.access === "reference" ? "reference" : item.creating ? "create" : item.pending ? "planned" : "managed"
      const key = action + item.role[0].toUpperCase() + item.role.slice(1)
      const audience = item.audience === "bbq" ? copy.bbqOnly : copy.allAgents
      return copy[key].replace("{audience}", audience).replace("{path}", () => item.path)
    },
    advisory: path => copy.advisory.replace("{path}", () => path),
    agentInstruction: path => copy.agentInstruction.replace("{path}", () => path),
    paused: (skill, session) => format(copy.paused, command(skill, host) + " resume " + session),
    empty: format(copy.empty),
    caution: format(copy.caution),
    resend: format(copy.resend),
    accept: recommendation => copy[opening(recommendation) ?? "accept"]
  }
}
