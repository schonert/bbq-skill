# Test the hosted BBQ panel

The experimental panel runs one interview in memory. A small MCP server supplies the HTML. The panel and the chat communicate through the [MCP Apps bridge](https://developers.openai.com/plugins/build/chatgpt-ui). This experiment needs no model API key or local BBQ process.

The mobile tests run only in a separately deployed Worker. The local BBQ server, both installed skills and the standalone app use the local interview flow. The downloadable `bbq-panel-VERSION.html` contains the interview alone. Building or installing BBQ does not deploy the Worker or configure a relay.

## Try the private relay

1. Select **BBQ Mobile** in a new chat. Send “Open BBQ Mobile.” The relay is the default.
2. Look for **BBQ Mobile · Relay test** and tap **Test relay**. If ChatGPT asks for approval to run a BBQ test tool, check that it contains only an empty request or the generated `BBQ-` test code.
3. Keep the card open for up to two minutes. It checks for a reply automatically. If a read fails, tap **Check reply** to check the same code again.
4. Look for **Relay confirmed** in the original card. If the card asks you to paste a prompt, paste it once into the same chat. **Relay reply received** after a manual prompt verifies only the return path.

The card calls `begin_bbq_relay` for a fresh code and sends it to your conversation. ChatGPT uses the server tool `return_bbq_relay_code` once. The card calls `check_bbq_relay` through the host to see whether its own code came back. A successful tool call in chat alone leaves delivery to the card unconfirmed. This path works without the host listing tools inside the card. The interview still requires direct access to its own tools.

The private server accepts a single reply from the same Site account within two minutes. The relay table holds a hash of the Site user ID and random code, the expiry time and a reply flag. Expired records no longer match. Starting another test removes expired records. The code remains in the chat. The relay has no fields for interview content.

## Try a direct connection

1. Select the BBQ Mobile plugin in a new chat. Send “Open the BBQ Mobile direct test.”
2. Check the **Build** label against the one on the private instructions page. The test requests **Inline** when launched from chat. Choose **Open fullscreen** when available. The host decides whether to expand.
3. Tap **Test connection** and leave the panel open. It sends a fresh code to the conversation and asks ChatGPT to call `return_bbq_code` in that panel.
4. If you see **Two-way connection confirmed**, try “Open the BBQ interview and help me plan a potluck.” Answer the first question with **Other** and ask for a different plan. Look for an adapted question in the interview panel.

| What the panel shows | What you learned |
| --- | --- |
| We couldn’t load this app / Couldn’t display BBQ Mobile | The host could not display the card. Use **Try again** or reload it. No connection test has run. |
| Card loaded | The HTML appeared. The script has yet to start. |
| Script started | The card is waiting for ChatGPT to initialize the bridge. |
| No request for the tool list yet | The card has yet to receive `tools/list` over MCP Apps. A host can also find the tool through WebMCP. |
| WebMCP registered the reply tool | The browser accepted the tool. A matching reply still needs to reach the card. |
| Two-way connection confirmed | The code traveled through a chat message and came back through a tool in the same panel. |
| Panel tool confirmed | The code came back after a manual prompt. Automatic sending still needs verification. |
| No code has returned yet | The host acknowledged the message. An answer in chat alone leaves the return path unconfirmed. The panel still accepts a late reply until you retry or close it. |
| Show test prompt | The host did not advertise text messages. Copy the prompt into chat to test the return path. |

If the host never asks for the tool list and WebMCP is unavailable, the panel has seen no direct way to receive a reply. [OpenAI’s platform table](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#platform-support) lists WebMCP for expanded desktop apps only. You can compare the same test on desktop and iOS. Fullscreen alone does not establish a connection.

## If the launcher succeeds but the card fails

The launcher and the HTML load in separate requests. A successful `tools/call` can have `_meta: null`. Find the card address in the [tool descriptor](https://developers.openai.com/plugins/deploy/troubleshooting/) at `_meta.ui.resourceUri` and check that the host can read it with `resources/read`.

- If you expected the relay and see **Test connection**, you have the direct card. Ask “Use BBQ Mobile’s open_bbq_relay tool.” This uses a separate address from the default launcher. Look for **Test relay** before tapping.
- If Codex shows **only a tool call**, look for **BBQ Mobile · Relay test** or **BBQ Mobile · Direct test** in the thread’s app menu. [Codex records the display preference](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md#mcp-app-ui) from the tool’s `_meta["openai/ui"].preferredModelDisplayMode`. Check the captured `mcpAppUi` on a fresh call. The resource uses the separate `preferredDisplayMode` field.
- For **Failed to read resource**, check the JSON-RPC result even if the HTTP status is 200. [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/caching) requires `ttlMs` and `cacheScope` on discovery, listings and resource reads. BBQ uses `0` and `"private"`.
- If **Build** is missing or different, an older panel may be open. Start a fresh test in a new chat. The launcher reports its build separately, so a new message can appear below a cached card.
- For **Unknown resource** on a saved card, check the address from the original call. BBQ keeps older addresses on app-only tools. Listing the address in `resources/list` alone didn’t restore access through the hosted reader.

## What goes where

The host calls `open_bbq` or `open_bbq_relay` for the relay test, `open_bbq_direct` for the direct test or `open_bbq_interview` for the interview. All launchers take empty arguments. Only the relay test uses server storage, starting when you tap **Test relay**. The direct code check runs in the card. The interview panel offers all six commands through MCP Apps and, where supported, WebMCP. Both use the same in-memory interview. The panel sends decisions and discussion through the host to your chat when it needs another turn. All views block direct network connections. Reloading or closing erases the panel’s memory. Messages already sent remain in the conversation.

The host controls its own network traffic. The Worker receives the temporary code and the Site account ID before calculating the hash. Even a rejected remote tool call sends its arguments to the server, so keep interview data out of launcher and relay calls. Keep the private Site checkout, hosting manifest, credentials and deployment archives outside the public source tree and release directory.

## Build and check

From the repository root, build a self-contained Worker module for a private MCP host.

```sh
npm run bundle
node scripts/build-hosted.mjs > /path/to/worker/index.js
mkdir -p /path/to/drizzle
cp src/hosted/drizzle/*.sql /path/to/drizzle/
node --test test/hosted.test.js
BBQ_BROWSER=webkit node --test test/hosted.test.js
```

The Worker serves instructions at `/` and accepts MCP requests at `POST /mcp`. The hosting platform must enforce access control and supply the trusted `oai-authenticated-user-id` header. Keep the Site private. Enable the `mcp` capability and set `"d1": "DB"` in `.openai/hosting.json`. Include the ordered SQL migrations in `dist/drizzle/` when building the Site. Without the database or caller identity, the relay declines requests. The direct test and interview can still open.

The tests run the Worker locally, apply the migration in SQLite and use a scripted host with the SDK’s AppBridge. Use the phone checks above to verify a particular ChatGPT client.

[ChatGPT caches panels by resource URI](https://developers.openai.com/plugins/build/chatgpt-ui). The build script derives each address from that panel’s bundled HTML before inserting the test’s build label. When publishing a changed panel, keep its previous address as an app-only alias in `src/hosted/launcher.js` if saved cards still need it.
