<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/cover-night.jpg">
  <img src="docs/cover.jpg" width="100%" alt="The BBQ interview recommends keeping only the newest invitation active so an old link can’t give a viewer editing rights.">
</picture>

# bbq-skill

`bbq-skill` brings [Matt Pocock’s `grill-me` workflow][grill-me] to an interactive panel in Codex and Claude Code. Bring a rough idea. Your agent checks your code and docs, then walks you through the open decisions one at a time. Each question comes with a recommendation and the reason behind it.

```text
$bbq How should team invites work?
```

In this [example interview](docs/interview.png), Codex asks whether a new invitation should cancel the previous link. Your answer shapes the next question.

- **Only the newest link works.** What should someone see when they open an old email? [See this question on mobile](docs/mobile.png).
- **Both links work.** What happens if the invitations grant different roles?

## How `bbq-skill` builds on `grill-me`

Matt’s [`grill-me` skill][grill-me-source] calls [`grilling`][grilling] to run the interview in rounds. Each round covers the questions you can answer now. Your decisions determine which questions come next.

`bbq-skill` provides its own local `bbq` MCP server and a panel with **prepared follow-ups, editable answers and saved sessions**. While you read, Codex can prepare up to five questions that assume you’ll accept each recommendation. Choose **Yes** and the next prepared question appears immediately. If you skip, disagree or revise an answer, Codex checks which questions still apply.

The [panel instructions](plugin/skills/interview/SKILL.md) are self-contained. You don’t need to install `grill-me` or `grilling` separately.

## Install

You’ll need Node.js 24 or newer and npm. Clone the repository to a directory you’ll keep. Both setups link to files in this checkout.

```sh
git clone https://github.com/schonert/bbq-skill.git
cd bbq-skill
npm ci
```

### Codex

Use the Codex CLI with [local plugin support][plugins] and a Codex desktop client that can display MCP Apps. Make sure `node` and `codex` are on your `PATH`.

```sh
npm run setup
```

The [setup script](setup.mjs) builds the panel, registers this checkout as the local `bbq-skill` marketplace and installs the BBQ plugin (`bbq@bbq-skill`). It links both skills into `$CODEX_HOME/skills` (usually `~/.codex/skills`). If another skill already uses either name, setup stops and leaves it untouched.

### Claude Code

Make sure `node` and `claude` are on your `PATH`.

```sh
npm run setup:claude
```

This links both skills into `~/.claude/skills` (or `$CLAUDE_CONFIG_DIR/skills`) and registers the `bbq` MCP server for your user account. An existing skill or server with the same name is left untouched. To try BBQ in this checkout only, skip `setup:claude`, run `npm run build`, open Claude Code here and approve the `bbq` server from [`.mcp.json`](.mcp.json).

Open a new session and use `/bbq` or `/bbq-with-docs` wherever this guide says `$bbq` or `$bbq-with-docs`. The panel shows the name of the app running the interview, or “the agent” if the app doesn’t give one. If Claude can’t show the panel, it gives you a private link to open on the same machine. The skills let Claude use the BBQ tools without asking each time. Claude may still ask before running the local panel server.

To uninstall, remove the two links from your Claude skills directory and run `claude mcp remove bbq -s user`.

## Start an interview

Open a new Codex thread or Claude Code session in your project. Both skills end with a design review and leave implementation to you.

| Skill | What you get |
| --- | --- |
| [`$bbq`](skills/bbq/SKILL.md) | A summary of decisions, trade-offs and open questions. Codex leaves project files untouched. |
| [`$bbq-with-docs`](skills/bbq-with-docs/SKILL.md) | The same interview, plus glossary updates as terms settle. Codex asks before writing each architecture decision record (ADR). |

You can ask for documentation from the first prompt.

```text
$bbq-with-docs Define invite rules.
```

The documentation workflow builds on Matt’s [`grill-with-docs`][with-docs]. `$bbq-with-docs` consults [`domain-modeling`][domain-modeling] if installed and follows your project’s conventions, defaulting to `GLOSSARY.md` and `docs/adr/`.

## Talk through a decision

Use **Other** to give your own answer or ask a question. Codex pauses the interview while you explore the trade-offs.

<img src="docs/discussion.png" width="560" alt="Codex explains what happens to an older invitation and offers two choices, Replace the old link and Keep both links.">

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

**Stop** saves your place without confirming the review. Any documentation already written stays in place. Codex gives you a resume command with your session ID (`$bbq resume SESSION_ID` or `$bbq-with-docs resume SESSION_ID`). Use it on the same machine and Codex profile.

## Session data

If your browser allows tab storage, unsent drafts survive a reload in the same tab. Stopping the interview or confirming your decisions clears those drafts.

Both skills save questions, answers, discussion transcripts and reviews in `~/.local/state/bbq/sessions.sqlite` by default. Set `BBQ_DATA` to choose another directory. The read-only instruction in `$bbq` applies to project files and leaves Codex’s filesystem permissions unchanged.

If you already have `~/.local/state/grill/sessions.sqlite` and no database in the new location, BBQ keeps using the existing file so you can resume interviews. If you set `GRILL_DATA` previously, you can rename it to `BBQ_DATA` and keep the same path. `BBQ_DATA` takes precedence.

A local MCP server passes your answers to your current agent session. You don’t need a separate model key. If the panel can’t open, you can continue in a browser on the same machine. Keep the temporary link private because it grants access to the interview.

## Update or remove

To update, pull the latest changes and rerun `npm ci`. Run `npm run setup` for Codex or `npm run setup:claude` for Claude Code, then open a fresh session.

Earlier versions registered this project's plugin and MCP server as `grill`. After installing BBQ, remove the old registration if you used it.

- If you installed `grill@bbq-skill`, run `codex plugin remove grill@bbq-skill`. Keep the `bbq-skill` marketplace for the new plugin.
- If you installed the earlier `grill@bbq`, run `codex plugin remove grill@bbq` and then `codex plugin marketplace remove bbq` to remove this checkout’s old marketplace.
- For Claude Code, check `claude mcp get grill` first. Only run `claude mcp remove grill -s user` if it points to this checkout’s `plugin/dist/grill.cjs`.

To uninstall, remove the `bbq` and `bbq-with-docs` links that point to this checkout from your Codex skills directory. Then run the following commands. Saved sessions stay on disk.

```sh
codex plugin remove bbq@bbq-skill
codex plugin marketplace remove bbq-skill
```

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
[plugins]: https://developers.openai.com/plugins/build/plugins#add-a-marketplace-from-the-cli
