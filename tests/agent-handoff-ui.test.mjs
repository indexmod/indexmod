import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import renderArticle from "../src/templates/article.js";
import renderPortal from "../src/templates/document-your-work.js";

function portalBrowser(hash, defaultBrief) {
  function element(value = "") {
    return {
      listeners: {}, value, hidden: true, textContent: "",
      addEventListener(name, fn) { this.listeners[name] = fn; },
      removeAttribute(name) { delete this[name]; },
      focus() {}, select() { this.selected = true; }
    };
  }
  const ids = {};
  const elements = id => ids[id] ??= element(id === "dyw-brief" ? defaultBrief : "");
  const heading = element();
  const windowListeners = {};
  const records = [];
  let clipboard = null;
  const window = {
    addEventListener(name, fn) { windowListeners[name] = fn; },
    IndexmodAgentGateway: { record(name) { records.push(name); } }
  };
  const doc = { getElementById: elements, querySelector: () => heading, execCommand: () => false };
  const location = { hash };
  const navigator = {clipboard:{ async writeText(value) { clipboard = value; } }};
  const script = renderPortal().match(/<script>([\s\S]+?)<\/script>/)[1];
  runInNewContext(script, { document:doc, window, location, navigator, URLSearchParams, encodeURIComponent });
  return { elements, heading, records, location, navigator, windowListeners, copied:() => clipboard };
}

test("article links offer a fixed, same-origin gateway handoff and service description", () => {
  const view = renderArticle({title:"Sample",slug:"афиша-2026",html:"<p>Text</p>"});
  assert.ok(view.includes("/document-your-work#article=" + encodeURIComponent("афиша-2026")));
  assert.match(view, /rel="service-desc" href="\/.well-known\/indexmod-agent.json"/);
  assert.doesNotMatch(renderArticle({slug:"../admin"}), /class="contribution-note agent-handoff"/);
  assert.doesNotMatch(renderArticle({slug:"free-subdomain"}), /class="contribution-note agent-handoff"/);
});

test("article handoff passes one approved edit only; notes stay local and copy is explicit", async () => {
  const b = portalBrowser("#article=афиша-2026", "Default brief");
  const encoded = encodeURIComponent("афиша-2026");
  assert.equal(b.heading.textContent, "Delegate an article edit");
  assert.equal(b.elements("dyw-editor").href, "/edit/" + encoded);
  assert.ok(b.elements("dyw-brief").value.includes("https://indexmod.press/api/agents/v1/articles/" + encoded));
  assert.match(b.elements("dyw-brief").value, /Submit a single proposal only after I explicitly approve/);
  assert.equal(b.copied(), null);
  const note = b.elements("dyw-guidance");
  note.value = "<script>private local example</script>";
  note.listeners.input();
  assert.ok(b.elements("dyw-brief").value.includes(note.value));
  assert.deepEqual(b.records, []);
  b.windowListeners.DOMContentLoaded();
  await b.elements("dyw-copy").listeners.click();
  assert.match(b.copied(), /My focus for this task/);
  assert.deepEqual(b.records, ["portal_visit", "delegation_copied"]);
});

test("campaign keeps the existing editor; untrusted fragments do not become links", async () => {
  const b = portalBrowser("#article=" + encodeURIComponent("//example.invalid/x"), "Default brief");
  assert.equal(b.heading.textContent, "Document Your Work");
  assert.equal(b.elements("dyw-editor").href, "/new");
  assert.equal(b.elements("dyw-article").href, undefined);
  assert.equal(b.elements("dyw-brief").value, "Default brief");
  b.navigator.clipboard.writeText = async () => { throw Error("not available"); };
  await b.elements("dyw-copy").listeners.click();
  assert.equal(b.elements("dyw-brief").selected,true);
  assert.deepEqual(b.records, []);
  assert.match(renderPortal(), /href="\/api\/agents\/v1\/tasks"/);
  assert.match(renderPortal(), /href="\/mcp"/);
});
