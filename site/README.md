# BBQ on GitHub Pages

The [site](https://schonert.github.io/bbq-skill/) hosts the bundled BBQ panel in a sandboxed frame for each persona. A small [browser host](demo.js) supplies scripted answers to the panel’s tool calls. Each frame keeps its own progress until you restart it or reload the page. No agent, model, database or API key is involved.

## Edit a demo

Edit [demos.yml](demos.yml). Each list entry creates a tab and panel in order. Copy an existing persona or start with this example.

```yaml
- persona: Host
  title: The first supper
  questions:
    - question: Should the first supper be a potluck?
      recommendation: Yes. Ask each household to bring one dish.
      why: The host gets to sit down and eat with everyone else.
      otherwise:
        question: Who should cook?
        recommendation: Ask two neighbors to share the kitchen.
    - question: How do we avoid six desserts?
      recommendation: Let people sign up for a course.
    - question: When should we meet?
      choices: [Friday, Saturday, Sunday]
  more:
    - question: Who handles cleanup?
      recommendation: Ask two volunteers before dinner starts.
```

- Give each persona a unique name. Use one to six questions with a recommendation and optional context and reasoning (`context` and `why`), or a question with one to three `choices`.
- On a recommendation, `otherwise` replaces the **next** question after a skip or typed answer. Both paths rejoin after that question. Editing an answer replays later questions.
- Add one to three extra recommendation questions under `more`. **Keep going** offers the remaining ones. **Wrap up** shows the answers, skipped questions and any requested edits. The script records typed answers verbatim.

## Preview and test

From the repository root, run `npm ci` once. Rebuild after edits with `npm run site`. The build validates the YAML and writes only the public files to `site/dist/`. To preview, serve that directory with a static server on localhost, for example `python3 -m http.server 8000 --bind 127.0.0.1 --directory site/dist`.

```sh
npx playwright install chromium webkit
node --test site/test.mjs
BBQ_BROWSER=webkit node --test site/test.mjs
```

The [Pages workflow](../.github/workflows/pages.yml) runs both browser checks before deploying changes from `main`. Publishing the site does not require a BBQ version tag.

## Refresh the feature images

The six previews come from the real panel in light and dark mode. After changing the panel or the Pitmaster example, run `npm run bundle`, then `node site/capture.mjs` with Playwright Chromium installed. Review both `site/features-*.png` files and run `npm run site` to preview them. The screenshots ship with the site so a regular build can run without a browser.
