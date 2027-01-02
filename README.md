<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/cover-night.jpg">
  <img src="docs/cover.jpg" width="100%" alt="The BBQ interview recommends keeping only the newest invitation active so an old link can’t give a viewer editing rights.">
</picture>

# Teach your agents how you make decisions.

Your team values completed purchases more than new accounts. When you ask an agent to simplify checkout next week, you want it to keep guest checkout visible and explain why.

BBQ turns decisions like that into product guidance in your project. After [installing BBQ](#install), choose `$bbq-setup` in Codex or `/bbq-setup` in Claude Code. Your agent reads the project, asks about trade-offs that matter and shows a short summary for confirmation.

- **Principles** say what wins when priorities compete, why and where exceptions apply.
- **Goals** describe an outcome, how to check it and what to protect. More signups could still mean fewer purchases.
- **The glossary** defines your team’s terms. For example, a guest can be someone who checks out without signing in, even if they have an account.
- **Project rules** tell agents how to work in your project. For example, every permission change needs a test for denied access. You can have BBQ maintain that rule in several files, including `AGENTS.md`, `.cursor/rules` and `.claude/rules`.
- **Evidence** stays beside the principle or goal it informs. If the team is relying on an assumption, BBQ can suggest the smallest check that would change the advice.

Choose which files BBQ may maintain. Setup creates `GLOSSARY.md` alongside `BBQ.md` and can point other agents to both files. Every interview checks for changes to principles, goals, terms and project rules after each round. You choose which changes to save in the final review. Use `$bbq-review` or `/bbq-review` anytime to revisit the guidance. [See how product setup works](docs/setup.md#product-setup-in-chat).

[Try a scripted interview in your browser](https://schonert.github.io/bbq-skill/#demos) without installing BBQ.

## Talk through any idea

BBQ gives [Matt Pocock’s `grilling` skill][grilling] an interactive panel. Your agent asks one question at a time, recommends an answer and explains why.

**One sentence is enough to start.** You don’t need a project, a repository or a written plan.

> Use `bbq` to help me start a neighborhood supper club without leaving all the work to the host.

Your agent might ask **“Should the first dinner be a potluck?”** and recommend it to spread the cost and effort. Your answer changes what comes next.

- If everyone brings a dish, how do you avoid ending up with six desserts?
- If one person cooks, how will the others share the cost and cleanup?

## What can I use it for?

| Topic | Try asking |
| --- | --- |
| Personal decision | I’m thinking of moving closer to family. What trade-offs am I overlooking? |
| Writing | I want to write an essay about why we stopped commuting. Help me find the argument. |
| Business | A shop wants to stock my pottery. Should I sell wholesale or keep selling directly? |
| Product strategy | Should we focus on newcomers or the people who use our product every day? |
| Software | Should a new team invitation cancel the previous link? |

If you have relevant notes, drafts, data or code, point your agent to them. You can push back on a recommendation, change direction or leave a question open when you need more evidence.

## Install

Choose one installer. With Node.js 24+, npm, Git and tar, run from any directory.

```sh
npx github:schonert/bbq-skill setup
```

For a standalone installation, use curl on macOS or Linux with glibc 2.35+ (x64 or arm64).

```sh
curl -fsSL https://schonert.github.io/bbq-skill/install.sh | bash
```

Both installers use the latest stable [GitHub release](https://github.com/schonert/bbq-skill/releases). The curl command needs a release with standalone executables and `SHA256SUMS`. On supported platforms, a fresh npx install selects the standalone executable when available. Elsewhere it uses the Node package.

For one offline download that works on both Apple Silicon and Intel Macs running macOS 12 or later, use the [universal Mac ZIP](docs/setup.md#offline-or-pinned-versions). Setup installs only the matching executable. The regular installers and updates download just the build for your machine.

Setup links `bbq`, `bbq-setup`, `bbq-review`, `bbq-a-plan-document` and `bbq-with-docs` into `~/.agents/skills` and prints the local MCP configuration. Each release includes Matt’s original [`grilling`][grilling] and [`domain-modeling`][domain-modeling] instructions privately inside BBQ. Your other skills stay untouched. A downloaded release archive works offline.

Use `--skills-dir PATH` for another skill directory or `--no-links` to get the file paths without creating links.

See the [setup guide](docs/setup.md) for [any harness](docs/setup.md#manual-setup), including the optional [Claude Code](docs/setup.md#claude-code) and [Codex](docs/setup.md#codex) installers.

If your agent supports MCP Apps, the panel opens in your conversation. Otherwise, your agent can give you a private link to open in a browser on the machine running BBQ.

## Start an interview

Choose a skill using your agent’s usual syntax and tell it what you’re thinking about. Before the first question, your agent reads the project glossary and checks relevant documentation, past decisions, code and tests. It uses your team’s terms and asks about choices that are still open. It refreshes that research when you resume.

This works without setup. In a project without `BBQ.md`, the plan and docs skills offer setup before the interview. You can skip it or dismiss the offer for this repository. Ordinary `bbq` skips the offer.

While you wait for a reply, your agent can replace **Thinking** with a short update such as **Checking refund rules**. The update disappears when the reply arrives and stays out of your answer history.

| Skill | What you get |
| --- | --- |
| [`bbq`](skills/bbq/SKILL.md) | Talk through an idea and get a summary of decisions and trade-offs. In a configured project, your agent can also update the guidance you chose. |
| [`bbq-setup`](skills/bbq-setup/SKILL.md) | Set up product guidance and choose which files BBQ may maintain. The original `bbq setup` chat command still works. |
| [`bbq-review`](skills/bbq-review/SKILL.md) | See current principles, goals, definitions, project rules and file choices. Request changes and review them before saving. |
| [`bbq-a-plan-document`](skills/bbq-a-plan-document/SKILL.md) | Create a Markdown plan or review changes to an existing one. |
| [`bbq-with-docs`](skills/bbq-with-docs/SKILL.md) | Get the same interview and summary. Your agent also updates a glossary and asks before writing each decision record. |

> Use `bbq-with-docs` to decide how our cooperative admits new members. Record the rules we agree on in our handbook.

With `bbq-with-docs`, Matt’s [`domain-modeling` skill][domain-modeling] helps your agent clarify terminology, update your glossary and identify decisions worth recording. The agent follows your documentation conventions, including architecture decision records (ADRs) where applicable.

### Turn an interview into a plan

BBQ uses your conversation and project to understand what you want to do next. It can help you choose a direction, review a feature, agree on a technical design, prepare an implementation, roll out a change or coordinate work outside software. One plan can cover more than one of those needs. If the intended use or depth is unclear, the agent asks on a card.

Try `$bbq-a-plan-document Give me a technical plan for team invitations. Show the code for the tricky parts.` The agent checks existing conventions and works through open questions with you. If sending happens later, should the caller use `invitations.create` or `invitations.send`? Ask for a feature plan instead and the interview can focus on what a recipient sees when an admin withdraws an invitation.

Start in your project and use your agent’s skill syntax. In Codex, try this.

```text
$bbq-a-plan-document We need to add a new payment gateway.
```

Your agent reads the checkout code and tests, then asks about decisions that change the implementation. For example, should the old gateway handle a retry if the new one times out? If you rule out automatic fallback to prevent double charging, the plan carries that rule into the retry logic and the tests.

Every plan includes a **Decisions** section before the steps. Each choice gets its own single-line bullet so you can review changes in Git. The interview tracks what you explicitly rule out, including exceptions and temporary limits. Skipping a question or leaving an option unchecked keeps it undecided. A plan might include these bullets.

- **Confirmed.** Keep the payment pending until the gateway confirms its status.
- **Ruled out.** Do not switch providers after a timeout. The first charge may have succeeded.
- **Open.** Ask when to alert support before setting the escalation timer.

If a decision is missing or conflicts with the project, the plan tells the implementing agent to check the facts and ask you before proceeding with that part.

**Wrap up** opens the full Markdown preview and proposed filename. Check the sequence, affected files, code examples, test commands, rollout and open questions. Use **Request a change** to revise it. **Confirm plan** tells your agent to save the file, then any checked guidance changes. The agent leaves implementation and decision records alone.

Give a destination or let the agent follow your project’s plan convention. The default is `docs/plans/<topic>.md` in a project. Outside a project, try `$bbq-a-plan-document Help us organize a neighborhood tool library` for a plan with responsibilities, milestones and checks in `<topic>-plan.md`. The agent chooses an unused name to preserve existing files.

### Revise an existing plan

```text
$bbq-a-plan-document docs/plans/payment-gateway.md
$bbq-a-plan-document docs/plans/payment-gateway.md Add mobile checkout to the staff pilot.
```

Give just the path and the first question asks what should change. Include the change and your agent goes straight to its consequences. It checks which decisions, exclusions, steps and tests are affected. Unchanged bullets retain their exact wording, spacing and order.

Use **Wrap up** to see how many lines the update adds and removes. Expand **Changes** to compare the lines. Highlights call out changed words and values. The full updated plan appears below. **Confirm update** lets your agent update that same file. If someone edited the file during the interview, BBQ leaves their changes intact and the agent needs to review the latest version with you.

### Guide recommendations with `BBQ.md`

Product setup adds a [Markdown table](docs/setup.md#product-setup-in-chat) to the nearest local `BBQ.md`, creating the file at the project root if needed. The table links to each source and shows who uses it and whether BBQ can edit it. By default BBQ proposes `PRINCIPLES.md`, `GOALS.md` and `GLOSSARY.md` for the whole team. You can leave a file under the team’s control, choose a shared copy under `docs/`, keep a separate file for BBQ interviews under `.bbq/docs/`, or leave it out. Run setup again to revisit these choices.

You can edit all three files as ordinary Markdown. BBQ follows the wording and layout of your files and checks that each passage it revises has a single match.

You can also write free-form instructions in `BBQ.md`. Here’s one for the supper club.

```md
- Ask about the host’s workload before planning the menu.
- Prefer a one-time experiment over a recurring commitment.
- Explain what would change your recommendation.
```

Your agent might recommend trying one dinner and waiting until a second host volunteers before setting a monthly schedule.

Every skill looks in two places when you start or resume an interview.

- Use `~/.config/bbq/BBQ.md` for personal defaults across interviews.
- For local preferences, put `BBQ.md` in your project root or a subfolder. The agent uses the nearest one on the path from your working directory to the project root. Outside a project, it checks just the working directory.

Local preferences override personal defaults. Your instructions and answers take priority over both. The agent skips files it can’t read. Neither file counts as approval to write a decision record.

### Panel language

Your agent can match the panel controls to your conversation in English (`en`) or [Danish (`da`)](docs/danish.png). You can also ask for a specific panel language when you start or resume. BBQ saves that choice with the interview. Changing the controls leaves your questions and answers as written.

If your language is unavailable, the agent can still interview you in it. Without a saved choice, the panel uses the host or browser language and falls back to English.

## How BBQ uses Matt’s skills

All BBQ interviews use the same [`grilling` instructions][grilling] that [`grill-me`][grill-me-source] calls. [`grill-with-docs`][with-docs] and `bbq-with-docs` also use [`domain-modeling`][domain-modeling]. GitHub Actions checks those files daily and publishes a new BBQ patch release after changes pass both browser suites. Each release includes the [tested skill files](docs/setup.md#private-skill-dependencies).

BBQ presents each round one card at a time and adds **prepared follow-ups, editable answers and saved sessions**. While you read, your agent can prepare up to five questions.

The button next to **Other** says **Yes** or **No** when the recommendation starts with that word. For **Depends** and other openings, it says **Accept**. Choosing it saves the full recommendation as your answer and shows the next prepared question immediately. If you skip, disagree or revise an answer, your agent checks which questions still apply.

For a simple permission like “May BBQ maintain PRINCIPLES.md?”, you may see both **No** and **Yes** beside **Other**. **No** declines permission. **Yes** accepts the recommendation. **Skip** leaves the question open.

Follow Sam’s invitation through the [interview](docs/interview.png) and the discussion on [desktop](docs/discussion.png) or [mobile](docs/discussion-mobile.png). Then see [what happens when Sam opens the old link](docs/mobile.png) and [when an admin needs to help](docs/conditional.png).

## Talk through a decision

Use **Other** to give your own answer or ask a question. For the supper club, you might like the idea of a potluck but worry about excluding neighbors who can’t cook.

<img src="docs/supper-club.png" width="560" alt="The agent suggests letting guests bring a dish or help with setup and cleanup. You can let guests choose a role or make contributions optional.">

On a checklist, select any combination and add details before sending. When your agent allows more options, use the button below the list, such as **Add a task**. Type directly in the new checked row. Press **Enter** to add another row or use the **X** on the right to delete one you added. Only checked items with text and your details go into the answer.

Questions, discussions, answers and reviews can include Markdown lists, comparison tables, inline code and fenced code blocks. Type or paste code directly into the reply field. Keep secrets out of examples. The panel displays HTML, images and links as text.

Add a language such as `ts`, `python`, `sql` or `diff` after the opening backticks for offline syntax highlighting that follows the panel’s theme. The language tag stays hidden. Unknown or unlabeled languages stay plain. Your agent can put a real or illustrative filename in a comment at the top of a snippet, such as `// example-checkout.ts`.

Pick an option or type your decision to continue. A clear written decision appears with a check mark. If you’re unsure, ask another question in **Keep discussing** or choose **Skip** to leave the decision open.

<details>
<summary>Keyboard shortcuts and navigation</summary>

| Key | Action |
| --- | --- |
| **Enter** | Accept the recommendation when no control has focus. In a text field, send your reply. Inside a code block, start a new line. Use the send button or **Ctrl/⌘ + Enter** to send from inside a block. |
| **Backspace** | Choose **No** when a recommendation offers both **No** and **Yes** and no control has focus. |
| **↑** | Focus **Other**, the discussion reply field, or **Request a change** on the review page. Use **Shift + Enter** for a new line. |
| **←** / **→** | On the current question, go to **Previous** or **Skip**. While browsing, move between cards without submitting anything. |
| **1**, **2**, **3** | Choose a numbered option in a discussion when the text field is unfocused. |
| **Escape** | Return from a preview, cancel an edit or go back to the closing card from the topic suggestions. |

On desktop, select the title above the question to revisit an answer or the title below to preview a possible follow-up. Phones show only the current card. Use **Previous** or **History** to revisit answers.

Browsing preserves your draft. The arrow keys move the cursor when you’re editing text.

</details>

## Wrap up or keep going

After the last decision, BBQ asks **Ready to wrap up?** on a separate card. If you’re using BBQ with Docs, a question about writing a decision record only asks for permission to write that record.

- **Wrap up** opens your review. You can still change your answers.
- **Keep going** opens a discussion with three ways to explore the current topic further. Pick one or type your own to get more questions in the same interview. **Back** returns to the closing card.

## Review or resume

Open **History** and select the pencil beside an answer to change it. To discuss an earlier written answer, send it again unchanged. **Cancel** leaves the saved answer intact.

The final review lists open questions and summarizes what you decided. Here’s how the supper club review might read.

> The first supper will be a potluck. Each household can bring a dish or help with setup or cleanup. We still need to choose a date.

Turn on **Show guidance changes** to see proposed edits under each decision or finding. The compass marks a principle, the target a goal and the book a glossary entry. Each [project rule](docs/setup.md#project-rules) shows its destination so you can select the files independently. Hover over a change or focus it with Tab to reveal its checkbox. On a touchscreen, use the checkbox beside the wording.

Each new change starts checked. Uncheck any change to leave it out, even if several affect the same file. A revision includes both the old and new wording. Hiding the cards keeps your choices and the selected count visible. You can confirm with none checked. Your decisions, plan and setup permissions stay intact.

Use **Request a change** to correct the summary or **Confirm decisions** to finish. Use **Confirm plan** for a new plan and **Confirm update** for an existing file. You can still read your answers in **History** after confirming.

**Stop** shows how many answers and guidance edits BBQ has autosaved.

- **Wrap up** opens an early review after your first answer. **Back to interview** returns to the question you left.
- **Continue later** keeps your place without approving the review. Choose **Resume interview** in the open panel, or copy the resume command and paste it into chat to bring your agent back.
- **Stop and discard** asks before deleting the saved interview and pending changes. You can’t resume it. Files already written stay in place.

To save the checked entries and leave your plan or decision records unapproved, open **Show guidance changes** and choose **Save guidance and stop**. This requires at least one checked, unsaved change. On resume, written entries are marked **Saved** and locked. You can still select any remaining entries.

Copy the resume command from chat or the panel. In a new chat, your agent needs access to the same [session data](#session-data).

To enter the command yourself, use your agent’s skill syntax and replace `SESSION_ID` with the saved ID. Setup, guidance reviews and ordinary interviews use `bbq`. Plans and docs use their original skill.

```text
bbq resume SESSION_ID
```

```text
bbq-a-plan-document resume SESSION_ID
```

```text
bbq-with-docs resume SESSION_ID
```

## Session data

If your browser allows tab storage, unsent drafts survive a reload in the same tab. **Continue later** keeps those drafts in that tab. Discarding the interview or confirming your decisions clears them.

BBQ saves questions, answers, discussion transcripts and reviews in `~/.local/state/bbq/sessions.sqlite` by default. When you revise a plan, the session also stores the original Markdown and proposed edits. Product setup and managed interviews can store project paths, a pending request, file versions, proposed file contents and saved lessons locally. Setup dismissals are local to the same user data directory. Set `BBQ_DATA` to choose another directory. Your agent’s filesystem permissions stay unchanged.

If you already have `~/.local/state/grill/sessions.sqlite` and no database in the new location, BBQ keeps using the existing file so you can resume interviews. If you set `GRILL_DATA` previously, you can rename it to `BBQ_DATA` and keep the same path. `BBQ_DATA` takes precedence.

BBQ’s local server passes your answers to your agent. You don’t need a separate model key. Keep any temporary browser link private because it grants access to the interview.

## Update or remove

Ask your agent to run `bbq update`. In a terminal, run `bbq update` for the standalone package or `npx github:schonert/bbq-skill update` for either installation. One update covers all BBQ skills, the server and panel for your linked clients. Restart the server and start a fresh conversation. Your [saved interviews](#session-data) stay on disk.

Standalone installs default to a brief update notice. Use `bbq updates manual` to skip checks, `bbq updates automatic` to opt in to installation before new interviews, or `bbq updates notify` to restore the default. Run `bbq doctor` to check your install and `bbq rollback` to return to the last standalone release.

See the [setup guide](docs/setup.md#update-or-remove) for migration, offline updates, disabling checks and removal.

## Development

```sh
npm ci
npx playwright install chromium
npm test
```

The tests rebuild the plugin and exercise the session store, MCP tools, panel, browser fallback and setup using temporary data. Use `npm run bundle` to rebuild without installing. For panel changes, refresh the browser tab after rebuilding. For server changes, restart `serve` and open the new link.

Run `npm run test:e2e` for the scripted Playwright UI tests. To evaluate how agents handle interviews and use saved guidance across sessions, use the [A2A skill](.agents/skills/a2a/SKILL.md) in this checkout. The A2A runner talks to the local build over MCP without launching a browser. `$a2a list` shows the scenarios and `$a2a setup` runs the setup scenario.

After building the bundle, run `node --test test/benchmark-panels.mjs` to compare Chromium and MCP on the same six cards. It times opening the panel, accepting five recommendations and stopping. Project creation and agent reasoning are excluded.

Use `npm run pack:standalone` on a supported platform, then `npm run test:standalone`. The build verifies the pinned [Thinpack](https://github.com/thinpack-js/thinpack.js) compiler and packs the local MCP server, panel, installer and skill files into `release/bbq`. Set `THINPACK_ARCHIVE` to the matching compiler archive to reuse a local copy. The standalone tests use a temporary home and simulated GitHub downloads.

On Ubuntu x64 with Go 1.26, `llvm-lipo`, `zip` and `unzip` on PATH, run `npm run pack:standalone -- --with-macos` to also build both Mac executables and the universal ZIP. The build verifies the Mac link kits against the pinned checksums. Thinpack reads its own file at startup, so each half of the universal launcher carries an intact native executable. Run `npm run test:macos` to check the contents of both halves and exercise the launcher with the Linux executable.

Run `npm run site` to build the GitHub Pages site with the current panel. The [site guide](site/README.md) explains how to add a persona, preview the site and test the demos.

To add a panel language, copy [`en.json`](src/locales/en.json) or [`da.yml`](src/locales/da.yml) into [`src/locales`](src/locales) under a new language code, such as `fr.yml`. Use one `.json`, `.yml` or `.yaml` file per language. Translate the values, keep all keys and placeholders, then run `npm run bundle`. The build validates the translations and supplies the available `language` choices for `start_interview` and `resume_interview`. To list them over MCP or the CLI, call `list_languages` with `{}`.

Run `npm run pack:release` to build the release archive. You can [try it locally](docs/setup.md#install-the-package) before publishing.

[`package.json`](package.json) lists both external skills as `latest` under `bbq.externalSkills`. They follow the `main` branch of [mattpocock/skills](https://github.com/mattpocock/skills). `npm ci` uses the exact Git commit in `package-lock.json`. The build bundles the four unmodified Markdown files, the MIT notice and a manifest with the commit and file checksums.

Run `npm run skills:check` to compare the locked files against the latest upstream revision. The [Update external skills workflow](.github/workflows/skills.yml) runs daily at noon Copenhagen time. You can also run it manually. Changes elsewhere in Matt’s repository have no effect. If a dependency changes, the workflow updates the lockfile, bumps the patch version and runs both browser suites before publishing. It starts from the latest BBQ release. When `main` still points to that release, it also advances `main`. Otherwise the patch ships on its own tag so unreleased work stays on `main`.

The Git launcher needs no build or runtime dependencies. Keep the bundle step explicit. npm treats scripts named `build`, `prepare` or `prepack` as a reason to install development dependencies when fetching a Git package.

The default browser is Chromium. CI also runs the suite in WebKit. To run that check locally, use the following commands.

```sh
npx playwright install webkit
BBQ_BROWSER=webkit npm test
```

If Playwright reports missing system libraries on Linux, `npx playwright install --with-deps webkit` installs WebKit and its dependencies as in CI.

### Publish a release

Keep the versions in `package.json`, `package-lock.json` and `plugin/plugin.json` in sync. Choose a version newer than the latest published release, including automatic patches. On the tested commit on `main`, create and push a stable version tag such as `v0.24.0`.

```sh
tag="v$(node -p "require('./package.json').version")"
git tag "$tag"
git push origin "$tag"
```

The [test workflow](.github/workflows/test.yml) and [skill update workflow](.github/workflows/skills.yml) both call the [release workflow](.github/workflows/release.yml). Two Ubuntu runners test the Linux executables. The x64 runner also builds and checks the Mac packages. The release starts as a draft and publishes the four compressed executables, universal Mac ZIP, `install.sh`, `SHA256SUMS` and `bbq-skill-VERSION.tgz` together. The workflow adds the matching changelog section to GitHub’s generated notes. Verify the published notes against the changelog.

To test a published tag on Apple Silicon and Intel Macs, run `gh workflow run macos.yml -f tag="$tag"`. This [manual workflow](.github/workflows/macos.yml) verifies the checksums and runs the standalone and universal launcher tests on the downloaded release. Publishing never waits for a Mac runner.

## Credits and licenses

**[Matt Pocock](https://github.com/mattpocock/skills)** created [`grill-me`][grill-me-source] and [`grill-with-docs`][with-docs]. They shaped how BBQ asks one question at a time, builds a glossary and records decisions. BBQ bundles his [`grilling`][grilling] and [`domain-modeling`][domain-modeling] skills unchanged with the [original MIT notice](plugin/assets/Matt-Pocock-skills-LICENSE.txt).

**[Lauren Tan (@poteto)][lauren-skills]** shared three skills that inspired the questions behind BBQ Setup and BBQ Review.

- `/design-principles` asks which priority wins when two goals conflict and when to make an exception.
- `/project-goals` asks how the team measures success for the product as a whole and for each of its parts.
- `/empirical-research` asks what evidence supports a recommendation and what would change it.

The panel uses [Inter](plugin/assets/Inter-OFL.txt) for type, [Lucide](plugin/assets/Lucide-LICENSE.txt) for icons, [Marked](https://github.com/markedjs/marked) for Markdown parsing and [Sugar High](https://github.com/huozhi/sugar-high) for syntax highlighting. The bundled panel includes both parser licenses.

[grill-me-source]: https://github.com/mattpocock/skills/blob/main/skills/productivity/grill-me/SKILL.md
[grilling]: https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md
[with-docs]: https://github.com/mattpocock/skills/blob/main/skills/engineering/grill-with-docs/SKILL.md
[domain-modeling]: https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/SKILL.md
[lauren-skills]: https://x.com/poteto/status/2137630422595231887
