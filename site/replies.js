// Match whole phrases, never fragments like "rain" in "train". Scripts are
// plain text, so authors don't have to write regular expressions.
export function words(text) {
  return text.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
}

function match(text, phrases = []) {
  let best = ""
  for (const phrase of phrases) {
    const key = words(phrase)
    if (key.length > best.length && (" " + text + " ").includes(" " + key + " ")) best = key
  }
  return best
}

export function direction(text, card) {
  const agree = match(text, [...(card.agree ?? []), card.options?.[0] ?? card.recommendation ?? ""])
  const disagree = match(text, [...(card.disagree ?? []), card.options?.[1] ?? ""])
  if (agree || disagree) {
    const key = agree.length > disagree.length ? agree : disagree
    const before = text.slice(0, text.indexOf(key))
    const negative = /\b(not|dont|never|avoid|shouldnt|cant|wont|dont want to) $/.test(before)
    return (key === agree) !== negative ? "agree" : "disagree"
  }
}

export function isQuestion(text) {
  return /[?？؟]$/.test(text) || /^(why|what|when|who|where|how|could we|can we|should we|explain)\b/.test(words(text))
}

export function optionIndex(text, options) {
  const ordinal = text.match(/^(?:the |option )?(first|second|third|[123])(?: one| option)?$/)?.[1]
  if (ordinal) return ({ first: 1, second: 2, third: 3 }[ordinal] ?? Number(ordinal)) - 1
  return options.findIndex(label => words(label) === text)
}

export function findTopic(text, candidates) {
  const query = words(text)
  let topic, length = 0
  for (const card of candidates) {
    const key = match(query, [card.question, ...(card.match ?? [])])
    if (key.length > length) {
      topic = card
      length = key.length
    }
  }
  return topic
}

// A number can change the recommendation itself. Only substitute quantities
// that belong to this particular problem, never an arbitrary number in a reply.
const counts = "zero one two three four five six seven eight nine ten eleven twelve".split(" ")
export function adapt(card, text) {
  if (!card.adapt || !text) return card
  const digits = words(text).replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g,
    n => counts.indexOf(n))
  if (card.adapt === "grill") {
    const count = Number(digits.match(/\b(?:fits?|holds?|space for|room for|only|cook) (?:only )?([1-5])\b/)?.[1])
    if (!count) return card
    const rest = 6 - count
    return {
      ...card, context: "The grill holds " + count + (count === 1 ? " patty." : " patties."),
      recommendation: "Grill " + count + " and cook the other " + rest + " in a skillet on the stove.",
      why: "With the grill alone, each group of six would need " + Math.ceil(6 / count) + " batches."
    }
  }
  if (card.adapt === "expiry") {
    const lifetime = digits.match(/\b([1-9]\d{0,3}) (minute|hour|day|week)s?\b/)
    if (!lifetime) return card
    const [duration, amount, unit] = lifetime
    const hours = Number(amount) * { minute: 1 / 60, hour: 1, day: 24, week: 168 }[unit]
    return {
      ...card,
      context: "Sam gets the invitation at noon on Friday and returns at noon on Monday.",
      recommendation: "Expire the link after " + duration + " and include the exact deadline in Sam’s email.",
      why: hours <= 72 ? "By Monday the link will have expired. Sam will need a way to request a new one."
        : "Sam can still join on Monday without asking for another invitation.",
      options: ["Use " + duration, "Let the admin set the deadline"]
    }
  }
  return card
}
