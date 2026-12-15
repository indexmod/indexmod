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

function articleBrowser({ deny = false } = {}) {
  const view = renderArticle({title:"Sample",slug:"афиша-2026",html:"<p>Text</p>"});
  const task = { value: view.match(/<textarea[^>]*>([\s\S]+?)<\/textarea>/)[1], focus() {}, select() { this.selected = true; } };
  const button = { addEventListener(name, fn) { this[name] = fn; } };
  const status = { textContent: "" };
  const fallback = { hidden: true };
  const records = [];
  let clipboard;
  runInNewContext(view.match(/<script>([\s\S]+?)<\/script>/)[1],{
    document: { getElementById: id => ({ "article-task": task, "article-task-copy": button, "article-task-status": status, "article-task-fallback": fallback })[id] },
    window: { IndexmodAgentGateway: { record: stage => records.push(stage) } },
    navigator: { clipboard: { async writeText(value) { if (deny) throw Error("not available"); clipboard = value; } } }
  });
  return { view, task, button, status, fallback, records, copied: () => clipboard };
}

test("article shows one manual edit and copies one scoped task directly", async () => {
  const b = articleBrowser();
  assert.equal((b.view.match(/data-contribution-edit/g) || []).length, 1);
  assert.match(b.view, /<\/h1>[\s\S]+?Edit it yourself[\s\S]+?Copy a task for your assistant/);
  assert.doesNotMatch(b.view, />Agent API</);
  assert.doesNotMatch(renderArticle({slug:"../admin"}), /class="article-actions/);
  assert.doesNotMatch(renderArticle({slug:"free-subdomain"}), /class="article-actions/);
  assert.equal(b.copied(), undefined);
  await b.button.click();
  assert.ok(b.copied().includes("https://indexmod.press/" + encodeURIComponent("афиша-2026")));
  assert.match(b.copied(), /I am asking you to publish that one change/);
  assert.match(b.status.textContent, /Send it to your assistant to publish one verified edit and get the live link/);
  assert.deepEqual(b.records, ["delegation_copied"]);
});

test("article clipboard denial reveals a selectable task without claiming copy", async () => {
  const b = articleBrowser({deny:true});
  await b.button.click();
  assert.equal(b.fallback.hidden, false);
  assert.equal(b.fallback.open, true);
  assert.equal(b.task.selected, true);
  assert.equal(b.copied(), undefined);
  assert.match(b.status.textContent, /^Copy the task below/);
  assert.deepEqual(b.records, []);
});

test("article handoff authorizes one verified edit; notes stay local and copy is explicit", async () => {
  const b = portalBrowser("#article=афиша-2026", "Default brief");
  const encoded = encodeURIComponent("афиша-2026");
  assert.equal(b.heading.textContent, "Delegate an article edit");
  assert.equal(b.elements("dyw-editor").href, "/edit/" + encoded);
  assert.ok(b.elements("dyw-brief").value.includes("https://indexmod.press/api/agents/v1/articles/" + encoded));
  assert.match(b.elements("dyw-brief").value, /I am asking you to publish that one verified change/);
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
