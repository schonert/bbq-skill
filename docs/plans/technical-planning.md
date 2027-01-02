# Technical planning in BBQ

Someone asking for a technical plan should get to work through the engineering decisions while they can still influence them. Someone planning the same feature for a product conversation should be able to stay with the user experience.

A developer can currently reach review without seeing a single snippet or discussing how a change fits their project. Bring those examples into the interview where they can inform a decision. BBQ already helps teams carry principles, goals and terms into future chats. Extend that experience to the engineering conventions people agree on while planning.

This feature plan describes the experience and the judgment BBQ should exercise. Honor the confirmed choices and exclusions below. If a material decision is missing, open or conflicts with the project, pause the affected work, check the evidence and ask the person to resolve what remains. Continue independent work.

## Decisions

### Confirmed

- Match the depth of planning to its purpose, the technical detail the person expects and what the team needs to deliver.
- Use the conversation leading up to the plan, the request itself and relevant project evidence before asking for clarification.
- If the intended use is unclear, ask on a question card what someone should be able to do with the finished plan.
- If the expected depth is unclear, offer a concrete example on a card and invite a correction.
- Honor an explicit request for technical planning immediately, including when a team wants to ship soon. Give them the requested plan without requiring a separate feature plan first.
- Give the agent guidance and examples so it can choose the right questions for each plan.
- Work through consequential technical choices during the interview, including conventions, interfaces and code when appropriate.
- Suggest a project rule when a decision applies to future work. Ask about its scope if it could be a one-time exception.
- Discover relevant project rules and use them as context.
- Let the team choose which rule files BBQ may maintain during setup or review.
- Handle rules as guidance changes alongside principles, goals and glossary entries.
- Follow the project’s existing rule patterns across its coding tools. If several managed destinations plausibly apply, propose the rule in each.
- When a decision conflicts with a rule, ask whether it is a one-off exception, a narrower rule or a replacement before changing future guidance.
- Offer a first rule file through the usual setup choice and create it with the first approved rule.
- Let people finish their plan even if they decline rule management or leave every guidance change unchecked.
- Cover discovery and strategy, feature behavior and user experience, technical design and architecture, implementation, release and rollout, and non-software action plans.
- Give each planning mode a purpose, evidence to look for, example questions and a way to judge the result.
- Keep one internal BBQ Markdown file per mode, with short bullet points so each guide is easy to maintain.
- Let the main purpose guide the plan, draw on other modes where relevant and keep the result in one document.
- Judge completeness by whether the intended reader can take the next step. Ask about blockers and make deliberate gaps clear.
- Base planning guidance on current agent skills and workflows with evidence of use. Keep blogs and corporate advice out of the evidence base.
- Keep a short note with each guide linking the original workflow and its strongest available example or test, including what the evidence covers and its limits.
- Evaluate each guide with a realistic case and a correction, checking the first important question, how the agent adapts and whether a fresh reader can use the result.
- Cover naming and namespaces in both technical design and implementation planning.

### Ruled out

- Do not infer the urgency of delivery or the desired level of detail from how fast someone answers.
- Do not add, cut or defer work unless the person asks for a scope change. Ask when in doubt.
- Do not lower the quality of preparation, questioning or verification because a deadline is close.
- Do not impose the same sequence of technical questions or the same amount of code on every plan.
- Keep this feature plan focused on how people use BBQ. Leave BBQ’s internal design out of this plan.

### Open

- No product decisions remain open.

## How planning should feel

### 1. Understand what the plan will be used for

Before choosing a question, look at what the person has already said, how they asked for the plan, and what the team has settled in the project. Separate the purpose of the plan from its subject. “Plan a technical planning feature” can be a request to define an experience. “Give me a technical plan for invitations” calls for engineering decisions.

Where a gap matters, use an ordinary card. For an unclear purpose, ask “What should your team be able to do after reading this plan?” If only the depth is in doubt, try “I’d work through the names and interfaces so the two teams can agree on the handoff. Would seeing the code for the tricky parts help too?” Ask only what remains uncertain.

**Check.** Start with the same short request after two different conversations. A product lead preparing a feature review should get a question about behavior. An engineer preparing a release should get a question about building it. Neither should have to repeat what they said in chat.

### 2. Give the agent six short planning guides

The following bullets are starter text for six internal BBQ Markdown files. A maintainer can improve one guide without changing the others. Teams do not have to install or maintain them. Use the main purpose to choose a starting point and borrow relevant prompts from other guides. Avoid reciting the bullets as questions.

These notes refer to agent workflows and their available evidence, checked on 2 January 2027. The examples below adapt those practices to BBQ. Where a source reports a result, it applies to that exercise. Testing the effect on BBQ is part of step 7.

#### Discovery and strategy

- Identify the decision the reader needs to make. Read the previous conversation, project goals and evidence of how people currently solve the problem.
- Offer a short interpretation the person can correct. If the underlying need is missing, find it before committing to an approach. Skip questions whose answers are already evident.
- Distinguish what people have actually done from what the team expects them to do. Identify the assumption most likely to reverse the recommendation.
- Ask “If teams send more invitations but no more people join, would we consider that progress?” Use the answer to separate the desired outcome from a convenient activity count.
- Compare credible directions, including staying with the existing approach where relevant. Suggest the smallest check that could change the decision.
- Finish when the reader can choose a direction or identify exactly what evidence is missing and how it would affect the choice.

[Superpowers brainstorming](https://github.com/obra/superpowers/blob/main/skills/brainstorming/SKILL.md) informs the opening. Its [maintainer comparison](https://github.com/obra/superpowers/pull/2644) reports uncovering the underlying reason before choosing an approach in 33 of 33 simulated conversations, up from 28. [BMAD’s brief](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/skills/method/bmod-method/doc-templates/template-brief.md) models the decision and alternatives. The simulation measured intent discovery. Its effect on business outcomes is unknown.

#### Feature behavior and user experience

- Pick a believable task. Identify the person, the situation they start in and what they should be able to accomplish. Trace the existing experience before recommending a change.
- Walk through the user’s actions and what the product shows after each. Check the relevant waiting, empty, partial, successful and failed states. Include access needs and changes made by another person when they matter.
- Make the missing behavior visible. Ask “Sam opens an invitation just after an admin withdraws it. What should Sam be able to do next?” Follow the answer into recovery, permissions and what information stays private.
- Where the answer is already in a requirement, show its consequence. Where there is a gap, explain why the choice matters to the user. Get agreement before changing scope.
- Finish when a teammate can recognize success and judge important exceptions from concrete examples, without needing to choose the underlying technology.

[gstack’s design review](https://github.com/garrytan/gstack/blob/main/plan-design-review/sections/review-sections.md) examines what people see in different states. [BMAD’s UX cases](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/evals/method/bmad-agent-ux-designer/cases.json) include conflicting edits and read-only users. Its [reported baseline](https://github.com/bmad-code-org/BMAD-METHOD/pull/3296) met 34 of 42 expectations across 12 single-turn cases. Requirements still need checking against the project.

#### Technical design and architecture

- Find the choice that changes how parts of the system work together or would be expensive to undo. Read relevant decisions, terminology, project rules and existing interfaces.
- Work through naming and namespaces. Use the glossary and neighboring interfaces to see which part of the project owns the concept. For example, would a caller expect `teams.invite` or `invitations.create`? Explain what each suggests about ownership, delivery and related operations. Ask where the project leaves a consequential choice.
- Verify assumptions shared by all the alternatives. Check what the underlying library or service actually guarantees before building advice on it.
- Show a small example from a caller’s perspective. Where there is a real choice, contrast distinct designs using the same operation. Explain who owns the state, what callers must know and which failures they must handle.
- Ask “If an admin withdraws an invitation while it is being accepted, which action takes effect?” Follow the answer through permissions, ordering, recovery and what each person observes.
- Recommend the design that fits the team’s priorities. Explain what it makes easier, what it costs and what would change the recommendation.
- Finish when another engineer can name the concept, place it in the agreed namespace, explain the contract and check its important guarantees.

[Matt Pocock’s Design It Twice](https://github.com/mattpocock/skills/blob/main/skills/engineering/codebase-design/DESIGN-IT-TWICE.md) inspires the caller comparison. A [reported run](https://github.com/mattpocock/skills/issues/1338) missed a false assumption about a library’s return value. That concrete failure motivates the verification step. It gives no general success rate.

#### Implementation

- Trace the work from the entry point through existing code, data, dependencies and tests. Verify the project’s vocabulary, rules and commands. Mark proposed names and paths clearly.
- Check naming and namespaces against a nearby working example. Follow the proposed name through files, modules, exports, imports, callers and tests. Look for collisions and existing users of an older name. If a rename would expand scope, ask before including it.
- Show a focused snippet when a person can still influence an important choice. Compare an actual call or test with the proposed behavior. Leave routine code to the implementer.
- Look for failures implied by the requirements. Ask “What must happen if two tabs submit the same invitation at once?” If the team wants one membership, specify what both callers see and check for duplicate side effects.
- Order changes by dependency. Start with a small, verifiable path through the system. Show how the remaining steps cover the full agreed scope.
- Connect each important behavior to a check, the expected result and the failure it catches. Include cases the person explicitly ruled out. Keep planned checks distinct from results.
- Finish when a developer can locate the work, start it, verify it and see where a remaining decision would block them.

[Superpowers writing plans](https://github.com/obra/superpowers/blob/main/skills/writing-plans/SKILL.md) pairs steps with checks. In a [reported regression exercise](https://github.com/obra/superpowers/pull/2319), three revised plans specified a test for a previously missed decoding failure. A [separate comparison](https://github.com/obra/superpowers/pull/2333) found shorter plans still supported passing nine defect checks on one test project. Neither sets a target plan length.

#### Release and rollout

- Trace how the project actually reaches its users. Distinguish a merged change, a deployed change and a change somebody can use successfully.
- Identify who or what else relies on the changed behavior. Plan a check of the actual user journey, including any older data or links that must keep working.
- Compare the result with what was happening before release. If observation started afterward, say what remains unknown. Check again after meaningful use.
- Ask “New invitations work, but older ones have stopped working. What should make us pause?” Identify who can act and what evidence would justify continuing.
- Walk through the proposed recovery. Explain how to protect new work and what cannot be undone, such as messages already sent.
- Finish when the person running the release can decide whether to proceed, pause or recover and can verify the result.

[gstack’s deployment](https://github.com/garrytan/gstack/blob/main/land-and-deploy/SKILL.md) and [canary](https://github.com/garrytan/gstack/blob/main/canary/SKILL.md) workflows distinguish release from observation. [Two deployment cases](https://github.com/garrytan/gstack/pull/5918) reportedly passed once each. The [offline canary test](https://github.com/garrytan/gstack/blob/main/test/skill-e2e-deploy.test.ts) checks simulated output. It cannot establish live recovery.

#### Non-software action plans

- Work from the intended outcome and real commitments. Check calendars, resources, permissions, deadlines and earlier promises where available.
- Identify a concrete next action for each active commitment. Distinguish work someone can start from work waiting on another person. Mark unconfirmed owners or dates as proposals.
- Walk through the handoff. Who provides what, who needs it, and how will they know it is ready? Ask about the choice that could leave someone stuck.
- For a likely obstacle, agree on an observable trigger and a fallback. Ask “If the venue hasn’t confirmed by Thursday, who decides whether to move the workshop?”
- Distinguish doing the activity from achieving its purpose. Sending volunteer invitations and having every shift covered are different outcomes.
- Finish when someone with only the plan knows what to do next, what they are waiting for and how to tell whether it helped.

[Weekly Review](https://github.com/alirezarezvani/claude-skills/blob/main/productivity/weekly-review/skills/weekly-review/SKILL.md) and its [worked example](https://github.com/alirezarezvani/claude-skills/blob/main/productivity/weekly-review/skills/weekly-review/assets/example_weekly_review.md) expose commitments without a next action. [Co-marketing scenarios](https://github.com/coreyhaines31/marketingskills/blob/main/skills/co-marketing/evals/evals.json) exercise shared responsibilities. The example illustrates the process. The scenarios define expected answers. Real-world follow-through remains unmeasured here.

#### Combining guides

**Check.** Ask for a feature plan that also needs agreement on a public interface. The agent should draw on the feature and technical design guides, settle that interface and keep the rest of the implementation open. Ask for the same feature with a design already agreed and a request for an implementation plan. The agent should use the existing decisions and move to implementation questions. Both requests should produce a single plan at the requested depth.

### 3. Bring the project into the conversation

Use the agreed purpose to decide what to inspect. Follow a relevant example through the project’s rules, existing work and tests. Identify what the project settles, where practices conflict and what the team still needs to choose. If evidence is unavailable, say what is assumed. Label illustrative examples clearly.

For example, consider a team adding invitations. Choose the example that helps this person make a decision.

| What the person needs | What BBQ could bring to the interview |
| --- | --- |
| Agree on the feature | Walk through what a recipient sees if an invitation has been withdrawn. |
| Agree on names and interfaces | Compare `createInvitation` and `sendInvitation`. If creation can succeed before an email goes out, explain what each name promises and ask which behavior the caller can rely on. |
| Prepare to build | Show a short excerpt from the project beside a proposed change. Point out where a withdrawn invitation could still grant access and ask how the team wants to handle that case. |

When code helps someone decide, show it while asking. Name the file, make clear what exists and what is proposed, recommend a direction and explain the consequence in plain language. Use the team’s established names. Where a new convention matters, show the candidate names in use and ask about the choice. If the team settles on `invitations.create`, follow that spelling and namespace into the proposed calls and tests.

**Check.** Give BBQ a project with an established naming convention and an unsettled access decision. It should use the convention unprompted and surface the access decision. Change the example so two namespaces seem plausible. The person should see the competing examples and be able to settle ownership before review. Verify that the implementation plan uses the chosen name and namespace consistently, with no silent rename of existing callers.

### 4. Follow the answer far enough to make the plan useful

Look beyond the first example the person gives. A decision about withdrawing invitations might affect outstanding links, permission checks, what happens when two actions coincide, the test that proves the decision holds and how existing invitations survive a release. Pick the consequences that matter in this project. Let someone explore one detail and then return to the purpose they set.

Delivery pressure changes what deserves attention. A team shipping tomorrow may especially need to see a small compatibility issue that could block release. A team laying a foundation may need to understand which future choices a shared convention would constrain. If a concern would change scope, explain it and ask before proceeding. Either team can ask for detailed code. Reflect the agreed depth, decisions, exclusions and remaining questions in the plan they requested.

**Check.** Repeat the same technical request with a near deadline and with no deadline. Keep the requested work and quality checks intact in both. Accept several recommendations quickly. BBQ should continue at the agreed depth. Correct an earlier choice and verify that the examples, later questions and final plan follow the correction.

### 5. Turn lasting decisions into reviewable project rules

Use the same pattern as principles, goals and glossary entries. During setup or review, show the team the existing rule files, what they cover and which ones BBQ can maintain. Relevant rules can inform the interview even when the team retains control of their wording. If the team has no rule file yet, offer a suitable destination for its coding tool. Show where the rule will apply and wait for the first approved entry before creating the file.

Look for lasting conventions as answers settle. “Use a manual review for this pilot” belongs in the plan. “Every permission change needs a test for denied access” can help another engineer in a fresh chat. If the two collide, show the existing rule and ask what the team intends to change. Preserve a temporary exception in the plan with its limits. For a permanent correction, revise the existing wording or remove the passage the team retired.

Follow the team’s own conventions for storing rules. A project might use `.cursor/rules`, `AGENTS.md` and `.claude/rules` for different people. When several locations plausibly apply, propose the rule in each relevant file BBQ may maintain. Preserve each file’s scope and local wording. Keep unrelated instructions intact.

**Check.** Try a project with two applicable rule files and a third marked read only. The same shared convention should reach both managed files when selected. The third should remain untouched. Repeating the decision should produce no duplicate rule. In a new project, decline the proposed file and check that planning continues without creating it.

### 6. Let the team decide what carries forward

In **Show guidance changes**, put each proposed addition, revision or removal under the decision that explains it. Identify its destination and show the wording people are choosing. A person can approve the plan while leaving out any guidance change. Keep those choices through corrections, rewording and resume. If a file changed elsewhere, protect the newer text and explain what remains unsaved.

**Check.** Confirm a plan with one rule change unchecked. The plan should still reflect the decision. In a fresh chat, ask for a related change without mentioning the earlier interview. The agent should apply the saved rule where it belongs, explain its relevance and leave the pilot exception behind. Repeat with all changes unchecked and verify that the plan alone is saved.

### 7. Check the result against the purpose

Before review, read the plan from the intended reader’s point of view. If a missing decision prevents the next step, check the project evidence and raise the unresolved choice. Respect a deliberate skip. State what remains open, what it affects and how to resolve it. A feature plan can be complete while engineering decisions remain open.

**Check.** Hand the plan to a teammate who missed the interview. Have them describe the next step, what the team agreed and what still needs a decision. A gap matters if it makes them guess about something essential to the intended use.

### 8. Compare actual interviews before adopting the guides

Run each case with and without the relevant guide, keeping the project, request, model and replies the same. Include a version where the project already settles the question. A [gstack comparison](https://github.com/garrytan/gstack-evals/blob/c9b4daa77a912339cd51e40908a68b131a42bb62/wiki/board/2026-12-30-geva-1035-plan-ceo-review-second-proof-result.md) caught more problems in changes later reverted, but also held up more sound plans in a small comparison group. Check both kinds of mistake.

| Mode and starting request | Correction during the interview | What a fresh reader should find |
| --- | --- | --- |
| Discovery. Help teams get started. | Sending invitations is easy. Joining is where people leave. | An outcome about joining and a check that could disprove the proposed cause. |
| Feature. Let admins withdraw invitations. | The recipient may already have the page open. | What the recipient can see and do after withdrawal, including recovery. |
| Design. Agree on invitation acceptance. | The invitations namespace owns creation, and the library cannot guarantee the proposed ordering. | A correctly named operation in the agreed namespace and a corrected contract without the unsupported assumption. |
| Implementation. Build invitation acceptance. | An existing import uses the proposed name, and two tabs can submit at once. | A consistent namespace without a name collision and a check for duplicate effects. |
| Release. Roll out new links. | Old links have already been emailed. | An explicit check of both kinds of link and a recovery plan that accounts for sent messages. |
| Action plan. Staff a workshop. | The person assigned to open the venue is unavailable. | A viable handoff or a clearly unresolved commitment, with no invented volunteer. |

Compare the first consequential question, the recommendation after the correction and the resulting plan. Give the plan alone to a reader unfamiliar with the interview, borrowing the [fresh-reader exercise from Doc Co-Authoring](https://github.com/anthropics/skills/blob/main/skills/doc-coauthoring/SKILL.md). Can they take the intended next step, explain what changed and identify what is still undecided?

Keep examples that improve those outcomes without adding filler questions, reducing quality or changing scope. Rework a guide if it prompts questions the project already answers. Record which cases were tried and what failed. These are proposed checks for BBQ. The source results above describe other agents.
