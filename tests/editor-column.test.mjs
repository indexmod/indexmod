import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker from "../src/index.js";
import { fixtureEnv } from "./fixtures.mjs";
const origin = "https://indexmod.press";
const ctx = { waitUntil() {} };
const request = (path, options) => worker.fetch(new Request(origin + path, options), fixtureEnv(), ctx);

test("editorial letter has the public profile and portrait, separate from the catalogue", async () => {
  const page = await request("/editor");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("X-Robots-Tag"), /noindex/);
  const html = await page.text();
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<h1 id="editor-column-title">From the Editor<\/h1>/);
  assert.match(html, /Andrei Deinichenko · Editor-in-Chief/);
  assert.match(html, /src="\/assets\/editor-portrait-stage\.jpg"/);
  assert.match(html, /href="mailto:indexmod\.press@outlook\.com"/);
  assert.match(html, /rel="canonical" href="https:\/\/indexmod\.press\/editor"/);
  const image = await readFile(new URL("../campaign-public/assets/editor-portrait-stage.jpg", import.meta.url));
  assert.equal(image.readUInt16BE(0), 0xffd8);
  assert.equal((await request("/editor", {method:"HEAD"})).body, null);
  const redirected = await request("/editor/");
  assert.equal(redirected.status, 301);
  assert.equal(redirected.headers.get("Location"), origin + "/editor");
  const save = await request("/_save", {method:"POST", body:JSON.stringify({slug:"editor",content:"---\ntitle: Editor\nslug: editor\n---\n\nNot a catalogue entry."})});
  assert.equal(save.status, 409);
});

test("site footer links to the column immediately after the Open Call", async () => {
  for (const path of ["/", "/sample", "/editor"]) {
    const html = await (await request(path)).text();
    assert.match(html, /href="\/free-subdomain"[^>]*>Open Call Free subdomain 2027<\/a>\s*<a href="\/editor"/);
  }
  assert.doesNotMatch(await (await request("/sitemap.xml")).text(), /<loc>https:\/\/indexmod\.press\/editor<\/loc>/);
});
