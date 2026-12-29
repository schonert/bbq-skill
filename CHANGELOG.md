# BBQ changelog

## Unreleased

- Added checks that keep the mobile relay out of installed interviews. Releases now include only the checksum list and the files it names.

## 0.16.0

- Both skills now follow personal and project `BBQ.md` instructions when starting or resuming an interview. Project instructions take priority over personal defaults, and your answers take priority over both.
- BBQ Mobile now opens the relay test by default. Ask for the direct test by name to open the original panel.
- Added an opt-in BBQ Mobile relay test. A short-lived code checks whether a reply can reach the original panel through the private server. The direct test and interview stay separate.
- Added a direct connection test to BBQ Mobile. It shows the display mode and tool discovery status and verifies a reply in the same card. The interview opens separately and both launchers take no input.
- Fixed BBQ Mobile card loading by returning the required MCP cache fields and keeping the original panel address available to saved cards.
- Exposed the same in-memory interview commands through WebMCP in expanded views on supporting hosts.
- Gave each BBQ Mobile panel a fresh address when its contents change. The direct test shows its build number so you can spot a cached card.
- Set explicit Codex display preferences for the inline test and fullscreen interview. The test can still expand and now leaves space for the phone’s fullscreen header.

## 0.15.1

- Fixed how BBQ finds custom installations and refreshes the Codex plugin when a directory is a symlink, including on macOS.
- Removed the label above the website headline and the system requirements from the install blocks. Each agent has copyable npx and curl commands. Only the latest copy shows a checkmark. The shorter curl URL serves the installer from GitHub Pages.
- Added a standalone BBQ package for macOS and Linux. Update with `bbq update`, choose when to check with `bbq updates` and return to the previous standalone release with `bbq rollback`. Saved interviews stay in place.
- Shared the interview engine and panel with an experimental browser resource for hosts that support tools inside the panel.
- Clarified what BBQ does in search results and link previews. Added structured project data, a sitemap and setup instructions that work without JavaScript. The demos load as you approach them, and their standalone panel stays out of search results.
- Removed the grill from the plugin and skill icons and extended the pixel flame to a stepped base. GitHub Pages uses the flame on a transparent background as its favicon.
- Added a GitHub Pages site with scripted interviews for storytellers, developers, lawyers and designers. Persona tabs follow the gallery even when a swipe interrupts navigation. Edit the examples in `site/demos.yml`.
- The site now highlights how BBQ prepares follow-ups, with a new headline, illustrated examples and a FAQ on privacy, setup and licensing. Demos have more space and a wider fade. Simplified the menu and `grill-me` preview, and added a checkmark after copying an install command.
- Added a Pitmaster demo and six examples from the BBQ panel, including saved interviews and decision records. Spaced out the menu and smoothed the FAQ and copy transitions.
- Left-aligned the intro and moved installation above the demos. Reworked the five interviews and their summaries, animated both tab selectors and added previews to external links. Clarified feature descriptions and spaced the menu dividers.
- Alternated images and text across seven feature rows, including how BBQ reconsiders prepared questions. Inset each heading and aligned the text toward its image. Split the site menu, smoothed demo loading and aligned the review fades with the panel dividers.
- Enlarged the introduction and let it wrap naturally within the same column as the headline and installation steps. All five demos now reconsider follow-ups when you type, skip or edit an answer and keep earlier decisions that still apply.

## 0.14.0

- A new closing card offers **Wrap up** to review your decisions or **Keep going** to open a chat with three follow-ups on the current topic. You can also type your own.
- Added a GitHub repository description highlighting BBQ’s uninterrupted interview flow and its roots in Matt Pocock’s `grilling` skill.

## 0.13.0

- Both interview modes prefer “Yes”, “No” or “Depends” up front, with any condition stated right away. Agents can choose other wording when it reads better.
- The answer button mirrors an opening **Yes** or **No** and stays **Accept** for **Depends** or any other wording. It always saves the full recommendation.
- Agents can select a panel language when starting or resuming an interview. BBQ remembers the choice and discovers available languages from JSON and YAML locale files.
- The README screenshots show the **Yes**, **No** and **Accept** buttons in one interview, plus an example in Danish.

## 0.12.2

- On phones, each question starts just below the header. Questions slide sideways as you move between them, while answer choices and the reply field stay at the bottom. With reduced motion enabled, questions crossfade in place.
- The README now shows the same invitation decision on desktop and mobile, including the discussion and the next question.

## 0.12.1

- Both interview modes now ask the agent to check that each recommendation answers just the question on its card, including prepared follow-ups.
- Agents now record changes as they work and include the accumulated entries in the GitHub release notes when publishing a new version.

## 0.12.0

### Interviews

- Phones show only the current question, even with the keyboard closed. Use **Previous** or **History** to revisit an answer. Desktop panels keep the neighboring cards.
- **Yes** is now **Accept** and sits to the right of **Other**. It saves the recommendation exactly as written, even when the recommendation starts with “No.”
- The answer field expands on the first tap. Replies and focused choices stay in view as the phone keyboard opens or moves.
- In a development checkout, refresh the browser after rebuilding the panel to see the changes on the same private link.

### Updates

- Before a new interview, your agent offers a choice when a newer stable version is available. You can update or continue on your current version. Resuming a saved interview shows an update notice without pausing.
- The new read-only `get_release_check` command returns the running version and release URL through MCP or the CLI without creating a session or opening the interview database.

## 0.10.0

- Your agent checks for updates once when you start or resume an interview. The local background updater and its cache were removed.
- GitHub Actions checks the bundled skills daily at noon Copenhagen time.

## 0.9.0

- BBQ bundles Matt Pocock’s original `grilling` and `domain-modeling` instructions privately, so offline setup includes both.
- Changes to the bundled skills trigger a patch release after the Chromium and WebKit tests pass.

## 0.8.0

- Both skills, the panel and the local MCP server share one installation across harnesses.
- Setup and updates support verified GitHub releases and offline archives. Saved interviews stay separate from the installation.
