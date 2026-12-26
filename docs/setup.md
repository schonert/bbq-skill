# Set up BBQ

BBQ has two [skills](../README.md#start-an-interview) and a local server that saves interviews and serves the panel. Your agent runs the interview. You can use the panel in an app that supports MCP Apps or in a browser on the same machine.

You’ll need Node.js 24 or newer and npm to install BBQ. Keep the checkout in a stable location because the skills and server use files in it. Once installed, you can start an interview with just an idea. You don’t need a separate project or any files of your own.

```sh
git clone https://github.com/schonert/bbq-skill.git
cd bbq-skill
npm ci
```

Choose one setup for each agent you use. Run the commands from the repository root.

| Setup | When to use it |
| --- | --- |
| [Manual setup](#manual-setup) | Your agent can read skill files and launch a local MCP server or run shell commands. |
| [Claude Code](#claude-code) | Install both skills and the server for your account, or try them in this checkout. |
| [Codex](#codex) | Install the local plugin and link both skills into your profile. |

## Manual setup

Build the panel and server.

```sh
npm run build
```

Link [`skills/bbq`](../skills/bbq/SKILL.md) and [`skills/bbq-with-docs`](../skills/bbq-with-docs/SKILL.md) into your agent’s skill directory. If your agent doesn’t discover skills, point it at the original `SKILL.md` file in your prompt. Both skills read the [shared workflow](../plugin/skills/interview/SKILL.md) relative to their location in this checkout.

Choose [MCP](#connect-over-mcp) or the [command line](#use-the-command-line) to let your agent run BBQ. If you set `BBQ_DATA`, use the same directory for the MCP server and shell commands so both see the same [sessions](../README.md#session-data).

### Connect over MCP

Register a local server named `bbq` using the `stdio` transport. Set the command to `node` and give it the absolute path to `plugin/dist/bbq.cjs` as its only argument. If your client uses an `mcpServers` object, merge the following entry into its configuration and replace `/path/to/bbq-skill` with your checkout path.

```json
{
  "mcpServers": {
    "bbq": {
      "command": "node",
      "args": ["/path/to/bbq-skill/plugin/dist/bbq.cjs"]
    }
  }
}
```

Start a new conversation and invoke `bbq` or `bbq-with-docs` using your agent’s skill syntax. If the client can call MCP tools but can’t display the panel, your agent needs shell access to start the browser fallback.

### Use the command line

If your agent can run shell commands, it can follow the [local fallback](../plugin/skills/interview/SKILL.md#local-fallback) without registering an MCP server. Replace `/path/to/bbq-skill` in this prompt with the absolute path to your checkout.

> Read and follow `/path/to/bbq-skill/skills/bbq/SKILL.md`. Help me plan a neighborhood supper club. Open the interview in a browser.

The agent runs the bundled CLI and keeps the local server running while you answer. Open the private link on the machine running BBQ.

## Claude Code

With `node` and `claude` on your `PATH`, run the installer.

```sh
npm run setup:claude
```

It builds BBQ, links both skills into `~/.claude/skills` (or `$CLAUDE_CONFIG_DIR/skills`) and registers the `bbq` MCP server for your user account. It leaves conflicting skills or servers untouched. The skills allow Claude to use BBQ tools during the interview. Claude may still ask before running the server.

To try BBQ in this checkout only, skip the installer, run `npm run build`, open Claude Code here and approve the `bbq` server from [`.mcp.json`](../.mcp.json).

Start a new session and use `/bbq` or `/bbq-with-docs` with your topic.

```text
/bbq I’m writing an essay about remote work. Challenge my argument.
/bbq-with-docs Help our cooperative define membership and record the decisions in our handbook.
```

To continue a saved interview, use `/bbq resume SESSION_ID` or `/bbq-with-docs resume SESSION_ID` with the original skill and ID.

## Codex

Use the Codex CLI with [local plugin support](https://developers.openai.com/plugins/build/plugins#add-a-marketplace-from-the-cli). With `node` and `codex` on your `PATH`, run the Codex installer.

```sh
npm run setup
```

It builds BBQ, registers this checkout as the local `bbq-skill` marketplace and installs `bbq@bbq-skill`. It links both skills into `$CODEX_HOME/skills` (usually `~/.codex/skills`). If another skill already uses either name, setup stops and leaves it untouched.

Open a new thread and use `$bbq` or `$bbq-with-docs` with your topic.

```text
$bbq Should I start selling my pottery to local shops?
$bbq-with-docs Help our cooperative define membership and record the decisions in our handbook.
```

To continue a saved interview, use `$bbq resume SESSION_ID` or `$bbq-with-docs resume SESSION_ID` with the original skill and ID.

## Update or remove

To update, pull the latest changes, run `npm ci` and repeat the build or installer command for your setup. Open a new conversation to load the changes.

To uninstall, remove only the skill links that point to this checkout and the registration for the setup you used. Saved interviews stay on disk.

| Setup | Remove the registration |
| --- | --- |
| Manual | Remove the `bbq` server entry and any skill paths you added to your agent’s settings. |
| Claude Code | Run `claude mcp remove bbq -s user` if you installed it for your account. |
| Codex | Run `codex plugin remove bbq@bbq-skill`, then `codex plugin marketplace remove bbq-skill`. |

### Upgrading from `grill`

Earlier versions used the name `grill`. After installing BBQ, remove any old registration for this checkout.

- **Manual setup** — Point the server at `plugin/dist/bbq.cjs` and use the name `bbq`.
- **Claude Code** — Check `claude mcp get grill` first. Only run `claude mcp remove grill -s user` if it points to this checkout’s `plugin/dist/grill.cjs`.
- **Codex** — For `grill@bbq-skill`, run `codex plugin remove grill@bbq-skill` and keep the `bbq-skill` marketplace. For `grill@bbq`, run `codex plugin remove grill@bbq` and then `codex plugin marketplace remove bbq`.
