# BBQ changelog

## Unreleased

## 0.24.0

- [Planning interviews](docs/plans/technical-planning.md) adapt to six kinds of plans. Technical interviews work through names, namespaces and code examples while you can still change the decision.
- Choose which project rule files BBQ may maintain during setup or review. Approve changes separately for each file, including Cursor and Claude rules and `AGENTS.md`.
- During longer waits, the agent can replace **Thinking** with a short update such as **Reading checkout tests**. Updates appear in place and stay out of your answer history.
- Resume commands now appear in their own code blocks in chat and in the panel. You can also copy the command from the paused interview notice.
- **Welcome to BBQ** explains how to save team decisions for future chats. Extra space separates the steps from **Start setup** and **Set up later**.
- **Confirm setup** asks the host to close the panel right away. If the tab stays open, it shows a confirmation while your original request continues in chat.
- [Choose which guidance changes to save](docs/plans/select-guidance-changes.md) under each decision or finding in the final review. Hover or focus to reveal a checkbox. Unchecked cards keep their background in grayscale at 35% opacity. Resume after **Save guidance and stop** to review the remaining changes alongside the saved ones.
- Added A2A scenarios for all six planning modes and for checking whether a new conversation uses a saved project rule.

## 0.23.0

- **Stop** shows what BBQ has autosaved. Choose **Wrap up** to review your answers early, **Continue later** to keep your place and copy a resume command, or **Stop and discard** to delete the interview after confirmation. Files already written stay in place.
- The final review shows each unchanged glossary term once above its old and new definitions. Hover or tap a guidance icon to see its tooltip without highlighting the icon.
- Before the first question, BBQ reads your glossary and checks relevant docs, decisions, code and tests, even without setup. It refreshes that research when you resume.
- Setup creates `GLOSSARY.md` when you confirm and can point `AGENTS.md` or `CLAUDE.md` to it. Plain BBQ, plan and docs interviews now review principles, goals and definitions after each round. Use **Show guidance changes** to check them before confirming or **Save guidance and stop** to save them without approving a plan.
- The website now shows how BBQ reviews a change to the guest checkout principle and a new checkout goal.
- Agents can let you add your own checklist items. Type directly in the new row and press **Enter** to add another. The compact add button stays below the list, and the **X** on the right removes a row you added.
- On recommendations with both **Yes** and **No**, press **Enter** for **Yes** or **Backspace** for **No**. Setup shows the text proposed for `AGENTS.md` or `CLAUDE.md` in a code block in the question, answer history and review.

## 0.22.1

- On phones, principle and goal cards take up less space so you can see more changes at once. The compass and target still have 44px tap areas.

## 0.22.0

- Before confirming setup, a plan or a docs interview, turn on **Show principles and goals** to see changes under each decision. New wording appears below the previous wording. Hover over or tap the compass or target to identify a principle or goal.
- BBQ can remove a specific principle or goal when the team retires it. The review shows the exact passage crossed out.
- Updated the website for product and engineering teams. Try a checkout decision across two chats, plan a payment rollout or design a shared inbox. The demos span the screen on phones and use the README’s day and night artwork.
- The website credits Matt Pocock and Lauren Tan. The FAQ explains which skills BBQ bundles and how Lauren’s three skills inspired the questions in Setup and Review.
- Updated search and link previews for Codex and Claude Code. The website loads smaller images, keeps the gallery in place and starts each demo when it comes into view.
- Credited Matt Pocock and Lauren Tan in the README and listed how each of Lauren’s three skills shaped BBQ Setup and BBQ Review.
- Refreshed the light and dark README covers and all seven screenshots to show the reply controls at the bottom of the panel.

## 0.21.0

- `BBQ.md` now lists sources, audiences and edit permissions in one Markdown table. Older maps still work and convert when BBQ saves a change to the map.
- BBQ now writes principles and goals as ordinary Markdown. It updates matching passages in place and removes old tracking comments when it saves a change to that file.
- After you correct an answer, BBQ can keep later decisions that still apply and prepare the revised guidance without asking another question.
- Interviewers check whose observations support a claim and explain what to protect alongside the recommended measure.
- The internal `$a2a` skill and `a2a` agent evaluate interviews and saved work across sessions. Run the scripted UI tests with `npm run test:e2e`.
- Added resumable workshop interviews to test which decisions BBQ remembers. Check permanent rules, one-off exceptions, skipped suggestions and corrections before and after saving.
- A2A now uses a private MCP client to submit answers and wait for the next question without launching a browser. It records proposals and files before each submission and after delivery for the coordinator to review.
- The mobile discussion test waits for the embedded panel to finish resizing before checking the reply field.

## 0.20.0

- Added `bbq-setup` and `bbq-review` to the skill picker. Review shows the project's current principles, goals and files even when nothing has changed.
- Moved the reply controls to the bottom of the panel and website demos with 8px of padding. The navigation row sits 16px from either edge, with more space between the controls and the content above. Chat suggestions stay with the recommendation.

## 0.19.0

- Added product setup in chat with `$bbq setup`. Review the team’s principles, goals and evidence, choose which files BBQ manages and optionally point other agents to shared guidance.
- Plan and docs interviews can save principles and goals after confirmation or when stopping early. Press **Stop** twice in the same spot, or check **Save principles and goals** and press **Save and stop**. The button grows to fit on desktop and fills the popover on mobile. Stop stays in place after typing on short screens. Copy the resume command to continue later. Ordinary interviews stay read-only.
- Added optional No and Yes buttons for simple permissions and enlarged recommendation text. Setup asks whether to share goals and principles with other agents, keep them in BBQ or skip tracking them. It then returns to the original request or closes without repeating the review.
- Removed decorative separators and small labels above headings and recommendations. New entries in `BBQ.md` use plain sentences. Existing entries still work.

## 0.18.0

- Added a universal macOS download for Apple Silicon and Intel Macs. Setup installs the matching native executable, and curl, npx and updates keep using smaller downloads.
- Mac builds now run on Ubuntu so releases can publish without waiting for a Mac runner. Native Mac tests are available separately in GitHub Actions.

## 0.17.0

- Added `bbq-a-plan-document` to turn a BBQ interview into a Markdown plan. The interview tracks explicit exclusions as you answer. The Decisions section gives each confirmed choice, exclusion and open question its own single-line bullet for easier version review.
- Pass an existing plan to `bbq-a-plan-document` to discuss changes and review specific edits before updating the same file. Unchanged decisions stay intact. BBQ refuses to overwrite intervening edits.
- Made plan changes easier to scan with stronger red and green backgrounds, line counts and highlights on changed words. Diff snippets use the same colors.
- The panel now displays code blocks, inline code, lists and comparison tables. You can combine checklist options with a note and type or paste code directly into the regular reply field.
- Borderless code blocks use offline syntax highlighting on a lighter surface in light mode and a darker one in dark mode. Language labels stay hidden. Agents can identify files with a filename comment inside the example.
- Slightly reduced panel text sizes while keeping buttons and inputs at their previous sizes. Fixed a WebKit scroll jump when a reply grows to several lines.
- Moved Developer just after Pitmaster on the website. Try `bbq-a-plan-document` with a new payment gateway and see how your answers shape the plan, code examples and tests.
- Made the website demos slightly taller and aligned the rounded corners of the frame and interview card on phones.
- Moved the browser prototype to a separate branch. Releases now include only the local packages, installer and checksums.

## 0.16.0

- Both skills now follow personal and project `BBQ.md` instructions when starting or resuming an interview. Project instructions take priority over personal defaults, and your answers take priority over both.

## 0.15.1

- Fixed how BBQ finds custom installations and refreshes the Codex plugin when a directory is a symlink, including on macOS.
- Removed the label above the website headline and the system requirements from the install blocks. Each agent has copyable npx and curl commands. Only the latest copy shows a checkmark. The shorter curl URL serves the installer from GitHub Pages.
- Added a standalone BBQ package for macOS and Linux. Update with `bbq update`, choose when to check with `bbq updates` and return to the previous standalone release with `bbq rollback`. Saved interviews stay in place.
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
