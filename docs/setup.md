# Set up BBQ

The BBQ package contains two skills, the [panel instructions](../plugin/skills/interview/SKILL.md), Matt Pocock’s [original skill files](#private-skill-dependencies), a local MCP server and the panel. You need Node.js 24 or newer and npm. You can use any harness that can read the skill instructions and either call local MCP tools or run shell commands.

## Install the package

With Git and `tar` on your `PATH`, run this from any directory.

```sh
npx github:schonert/bbq-skill setup
```

npm fetches the launcher from the public GitHub repository. The launcher downloads the latest stable [BBQ release](https://github.com/schonert/bbq-skill/releases), checks its SHA-256 digest against GitHub’s release metadata and runs the installer from that archive. You don’t need a GitHub or npm account.

For an offline install or a specific version, use the prebuilt `.tgz` attached to the release. You can also build one locally with `npm ci` and `npm run pack:release` in the checkout. In the examples below, replace `github:schonert/bbq-skill` with the archive path, for example `npx --offline ./bbq-skill-0.12.2.tgz setup`. A local archive needs only Node.js and npm.

If you prefer a global command, run `npm install -g github:schonert/bbq-skill` once, then `bbq-skill setup`. The global command fetches the latest stable package each time you run `bbq-skill setup` or `bbq-skill update`.

Setup installs a persistent copy in `~/.local/share/bbq/current`. Clearing the npm cache or deleting the archive won’t break your installation. Set `BBQ_HOME` to change the parent directory and use the same setting for future updates. Keep your notes and session data outside `current`, which is replaced on update.

Choose the setup that suits your harness. You can run setup for multiple harnesses on the same machine.

| Harness | Command |
| --- | --- |
| Reads `~/.agents/skills` | `npx github:schonert/bbq-skill setup` |
| Reads a different skills directory | `npx github:schonert/bbq-skill setup --skills-dir "/path/to/skills"` |
| Accepts explicit paths or can read files | `npx github:schonert/bbq-skill setup --no-links` |
| [Claude Code](#claude-code) with automatic server registration | `npx github:schonert/bbq-skill setup claude` |
| [Codex](#codex) with plugin registration | `npx github:schonert/bbq-skill setup codex` |

Setup leaves conflicting skill directories and links untouched. If your skills already point at a development checkout, see [Switch from a checkout](#switch-from-a-checkout).

## Private skill dependencies

Only `bbq` and `bbq-with-docs` appear in your skills directory. Both read Matt Pocock’s `grilling` instructions. The documentation mode also reads `domain-modeling` and its glossary and decision record guides.

Each release bundles the four Markdown files from [mattpocock/skills](https://github.com/mattpocock/skills) unchanged. Setup verifies their checksums before activating the installation. The instructions live in `current/plugin/dist/mattpocock/`, the source commit and checksums in `current/plugin/dist/upstream.json` and the MIT license in `current/plugin/assets/`. Any separate installations of Matt’s skills stay independent.

GitHub Actions checks these files daily at noon Copenhagen time. When they change, it builds a new BBQ release and publishes it once both browser suites pass. Setup and update use the versions in the chosen BBQ release. They make no separate requests to Matt’s repository. If verification fails, the previous installation stays in place.

## Manual setup

The general installer prints the absolute paths to both `SKILL.md` files and the MCP configuration. You choose which settings your agent uses. If your agent needs paths, give it the printed paths or point it at the installed `skills` directory. Keep both skills linked to the installation so they can find the shared workflow and pick up updates.

Choose [MCP](#connect-over-mcp) or the [command line](#use-the-command-line). If you set `BBQ_DATA`, use the same directory for the MCP server and shell commands so both see the same [sessions](../README.md#session-data).

### Connect over MCP

If your harness accepts a configuration file, use the installed `mcp.json`. Otherwise, register a local server named `bbq` using the `stdio` transport. Set the command to `node` and use the printed absolute server path as its only argument. If your client uses an `mcpServers` object, merge the printed entry into its existing configuration.

```json
{
  "mcpServers": {
    "bbq": {
      "command": "node",
      "args": ["/home/you/.local/share/bbq/current/plugin/dist/bbq.cjs"]
    }
  }
}
```

Start a new conversation and invoke `bbq` or `bbq-with-docs` using your agent’s skill syntax. A client with MCP Apps support displays the panel in the conversation. Other clients need shell access for the browser fallback.

### Use the command line

If your agent can run shell commands, it can follow the [local fallback](../plugin/skills/interview/SKILL.md#local-fallback) without an MCP registration. You can also name the installed skill file in your prompt. Replace the example path with the one printed by setup.

> Read and follow `/home/you/.local/share/bbq/current/skills/bbq/SKILL.md`. Help me plan a neighborhood supper club. Open the interview in a browser.

The agent runs the bundled CLI and keeps the local server running while you answer. Open the private link on the machine running BBQ.

## Claude Code

With `node` and `claude` on your `PATH`, run `npx github:schonert/bbq-skill setup claude`. This links both skills into `~/.claude/skills` (or `$CLAUDE_CONFIG_DIR/skills`) and registers the `bbq` MCP server for your account. The skills allow Claude to use BBQ tools during the interview. Claude may still ask before running the server.

Start a new session and use `/bbq` or `/bbq-with-docs` with your topic.

```text
/bbq I’m writing an essay about remote work. Challenge my argument.
/bbq-with-docs Help our cooperative define membership and record the decisions in our handbook.
```

To continue a saved interview, use `/bbq resume SESSION_ID` or `/bbq-with-docs resume SESSION_ID` with the original skill and ID.

## Codex

With `node` and the Codex CLI with [local plugin support](https://developers.openai.com/plugins/build/plugins#add-a-marketplace-from-the-cli) on your `PATH`, run `npx github:schonert/bbq-skill setup codex`. This registers the installed directory as the local `bbq-skill` marketplace, installs `bbq@bbq-skill` and links both skills into `$CODEX_HOME/skills` (usually `~/.codex/skills`).

Open a new thread and use `$bbq` or `$bbq-with-docs` with your topic.

```text
$bbq Should I start selling my pottery to local shops?
$bbq-with-docs Help our cooperative define membership and record the decisions in our handbook.
```

To continue a saved interview, use `$bbq resume SESSION_ID` or `$bbq-with-docs resume SESSION_ID` with the original skill and ID.

## Update or remove

Run the following command on the machine where you installed BBQ. To update offline, use `npx --offline ./bbq-skill-0.12.2.tgz update` with the new archive’s filename.

```sh
npx github:schonert/bbq-skill update
```

You can also invoke `bbq update` in your harness’s usual syntax. For a package installation, the skill asks your agent to run the GitHub command. If the harness can’t run shell commands, it gives you the command to run on the machine where BBQ is installed. For a [development checkout](#switch-from-a-checkout), it gives you rebuild instructions.

One update replaces both skills, the shared workflow, the panel and the server for every harness using this installation. The updater also refreshes cached plugins in Codex profiles registered by the package. Restart running BBQ servers and open a fresh conversation. Your interviews stay in the separate [session directory](../README.md#session-data).

Before creating a new interview, your agent calls `get_release_check` over MCP or the bundled CLI to get the running version and GitHub Releases URL. Your harness reads the release metadata once, without sending interview data. If a newer stable package is available, the agent shows both versions and waits for your choice.

- **Update now** authorizes the same update as `bbq update`. After updating, restart the server and start your interview in a new conversation.
- **Continue** starts your interview on the current version.

If GitHub is unreachable or there’s no newer stable package, the interview starts without a prompt. When you resume a saved interview, your agent checks once and mentions any available update without waiting for a reply.

The local server and panel never check for updates. No periodic downloads or installs run on your machine. Only an explicit setup or update request runs the installer. To skip the harness check, set `BBQ_NO_UPDATE_CHECK=1` in your harness’s MCP and shell environments.

To disconnect a harness, remove only the skill links that point to this installation, then remove its server registration.

| Setup | Remove the registration |
| --- | --- |
| Manual | Remove the `bbq` server entry and any skill paths you added to your agent’s settings. |
| Claude Code | Run `claude mcp remove bbq -s user` if you installed it for your account. |
| Codex | Run `codex plugin remove bbq@bbq-skill`, then `codex plugin marketplace remove bbq-skill`. |

When no harness needs the installation, you can delete the managed `current` directory. If you also installed the global launcher, remove it with `npm uninstall -g bbq-skill`.

### Switch from a checkout

If you installed an earlier version from a clone, stop its server, remove only the two skill links pointing to that clone and disconnect its registration using the table above. Run the package setup for your harness. If you have a custom MCP configuration, switch it to the printed server path. Keep your existing `BBQ_DATA` setting.

For development, a checkout is still supported. In the repository root, run `npm ci`, then `npm run bundle`. Use the files there directly, or run `npm run setup` for Codex or `npm run setup:claude` for Claude Code to link your working tree. Claude Code can also use this checkout’s [project configuration](../.mcp.json).

After updating the checkout, run `npm ci` and `npm run bundle` again. Codex can keep a cached copy of the server even when the skill links point at the checkout. Refresh that copy with `codex plugin add bbq@bbq-skill`, substituting your marketplace name if it differs. Restart the server and open a new conversation.

### Upgrading from `grill`

Earlier versions used the name `grill`. Remove only registrations that belong to this project.

- For manual setup, register the new server as `bbq` with the path printed by the package installer.
- For Claude Code, check `claude mcp get grill` first. Only run `claude mcp remove grill -s user` if it points to this checkout’s `plugin/dist/grill.cjs`.
- For Codex, remove the old plugin with `codex plugin remove grill@bbq-skill` or `codex plugin remove grill@bbq`, then remove its old marketplace before installing the package.
