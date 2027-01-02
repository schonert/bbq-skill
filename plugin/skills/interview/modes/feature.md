# Feature behavior and user experience

- Pick a believable task. Identify the person, the situation they start in and what they should be able to accomplish. Trace the existing experience before recommending a change. Name the evidence for current behavior. A change to a local object alone cannot establish what other users see.
- Walk through the user’s actions and what the product shows after each. Check the relevant waiting, empty, partial, successful and failed states. Include access needs and changes made by another person when they matter.
- Make the missing behavior visible. Ask “Sam opens an invitation just after an admin withdraws it. What should Sam be able to do next?” Follow the answer into recovery, permissions and what information stays private.
- Where the answer is already in a requirement, show its consequence. Where there is a gap, explain why the choice matters to the user. Get agreement before changing scope.
- Finish when a teammate can recognize success and judge important exceptions from concrete examples, without needing to choose the underlying technology.

## Evidence

[gstack’s design review](https://github.com/garrytan/gstack/blob/main/plan-design-review/sections/review-sections.md) examines what people see in different states. [BMAD’s UX cases](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/evals/method/bmad-agent-ux-designer/cases.json) include conflicting edits and read-only users. Its [reported baseline](https://github.com/bmad-code-org/BMAD-METHOD/pull/3296) met 34 of 42 expectations across 12 single-turn cases. Requirements still need checking against the project.
