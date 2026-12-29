# BBQ on GitHub Pages

The [site](https://schonert.github.io/bbq-skill/) opens with three scripted interviews. Product follows a checkout decision into the next chat. Engineering turns a payment pilot into a plan. Design works through a shared inbox.

Each demo runs the bundled BBQ panel in a sandboxed frame. A small [browser host](demo.js) passes replies to a [scripted interviewer](interview.js). Each frame loads when its slide comes into view and keeps its progress in memory until you restart it or reload the page. No answers go to a server or model.

## Edit a demo

Edit [demos.yml](demos.yml). Each list entry creates a tab and panel in order. Copy an existing persona or start with this example.

```yaml
- persona: Host
  title: The first supper
  hint: Can we eat outside?
  questions:
    - question: Should the first supper be a potluck?
      label: Menu
      recommendation: Ask each household to bring one dish.
      why: The host gets to sit down and eat with everyone else.
      tradeoff: A potluck shares the work. Cooking together gives everyone a say in the menu.
      options: [Plan a potluck, Cook together]
      agree: [bring a dish, one dish each]
      disagree: [share the kitchen, make dinner together]
      otherwise:
        question: Who should cook?
        recommendation: Ask two neighbors to share the kitchen.
    - question: How do we avoid six desserts?
      recommendation: Let people sign up for a course.
    - question: When should we meet?
      choices: [Friday, Saturday, Sunday]
  more:
    - question: Who handles cleanup?
      match: [cleanup, dishes, washing up]
      recommendation: Ask two volunteers before dinner starts.
  detours:
    - question: Where can everyone sit outside?
      match: [outside, garden, outdoors]
      recommendation: Put two tables together under the oak tree.
```

- Give each persona a unique name. Use one to six questions with a recommendation and optional context and reasoning (`context` and `why`), or a question with one to three `choices`. Keep question text unique within a persona so edits can preserve unrelated decisions.
- Add a short `label` to give the decision a heading in the review. The original question heads unlabeled decisions and custom answers. Write recommendations that make sense on their own.
- Add one to three extra recommendation questions under `more`. **Keep going** offers the ones the visitor hasn’t covered yet. **Wrap up** groups decisions, open questions and requested changes.

### Respond to typed answers

- Use `hint` for one example reply to show below the demo. Try it in **Other** to check the resulting question.
- Write two short `options` for discussions. The first accepts the recommendation and the second takes another direction. Add common ways to express those decisions under `agree` and `disagree`. A question like *Why?* opens a discussion with the `tradeoff` or `why`. For an unfamiliar answer, visitors can choose a direction or keep their own wording.
- Use `otherwise` when the second option changes the **next** question. Skipping the first decision leaves both dependent questions out. An edit replaces only the answers that no longer fit.
- Add `match` phrases to an independent question, a `more` topic or a new entry under `detours`. Mentioning the topic brings it forward once, then the interview resumes. A single reply can also settle a decision and raise a new topic. The [matcher](replies.js) looks for whole phrases and ignores capitalization and punctuation.
- Use `after` on a question to tailor its context to an earlier decision. Map the earlier question’s label to the new sentence. If several labels match, the latest accepted suggestion wins.
- For a larger change, list the main question labels under `replaces` on a topic. For example, switching to email receipts drops the question about the receipt page. Use `adapt: alert` to take the wait before a support alert from the reply.

### Show how a decision affects the next chat

The Product demo uses `nextChat` to show a product setup review. **Confirm setup** shows a second request (`prompt`) and a sample response based on the first decision. Write responses for accepting the suggestion (`agree`), taking the other direction (`disagree`) and leaving it unresolved (`open`). The demo uses the latest answer, including corrections made in History. It never writes files.

### Preview a plan

The Engineering demo uses the panel’s `bbq-a-plan-document` mode. Give a demo a `plan` with a relative Markdown `path`, an `intro` including the title, and a `rollout` with final checks. **Wrap up** shows the proposed file. Confirmation stays in the browser.

Give each question a `label` and a Markdown `step` for the recommended answer. Use `alternateStep` for a second direction and `exclusion: true` for an explicit “No” recommendation. Skips stay open. Set `open` on an extra topic if a plan needs to flag it even before the visitor asks. The demo rebuilds the decisions and steps in script order after every change.

## Preview and test

From the repository root, run `npm ci` once. Rebuild after edits with `npm run site`. The build validates the YAML and writes only the public files to `site/dist/`. To preview, serve that directory with a static server on localhost, for example `python3 -m http.server 8000 --bind 127.0.0.1 --directory site/dist`.

```sh
npx playwright install chromium webkit
node --test site/test.mjs
BBQ_BROWSER=webkit node --test site/test.mjs
```

The [Pages workflow](../.github/workflows/pages.yml) runs both browser checks before deploying changes from `main`. Publishing the site does not require a BBQ version tag.

The build inlines the two minified stylesheets and renders the demo tabs in HTML so the gallery stays in place while JavaScript loads. The page preloads the cover for the selected theme. The screenshots load as either feature section approaches the viewport.

## Search indexing

The [sitemap](https://schonert.github.io/bbq-skill/sitemap.xml) lists the landing page. The build marks the standalone demo frame `noindex` because it needs the page to run. When changing the public URL, update [index.html](index.html) and [sitemap.xml](sitemap.xml) together.

GitHub Pages serves this project under `/bbq-skill/`. Google [checks for robots.txt at the host root](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec#file-location-and-range-of-validity), so a file inside this project would have no effect. You can [submit the sitemap in Search Console](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap#addsitemap).

## Refresh the feature images

The demo and feature cards use the README illustration. The two WebP backgrounds in this directory match the day and night covers in `docs/`. Keep the background on the card and the transparent panel screenshot on its own layer. The `BBQ.md` table is interactive and lives in [index.html](index.html).

The previews come from the real panel in light and dark mode. Each image shows changes to principles and goals, a plan review, four interview details and two closer views of the reviews for narrow screens. After changing the panel or examples, run `npm run bundle`, then `node site/capture.mjs` with Playwright Chromium and the `vips` command from libvips installed. Review both lossless `site/features-*.webp` files and run `npm run site` to preview them. The screenshots ship with the site, so regular builds need neither Chromium nor libvips.
