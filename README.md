<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/cover-night.jpg">
  <img src="docs/cover.jpg" width="100%" alt="The BBQ interview recommends keeping only the newest invitation active so an old link can’t give a viewer editing rights.">
</picture>

# bbq-skill

BBQ brings [Matt Pocock’s `grill-me` workflow][grill-me] to an interactive panel. Your coding agent reads your code and docs, then helps you work through a design one decision at a time. Each question comes with a recommendation and the reasoning behind it.

> Use the `bbq` skill to help me decide how team invitations should work.

In this [example interview](docs/interview.png), you decide whether a new invitation should cancel the previous link. Your answer shapes the next question.

- **Only the newest link works.** What should someone see when they open an old email? [See this question on mobile](docs/mobile.png).
- **Both links work.** What happens if the invitations grant different roles?

## Install

You’ll need Node.js 24 or newer and npm. Follow the [setup guide](docs/setup.md) to use an installer or [connect your agent manually](docs/setup.md#manual-setup).

If your agent supports MCP Apps, the panel opens in your conversation. Otherwise, your agent can give you a private link to open in a browser on the machine running BBQ.

## Start an interview

Open a new conversation in your project. Choose a skill using your agent’s usual syntax and give it a topic. Both skills end with a design review and leave implementation to you.

| Skill | What you get |
| --- | --- |
| [`bbq`](skills/bbq/SKILL.md) | A summary of decisions, trade-offs and open questions. Your agent leaves project files untouched. |
| [`bbq-with-docs`](skills/bbq-with-docs/SKILL.md) | The same interview, plus glossary updates as terms settle. Your agent asks before writing each architecture decision record (ADR). |

> Use `bbq-with-docs` to define our invite rules and document the decisions.

The documentation workflow builds on Matt’s [`grill-with-docs`][with-docs]. The `bbq-with-docs` skill consults [`domain-modeling`][domain-modeling] if installed and follows your project’s conventions, defaulting to `GLOSSARY.md` and `docs/adr/`.

## How `bbq-skill` builds on `grill-me`

The [`grill-me` skill][grill-me-source] calls [`grilling`][grilling] to run interviews in rounds. Each round covers the questions you can answer now. Your decisions determine which questions come next.

BBQ adds **prepared follow-ups, editable answers and saved sessions**. While you read, your agent can prepare up to five questions that assume you’ll accept each recommendation. Choose **Yes** and the next prepared question appears immediately. If you skip, disagree or revise an answer, your agent checks which questions still apply.

The [panel instructions](plugin/skills/interview/SKILL.md) are self-contained. You don’t need to install `grill-me` or `grilling` separately.

## Talk through a decision

Use **Other** to give your own answer or ask a question. The interview pauses while you explore the trade-offs.

<img src="docs/discussion.png" width="560" alt="The agent recommends replacing the old invitation link. You can choose Replace the old link or Keep both links.">

Pick an option or type your decision to continue. A clear written decision appears with a check mark. If you’re unsure, ask another question in **Keep discussing** or choose **Skip** to leave the decision open. Only settled decisions go into project docs.

<details>
<summary>Keyboard shortcuts and navigation</summary>

| Key | Action |
| --- | --- |
| **Enter** | Accept the recommendation when no control has focus. In a text field, send your reply. |
| **↑** | Focus **Other**, the discussion reply field, or **Request a change** on the review page. Use **Shift + Enter** for a new line. |
| **←** / **→** | On the current question, go to **Previous** or **Skip**. While browsing, move between cards without submitting anything. |
| **1**, **2**, **3** | Choose a numbered option in a discussion when the text field is unfocused. |
| **Escape** | Return from a preview or cancel an edit. |

Select the title above the question to revisit an answer, or the title below to preview a possible follow-up. Browsing preserves your draft. The arrow keys move the cursor when you’re editing text.

</details>

## Review or resume

Open **History** and select the pencil beside an answer to change it. To discuss an earlier written answer, send it again unchanged. **Cancel** leaves the saved answer intact.

The final review lists open questions and summarizes what you decided. Here’s how the invitation rule might read.

> Only the newest invitation works. If someone opens an older link, show when the replacement was sent and let them request a fresh link.

Use **Request a change** to correct the summary or **Confirm decisions** to finish. You can still read your answers in **History** after confirming.

**Stop** saves your place without confirming the review. Any documentation already written stays in place. Your agent gives you a resume command with your session ID. Keep it if you plan to continue in a new conversation.

To resume, use the same skill and the same [session data](#session-data). Invoke `bbq resume SESSION_ID` or `bbq-with-docs resume SESSION_ID` using your agent’s skill syntax and the saved ID.

## Session data

If your browser allows tab storage, unsent drafts survive a reload in the same tab. Stopping the interview or confirming your decisions clears those drafts.

Both skills save questions, answers, discussion transcripts and reviews in `~/.local/state/bbq/sessions.sqlite` by default. Set `BBQ_DATA` to choose another directory. The read-only instruction in `bbq` applies to project files and leaves your agent’s filesystem permissions unchanged.

If you already have `~/.local/state/grill/sessions.sqlite` and no database in the new location, BBQ keeps using the existing file so you can resume interviews. If you set `GRILL_DATA` previously, you can rename it to `BBQ_DATA` and keep the same path. `BBQ_DATA` takes precedence.

BBQ’s local server passes your answers to your agent. You don’t need a separate model key. Keep any temporary browser link private because it grants access to the interview.

## Update or remove

Follow the [update and removal instructions](docs/setup.md#update-or-remove) for your installation. Saved sessions stay on disk.

## Development

```sh
npm ci
npx playwright install chromium
npm test
```

The tests rebuild the plugin and exercise the session store, MCP tools, panel, browser fallback and setup using temporary data. Use `npm run build` to rebuild without installing.

The default browser is Chromium. CI also runs the suite in WebKit. To run that check locally, use the following commands.

```sh
npx playwright install webkit
BBQ_BROWSER=webkit npm test
```

## Credits and licenses

The interview and documentation workflows come from [Matt Pocock’s skills](https://github.com/mattpocock/skills). This repository includes the [original MIT notice](plugin/assets/Matt-Pocock-skills-LICENSE.txt). The panel uses [Inter](plugin/assets/Inter-OFL.txt) and [Lucide](plugin/assets/Lucide-LICENSE.txt).

[grill-me]: https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/docs/productivity/grill-me.md
[grill-me-source]: https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/productivity/grill-me/SKILL.md
[grilling]: https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/productivity/grilling/SKILL.md
[with-docs]: https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/engineering/grill-with-docs/SKILL.md
[domain-modeling]: https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/engineering/domain-modeling/SKILL.md
