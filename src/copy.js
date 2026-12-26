import { command } from "./host.js"

const en = ({ name, use }) => ({
  stop: "Stop", stopHint: "Stop and save your place", stopped: "Interview stopped",
  saved: skill => "Your place is saved. Use " + use(skill) + " in this conversation to resume.",
  loading: "Opening your interview…", history: "History", decisions: "Your answers",
  findAnswer: "Search history", noMatches: "No matching answers", sendChange: "Send change request",
  question: "Question", ready: "prepared", recommendation: "Recommendation",
  current: "Current", ifYes: "If yes", preview: "Preview", returnToQuestion: "Back to question",
  conditional: "This question assumes you accept the earlier recommendations. Your answers can still change it.",
  discussion: "Discussion", you: "You", agent: name ?? "Agent",
  reply: "Reply…", discuss: "Keep discussing…", sendReply: "Send reply", replying: "Thinking…",
  choices: "Choose a direction", selected: "Selected", agreed: "Agreed",
  yes: "Yes", enter: "Enter", other: "Other…", otherLabel: "Give a different answer",
  submit: "Send answer", skip: "Skip", skipped: "Skipped", previous: "Previous", back: "Back",
  edit: "Change", editing: "Revisiting question", cancel: "Cancel",
  caution: (name ?? "The agent") + " will recheck later decisions if you change this answer.",
  resend: "Send your answer as is to discuss it. " + (name ?? "The agent") + " will recheck later decisions.",
  accepted: "Accepted", custom: "Your answer", checking: "Checking what still applies…",
  preparing: "Preparing the next step…",
  review: "Review your decisions", confirm: "Confirm decisions", changes: "Request a change…",
  completed: "Decisions confirmed", conflict: "This step has changed. Check the latest answer before continuing.",
  failed: "Couldn’t reach BBQ. Reconnect or resume this interview in the original conversation.", retry: "Retry",
  paused: skill => (name ?? "The agent") + " hasn’t checked in recently. Resume with " + use(skill) + " in the original conversation.",
  empty: "Start with " + use("bbq") + " and an idea or decision. Use " + use("bbq-with-docs") + " to document your decisions too.",
  update: "Update the desktop app to use the BBQ panel.",
  release: version => "BBQ " + version + " is available. Use " + use("bbq update") + " to install it.",
})
const da = ({ name, use }) => ({
  stop: "Stop", stopHint: "Stop og gem din plads", stopped: "Interviewet er stoppet",
  saved: skill => "Du kan fortsætte, hvor du slap, med " + use(skill) + " i denne samtale.",
  loading: "Åbner dit interview…", history: "Historik", decisions: "Dine svar",
  findAnswer: "Søg i historik", noMatches: "Ingen matchende svar", sendChange: "Send ændringsforslag",
  question: "Spørgsmål", ready: "klar", recommendation: "Anbefaling",
  current: "Aktuelt", ifYes: "Ved ja", preview: "Forhåndsvisning", returnToQuestion: "Tilbage til spørgsmålet",
  conditional: "Spørgsmålet forudsætter, at du følger de tidligere anbefalinger. Dine svar kan stadig ændre det.",
  discussion: "Samtale", you: "Dig", agent: name ?? "Agent",
  reply: "Svar…", discuss: "Fortsæt samtalen…", sendReply: "Send besked", replying: "Tænker…",
  choices: "Vælg en retning", selected: "Valgt", agreed: "Aftalt",
  yes: "Ja", enter: "Enter", other: "Andet…", otherLabel: "Giv et andet svar",
  submit: "Send svar", skip: "Spring over", skipped: "Sprunget over", previous: "Forrige", back: "Tilbage",
  edit: "Ret", editing: "Ret svar på spørgsmål", cancel: "Annuller",
  caution: "Hvis du ændrer dit svar, tjekker " + (name ?? "agenten") + ", hvilke senere beslutninger der stadig gælder.",
  resend: "Send dit svar igen uden ændringer for at drøfte det. " + (name ?? "Agenten") + " gennemgår de senere beslutninger igen.",
  accepted: "Accepteret", custom: "Dit svar", checking: "Tjekker, hvad der stadig gælder…",
  preparing: "Forbereder næste trin…",
  review: "Gennemgå dine beslutninger", confirm: "Bekræft beslutninger", changes: "Foreslå en ændring…",
  completed: "Beslutninger bekræftet", conflict: "Dette trin er ændret. Tjek det seneste svar, før du fortsætter.",
  failed: "Kunne ikke få forbindelse til BBQ. Prøv igen, eller genoptag interviewet i den oprindelige samtale.", retry: "Prøv igen",
  paused: skill => (name ?? "Agenten") + " har ikke været aktiv i et stykke tid. Brug " + use(skill) + " i den oprindelige samtale for at fortsætte.",
  empty: "Start med " + use("bbq") + " og en idé eller et valg, du står over for. Brug " + use("bbq-with-docs") + ", hvis du også vil dokumentere dine beslutninger.",
  update: "Opdater appen for at bruge BBQ-panelet.",
  release: version => "BBQ " + version + " er tilgængelig. Brug " + use("bbq update") + " for at installere den.",
})
export function localize(locale, host) {
  const danish = locale?.toLowerCase().startsWith("da")
  document.documentElement.lang = danish ? "da" : "en"
  const copy = danish ? da : en
  return copy({ name: host?.name, use: skill => command(skill, host) })
}
