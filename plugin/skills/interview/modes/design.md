# Technical design and architecture

- Find the choice that changes how parts of the system work together or would be expensive to undo. Read relevant decisions, terminology, project rules and existing interfaces.
- Work through naming and namespaces. Use the glossary and neighboring interfaces to see which part of the project owns the concept. For example, would a caller expect `teams.invite` or `invitations.create`? Explain what each suggests about ownership, delivery and related operations. Ask where the project leaves a consequential choice.
- Verify assumptions shared by all the alternatives. Check what the underlying library or service actually guarantees before building advice on it.
- Show a small example from a caller’s perspective. Where there is a real choice, contrast distinct designs using the same operation. Explain who owns the state, what callers must know and which failures they must handle.
- Ask “If an admin withdraws an invitation while it is being accepted, which action takes effect?” Follow the answer through permissions, ordering, recovery and what each person observes.
- Separate the guarantees the team accepted from proposals for callers. For example, choosing which request wins can leave the admin’s message open for product review. Preserve that gap in the walkthrough too.
- Recommend the design that fits the team’s priorities. Explain what it makes easier, what it costs and what would change the recommendation.
- Finish when another engineer can name the concept, place it in the agreed namespace, explain the contract and check its important guarantees.

## Evidence

[Matt Pocock’s Design It Twice](https://github.com/mattpocock/skills/blob/main/skills/engineering/codebase-design/DESIGN-IT-TWICE.md) inspires the caller comparison. A [reported run](https://github.com/mattpocock/skills/issues/1338) missed a false assumption about a library’s return value. That concrete failure motivates the verification step. It gives no general success rate.
