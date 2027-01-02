# Set up BBQ

The BBQ package contains five skills, the [panel instructions](../plugin/skills/interview/SKILL.md), Matt Pocock’s [original skill files](#private-skill-dependencies), a local MCP server and the panel. You can use any harness that can read the skill instructions and either call local MCP tools or run shell commands.

## Install the package

Choose one method. Both use the latest stable [GitHub release](https://github.com/schonert/bbq-skill/releases). Releases before the standalone package contain only the Node archive.

### curl

For macOS or Linux with glibc 2.35+, on x64 or arm64, setup and updates use curl, Bash, gzip and either `sha256sum` or `shasum`. Choose one line.

```sh
curl -fsSL https://schonert.github.io/bbq-skill/install.sh | bash -s -- codex
curl -fsSL https://schonert.github.io/bbq-skill/install.sh | bash -s -- claude
curl -fsSL https://schonert.github.io/bbq-skill/install.sh | bash
```

You can also download and inspect the [installer](../install.sh), then run `bash install.sh setup codex`. The script reads `SHA256SUMS`, downloads the named release for your platform, verifies its digest and checks the executable’s version before running setup. Both files come from the same GitHub release. The checksum catches corruption and version mismatches. It is not an independent publisher signature.

Setup links `~/.local/bin/bbq` to the installed executable when the name is free. Add `~/.local/bin` to `PATH` to run `bbq` from anywhere. If the name is taken, setup prints the full path to use. It leaves shell startup files alone.

### npx

Use Node.js 24+, npm, Git and tar. The launcher checks GitHub’s SHA-256 digest and selects the standalone package on supported machines. An existing Node install stays on Node unless you [choose to migrate](#switch-from-node). Use `--node` to request the Node package on a new install. If you installed the GitHub launcher globally, `bbq-skill` also accepts these options.

| Client | npx | Already have the standalone executable |
| --- | --- | --- |
| Reads `~/.agents/skills` | `npx github:schonert/bbq-skill setup` | `bbq setup` |
| Reads another directory | `npx github:schonert/bbq-skill setup --skills-dir "/path/to/skills"` | `bbq setup --skills-dir "/path/to/skills"` |
| Accepts explicit paths | `npx github:schonert/bbq-skill setup --no-links` | `bbq setup --no-links` |
| [Claude Code](#claude-code) | `npx github:schonert/bbq-skill setup claude` | `bbq setup claude` |
| [Codex](#codex) | `npx github:schonert/bbq-skill setup codex` | `bbq setup codex` |

### Offline or pinned versions

On macOS 12 or later, download `bbq-VERSION-darwin-universal.zip` and `SHA256SUMS` from the same [GitHub release](https://github.com/schonert/bbq-skill/releases). Compare the ZIP’s `shasum -a 256` output with its entry in `SHA256SUMS`. Unzip it and run `./bbq setup` from the extracted folder in Terminal. Apple Silicon and Intel Macs use the same ZIP. The launcher runs the matching program in a private temporary directory and setup installs that native program. The launcher has no Developer ID signature or notarization, so macOS may block it.

Download the matching `bbq-VERSION-PLATFORM-ARCH.gz` and `SHA256SUMS` from the same release. Verify the compressed file against the listed digest, decompress with `gzip -dc FILE.gz > bbq`, run `chmod +x bbq`, then run `./bbq setup` or `./bbq apply-update`. An offline Node install needs only Node and npm. For example, run `npx --offline ./bbq-skill-0.24.0.tgz setup` with your archive’s filename.

All methods install a persistent copy at `~/.local/share/bbq/current`. Set `BBQ_HOME` to change the parent directory and use the same setting for future updates. Keep your notes and session data outside the managed `current` and `previous` directories. Deleting the download or clearing the npm cache is safe.

Setup leaves conflicting skill directories and links untouched. If your skills already point at a development checkout, see [Switch from a checkout](#switch-from-a-checkout).

## Before the first question

When you start or resume an interview, your agent reads the glossary and checks the relevant project evidence. For example, if you ask when to notify a customer about pickup, it can check what your team means by “ready” and how the counter actually releases an order.

The local `bbq project --context` command supplies the nearest `BBQ.md` and its declared sources, including read-only and BBQ-only glossaries. It flags long files for the agent to read separately. If no glossary is listed, it looks from your working directory up to the nearest `BBQ.md` or project root. In each folder it checks for `GLOSSARY-MAP.md`, `GLOSSARY.md` and `docs/GLOSSARY.md` in that order. The agent follows a glossary map to the relevant definitions. Reading a file gives BBQ no permission to edit it.

## Product setup in chat

The terminal command `bbq setup` installs BBQ. After installation, open your project and choose `$bbq-setup` in Codex or `/bbq-setup` in Claude Code. The original `bbq setup` chat command still works. Product setup requires the agent to be able to run the bundled local CLI. The interactive panel works with either MCP or the browser fallback.

**Welcome to BBQ** explains how setup works. Select **Start setup** to choose which decisions to save for future chats. If your project already answers the setup questions, you’ll go straight to review. **Set up later** leaves your project files untouched and continues any plan or docs request you started. You can open `bbq-setup` again at any time.

The agent looks for existing instructions, product docs, code, tests and relevant history. It asks about a trade-off only when your answer would change a recommendation. For example, when a pilot needs to launch quickly, what still has to be reliable? Review the findings and file choices, correct them in the panel, then select **Confirm setup**. The panel asks to close right away. If the tab stays open, you can close it yourself. Your agent saves the approved changes and continues the request that led to setup. When nothing has changed, rerunning setup skips the review.

To see the current principles, goals, definitions, project rules, evidence and file choices at any time, choose `$bbq-review` in Codex or `/bbq-review` in Claude Code. You can also use `bbq review` in chat. Choose **Close review** to leave files untouched. Select **Request a change** to propose an edit and review it before saving. If the project has no local `BBQ.md`, the agent offers setup.

Each source has an audience and a separate choice of who maintains it. BBQ proposes `PRINCIPLES.md`, `GOALS.md` and `GLOSSARY.md` beside the local `BBQ.md`. When you confirm setup, BBQ creates the glossary even if you haven’t defined any terms. The other files appear with their first approved entry. Run setup again to add a glossary to an older project.

If you want to keep control of an existing file, BBQ can use it as a reference. You can then opt for a shared file under `docs/`, a BBQ-only file under `.bbq/docs/` or no managed file for that subject.

This team maintains its own goals and keeps a separate goals file for BBQ interviews.

```md
| Source | Audience | BBQ access |
| --- | --- | --- |
| [Principles](PRINCIPLES.md) | All agents | Edit |
| [Goals](GOALS.md) | All agents | Read only |
| [Goals](.bbq/docs/GOALS.md) | BBQ only | Edit |
| [Glossary](GLOSSARY.md) | All agents | Edit |
| [Rules](AGENTS.md) | All agents | Edit |
| [Rules](.cursor/rules/access.mdc) | All agents | Create |
| [Rules](.claude/rules/access.md) | All agents | Read only |
```

Write your own instructions above or below the table. Links in those notes give BBQ no permission to edit files. In the table, **Read only** keeps a file under your control. **Create** means BBQ will create the file with its first approved entry, then change the cell to **Edit**. If an established file goes missing, BBQ flags it. Run setup again to change paths or permissions.

Older maps still work. BBQ converts them to a table the next time it saves a change to the map.

Edit your principles, goals and glossary as ordinary Markdown. Choose your own headings, paragraphs or lists. BBQ updates a passage only when it can find a single match. When an approved change updates an older file, BBQ removes the paired comments it used to put around entries.

Setup asks separately before adding instructions to `AGENTS.md` for Codex or `CLAUDE.md` for Claude Code. You see the exact text before approving it. The instructions point agents to shared guidance in `BBQ.md` and ask them to use the terms from the shared `GLOSSARY.md` in code and documentation. If you already have one reference, setup offers just the missing one. You can decline the instructions and still keep the glossary.

BBQ-only files belong in Git, too. The map and `.bbq/docs/readme.md` ask other agents to skip those files. Anyone with repository access can still read them. Keep secrets out.

### Project rules

Setup and review let you choose individual rule files. The local `project --context` command looks for instructions between the working directory and the nearest map or project root. It also checks the rule folders below those directories. BBQ can read discovered conventions before asking you a question. Only a file marked **Edit** or **Create** in the map can receive project rule changes.

BBQ supports `AGENTS.md`, `AGENTS.override.md`, `CLAUDE.md`, `.claude/CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`, Cursor files under `.cursor/rules` (`.mdc`), Markdown under `.claude/rules` and `.windsurf/rules`, and `.instructions.md` files under `.github/instructions`. Include the path to the individual file for a narrower part of the project. Rule files are shared with coding tools. BBQ keeps their scope and surrounding text intact.

For example, the table above lets BBQ propose a test convention in both `AGENTS.md` and the Cursor file. Each proposal shows its own path and wording. You can save either, both or neither. BBQ leaves the Claude file alone. The new Cursor file waits for its first selected rule. The review includes the proposed scope for a new scoped file. Permission to add the separate setup instruction in an agent file applies only to that instruction.

If a decision conflicts with a rule, the agent asks whether it is an exception, a narrower rule or a replacement. A temporary exception stays in the plan. You can finish a plan without managing any rules.

### Choose what to save

Plain BBQ, plan and docs interviews check for changes to principles, goals, definitions and project rules after each round. **Keep going** keeps the changes pending as you refine decisions. Only files you let BBQ maintain can receive these updates.

In the final review, turn on **Show guidance changes** to see each change under the decision or finding it supports. Hover or use Tab to reveal a checkbox. New changes start checked. Uncheck an entry to skip it, including both sides of a revision. The count stays visible when you hide the changes. BBQ remembers your choices through corrections and pauses.

You can confirm setup with every entry unchecked. BBQ still keeps your file and access choices, creates the approved glossary and adds any separately approved agent instructions. A new goals or principles file waits until you save its first entry.

To keep your place without writing files, choose **Stop** and **Continue later**. Copy the resume command from the panel. To save checked entries before confirming a plan or summary, choose **Wrap up**, open **Show guidance changes** and choose **Save guidance and stop**. On resume, the review shows the remaining entries alongside the locked **Saved** changes. **Stop and discard** asks before deleting the interview and leaves existing files alone. If someone changed a file, review that file and any unsaved changes before retrying. Your confirmed plan stays in place.

### Setup offers

New plan and docs requests offer setup when the project has no local `BBQ.md`. **Yes** runs setup first, then continues the original request. Stopping pauses both until you explicitly resume the setup interview. **Not right now** skips this request. **No, don’t ask again** dismisses the offer for this repository and its subfolders. In another repository, that last choice becomes **No, don’t ask in this folder again** and **No, never ask again** becomes available. Dismissals affect only your local settings. You can always start setup explicitly.

## Private skill dependencies

Setup adds `bbq`, `bbq-setup`, `bbq-review`, `bbq-a-plan-document` and `bbq-with-docs` to your skills directory. Each skill reads Matt Pocock’s `grilling` instructions. The documentation mode also reads `domain-modeling` and its glossary and decision record guides.

Each release bundles the four Markdown files from [mattpocock/skills](https://github.com/mattpocock/skills) unchanged. Setup verifies their checksums before activating the installation. The instructions live in `current/plugin/dist/mattpocock/`, the source commit and checksums in `current/plugin/dist/upstream.json` and the MIT license in `current/plugin/assets/`. Any separate installations of Matt’s skills stay independent.

GitHub Actions checks these files daily at noon Copenhagen time. When they change, it builds a new BBQ release and publishes it once both browser suites pass. Setup and update use the versions in the chosen BBQ release. They make no separate requests to Matt’s repository. If verification fails, the previous installation stays in place.

## Manual setup

The general installer prints the absolute path to each `SKILL.md` file and the MCP configuration. You choose which settings your agent uses. If your agent needs paths, give it the printed paths or point it at the installed `skills` directory. Keep the skills linked to the installation so they can find the shared workflow and pick up updates.

Choose [MCP](#connect-over-mcp) or the [command line](#use-the-command-line). If you set `BBQ_DATA`, use the same directory for the MCP server and shell commands so both see the same [sessions](../README.md#session-data).

### Connect over MCP

If your harness accepts a configuration file, use the installed `mcp.json`. Otherwise, register a local server named `bbq` using the `stdio` transport. Use the printed absolute executable path and the argument `mcp` for standalone installs. For a Node install use the command `node` and the printed `bbq.cjs` path. If your client uses an `mcpServers` object, merge the printed entry into its existing configuration.

```json
{
  "mcpServers": {
    "bbq": {
      "command": "/home/you/.local/share/bbq/current/plugin/dist/bbq",
      "args": ["mcp"]
    }
  }
}
```

Start a new conversation and invoke any of the five skills using your agent’s skill syntax. A client with MCP Apps support displays the panel in the conversation. Other clients need shell access for the browser fallback.

### Use the command line

If your agent can run shell commands, it can follow the [local fallback](../plugin/skills/interview/SKILL.md#local-fallback) without an MCP registration. You can also name the installed skill file in your prompt. Replace the example path with the one printed by setup.

> Read and follow `/home/you/.local/share/bbq/current/skills/bbq/SKILL.md`. Help me plan a neighborhood supper club. Open the interview in a browser.

The agent runs the bundled CLI and keeps the local server running while you answer. Open the private link on the machine running BBQ.

For `bbq-a-plan-document`, your agent saves a new plan after **Confirm plan**. Give an existing path, for example `$bbq-a-plan-document docs/plans/gateway.md Change the retry policy`, to revise a file after **Confirm update**. The local `bbq start_interview --plan docs/plans/gateway.md` command reads the normal interview JSON on stdin and captures the original file. Each review applies the proposed edits to that same snapshot.

To recover a confirmed plan that was never written, run `bbq save-plan SESSION_ID` from the original project or working directory. For a Node install, use `node /path/to/current/plugin/dist/bbq.cjs save-plan SESSION_ID`. Use the same session directory. New plans use an unused relative path. Updates require the original file to match the snapshot. If it changed, review the edits again against the latest file. Both modes refuse symlinks.

## Claude Code

With `claude` on your `PATH`, choose the Claude Code setup above. This links the five skills into `~/.claude/skills` (or `$CLAUDE_CONFIG_DIR/skills`) and registers the `bbq` MCP server for your account. The skills allow Claude to use BBQ tools during the interview. Claude may still ask before running the server.

Start a new session and choose a BBQ skill.

```text
/bbq-setup
/bbq-review
/bbq I’m writing an essay about remote work. Challenge my argument.
/bbq-a-plan-document We need to add a new payment gateway.
/bbq-a-plan-document docs/plans/gateway.md
/bbq-with-docs Help our cooperative define membership and record the decisions in our handbook.
```

To resume, replace `SESSION_ID` with the saved ID. Use `/bbq` for setup, guidance reviews and ordinary interviews. For plans and docs, use the original skill.

```text
/bbq resume SESSION_ID
```

```text
/bbq-a-plan-document resume SESSION_ID
```

```text
/bbq-with-docs resume SESSION_ID
```

## Codex

With a Codex CLI that supports [local plugins](https://developers.openai.com/plugins/build/plugins#add-a-marketplace-from-the-cli) on your `PATH`, choose the Codex setup above. This registers the installed directory as the local `bbq-skill` marketplace, installs `bbq@bbq-skill` and links the five skills into `$CODEX_HOME/skills` (usually `~/.codex/skills`).

Open a new thread and choose a BBQ skill.

```text
$bbq-setup
$bbq-review
$bbq Should I start selling my pottery to local shops?
$bbq-a-plan-document We need to add a new payment gateway.
$bbq-a-plan-document docs/plans/gateway.md
$bbq-with-docs Help our cooperative define membership and record the decisions in our handbook.
```

To resume, replace `SESSION_ID` with the saved ID. Use `$bbq` for setup, guidance reviews and ordinary interviews. For plans and docs, use the original skill.

```text
$bbq resume SESSION_ID
```

```text
$bbq-a-plan-document resume SESSION_ID
```

```text
$bbq-with-docs resume SESSION_ID
```

## Update or remove

Ask your agent for `bbq update`, or run `bbq update` in a terminal on the machine running the standalone package. For either package you can run `npx github:schonert/bbq-skill update`. If you saved the installer, you can rerun it with `bash install.sh update`. For an offline Node update use `npx --offline ./bbq-skill-0.24.0.tgz update` with the new archive’s filename.

The updater stages a complete release, verifies the private skills and checks a new standalone executable before switching. All five skills, the workflow, the server and the panel move together. BBQ refreshes enabled Codex plugins registered by this installation. Restart running BBQ servers and open a fresh conversation. Saved interviews stay in the [session directory](../README.md#session-data).

### Standalone update preferences

Run `bbq updates` to see the current preference. Each choice applies to all clients sharing the installation.

| Command | Before a new interview |
| --- | --- |
| `bbq updates notify` | Show a short notice once per newer version. This is the default. |
| `bbq updates manual` | Skip checks. Run `bbq update` when you want to install a release. |
| `bbq updates automatic` | Allow the local check to install newer releases. Restart the running server to pick up the change. |

When the harness has shell access, it runs `bbq check-update` before a new interview. Successful checks are cached for 24 hours. It skips this command on resume. There is no scheduled service. The server and panel never contact GitHub. Set `BBQ_NO_UPDATE_CHECK=1` in your MCP and shell environments to suppress checks. Explicit updates still work.

Run `bbq doctor` to check the installation. After upgrading between two standalone versions, `bbq rollback` switches back to the previous version and selects manual updates. Rollback affects the program and skills only. It does not roll back session data.

The Node package keeps its existing behavior. Your agent checks GitHub’s release metadata before a new interview and offers to update or continue. On resume it mentions an available update without waiting.

### Switch from Node

Use `npx github:schonert/bbq-skill update --standalone` or `bash install.sh update` on a supported system. Skill links and session locations stay the same. Update any manually copied MCP settings from the new `current/mcp.json`. If you use Claude Code, run `bbq setup claude` once to switch its existing BBQ registration. The package keeps a forwarding script for old Node registrations. Test your clients before removing Node.

### Remove BBQ

To disconnect a harness, remove only the skill links that point to this installation, then remove its server registration.

| Setup | Remove the registration |
| --- | --- |
| Manual | Remove the `bbq` server entry and any skill paths you added to your agent’s settings. |
| Claude Code | Run `claude mcp remove bbq -s user` if you installed it for your account. |
| Codex | Run `codex plugin remove bbq@bbq-skill`, then `codex plugin marketplace remove bbq-skill`. |

For a standalone install, run `bbq uninstall` to remove both installed versions, the update preference and recorded skill and command links that still point to this installation. For a Node install, delete the managed `current` directory when no harness needs it. Saved interviews stay on disk. If you also installed the global launcher, remove it with `npm uninstall -g bbq-skill`.

### Switch from a checkout

If you installed an earlier version from a clone, stop its server, remove only the skill links pointing to that clone and disconnect its registration using the table above. Run the package setup for your harness. If you have a custom MCP configuration, switch it to the printed server path. Keep your existing `BBQ_DATA` setting.

For development, a checkout is still supported. In the repository root, run `npm ci`, then `npm run bundle`. Use the files there directly, or run `npm run setup` for Codex or `npm run setup:claude` for Claude Code to link your working tree. Claude Code can also use this checkout’s [project configuration](../.mcp.json).

After updating the checkout, run `npm ci` and `npm run bundle` again. Codex can keep a cached copy of the server even when the skill links point at the checkout. Refresh that copy with `codex plugin add bbq@bbq-skill`, substituting your marketplace name if it differs. Restart the server and open a new conversation.

### Upgrading from `grill`

Earlier versions used the name `grill`. Remove only registrations that belong to this project.

- For manual setup, register the new server as `bbq` with the path printed by the package installer.
- For Claude Code, check `claude mcp get grill` first. Only run `claude mcp remove grill -s user` if it points to this checkout’s `plugin/dist/grill.cjs`.
- For Codex, remove the old plugin with `codex plugin remove grill@bbq-skill` or `codex plugin remove grill@bbq`, then remove its old marketplace before installing the package.
