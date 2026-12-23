import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import worker from "../src/index.js";
import editorTemplate from "../src/templates/editor.js";
import { promptForEditor, stripPromptComment } from "../src/prompt.js";
import { fixtureEnv } from "./fixtures.mjs";

const article = "---\ntitle: Sample\nslug: sample\n---\n\nArticle text.";
const guidance = "Use public sources.";
const boundary = "ARTICLE ABOVE: edit the text above this line.";

test("the ASCII boundary remains inside the removable prompt comment", () => {
  const decorated = promptForEditor(article, guidance);
  assert.ok(decorated.startsWith(article + "\n\n<!-- INDEXMOD ADMIN PROMPT\n"));
  assert.match(decorated, /ARTICLE ABOVE:[^\n]*\n[^\n]*AI PROMPT BELOW:/);
  assert.ok(decorated.endsWith(guidance + "\n-->\n"));
  assert.equal(stripPromptComment(decorated), article);
  assert.equal(promptForEditor(decorated, guidance), decorated);
  assert.equal(stripPromptComment(article + "\n<!-- INDEXMOD PROMPT\nLegacy\n-->"), article);
  const html = editorTemplate({ slug: "sample", content: decorated });
  const context = runInNewContext(
    html.match(/<script>([\s\S]+?)<\/script>/)[1] + "\nstripPromptComment"
  );
  assert.equal(context(decorated), article);
});

test("new and existing article editors show the boundary, but a saved article does not", async () => {
  const env = fixtureEnv();
  const request = (path, options) => worker.fetch(new Request("https://indexmod.press" + path, options), env);
  for (const path of ["/new", "/edit/sample"]) {
    const response = await request(path);
    assert.equal(response.status, 200);
    const editor = await response.text();
    assert.match(editor, /<textarea id="md">[\s\S]*?&lt;!-- INDEXMOD ADMIN PROMPT/);
    assert.ok(editor.includes(boundary));
    assert.ok(editor.includes("AI PROMPT BELOW: leave this block unchanged."));
  }
  const response = await request("/_save", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slug: "sample", originalSlug: "sample", content: promptForEditor(article, guidance) })
  });
  assert.equal(response.status, 200);
  assert.equal(env.PAGES.files.get("sample.md").trimEnd(), article);
  assert.doesNotMatch(await (await request("/sample")).text(), /ARTICLE ABOVE|AI PROMPT BELOW/);
});
