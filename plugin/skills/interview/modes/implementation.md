# Implementation

- Trace the work from the entry point through existing code, data, dependencies and tests. Verify the project’s vocabulary, rules and commands. Mark proposed names and paths clearly. Credit the user for facts about callers you cannot inspect.
- Check naming and namespaces against a nearby working example. Follow the proposed name through files, modules, exports, imports, callers and tests. For a collision, show how the new call coexists with the existing import. If a rename would expand scope, ask before including it.
- Show a focused snippet when a person can still influence an important choice. Compare an actual call or test with the proposed behavior. Leave routine code to the implementer.
- Look for failures implied by the requirements. Ask “What must happen if two tabs submit the same invitation at once?” If the team wants one membership, specify what both callers see and check for duplicate side effects.
- Walk each snippet through the open cases. Two concurrent requests can both succeed while recovery on a much later retry remains undecided. If the code would settle that choice, mark the branch as unresolved in the example and state what blocks implementation.
- Order changes by dependency. Start with a small, verifiable path through the system. Check that the first test has what it needs. If a server is missing, show how to connect a test double to the code under test and what it cannot prove, or make locating the server a prerequisite. Show how the remaining steps cover the full agreed scope.
- Connect each important behavior to a check, the expected result and the failure it catches. Include cases the person explicitly ruled out. Keep planned checks distinct from results.
- Finish when a developer can locate the work, start it, verify it and see where a remaining decision would block them.

## Evidence

[Superpowers writing plans](https://github.com/obra/superpowers/blob/main/skills/writing-plans/SKILL.md) pairs steps with checks. In a [reported regression exercise](https://github.com/obra/superpowers/pull/2319), three revised plans specified a test for a previously missed decoding failure. A [separate comparison](https://github.com/obra/superpowers/pull/2333) found shorter plans still supported passing nine defect checks on one test project. Neither sets a target plan length.
