import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import render from "../src/templates/admin-agent-gateway.js";

function element(tag) {
  return {
    tag, children: [], listeners: {}, open: false, hidden: true,
    get childElementCount() { return this.children.length; },
    appendChild(n) { this.children.push(n); },
    replaceChildren() { this.children = []; },
    addEventListener(name, fn) { this.listeners[name] = fn; }
  };
}

async function browser(states) {
  const view = render([]);
  const rows = states.map(status => ({
    id: "proposal_" + status, operation: "edit", slug: "kazakhstan-fashion-week", status,
    error: status === "conflict" ? "current_revision_changed" : null, markdown: "Proposed text"
  }));
  const nodes = {}, calls = [];
  const get = id => nodes[id] ??= element(id);
  runInNewContext(view.match(/<script>([\s\S]+?)<\/script>/)[1], {
    document: { getElementById: get, createElement: element },
    fetch: async (path, opts) => {
      calls.push({path, opts});
      const p = rows.find(row => path.endsWith("/" + row.id));
      return Response.json(p ? {proposal: p} : {proposals: rows});
    }
  });
  await new Promise(resolve => setImmediate(resolve));
  return { view, get, calls };
}

test("unapplied edits are collapsed and only offer the current article, not the editor or a write", async () => {
  const { view, get, calls } = await browser(["conflict", "rejected", "sandbox", "sync_needed", "approved"]);
  assert.match(view, /<details[^>]+id="agent-archive" hidden>/);
  assert.doesNotMatch(view, /Не завершено или отклонено/);
  assert.equal(get("agent-archive").hidden, false);
  assert.equal(get("agent-archive").open, false);
  assert.equal(get("agent-archive-label").textContent, "Архив предложений (2)");
  const [unapplied, rejected] = get("agent-review-archive").children;
  assert.match(unapplied.children[0].textContent, /Не применено$/);
  assert.match(rejected.children[0].textContent, /Отклонено$/);
  assert.equal(get("agent-publication-checks").hidden, false);
  assert.equal(get("agent-review-check").childElementCount, 1);
  assert.equal(get("agent-review-published").childElementCount, 1);
  assert.equal(calls.length, 1);
  unapplied.open = true;
  await unapplied.listeners.toggle();
  const content = unapplied.children[1].children;
  assert.ok(content.some(n => n.textContent.startsWith("Ничего делать не нужно.")));
  assert.equal(content.find(n => n.tag === "a").href, "/kazakhstan-fashion-week");
  assert.equal(content.find(n => n.tag === "pre").textContent, "Proposed text");
  assert.ok(!content.some(n => n.tag === "button"));
  const [active] = get("agent-review-sandbox").children;
  active.open = true;
  await active.listeners.toggle();
  assert.deepEqual(active.children[1].children.filter(n => n.tag === "button").map(n => n.textContent), ["Одобрить и опубликовать", "Отклонить"]);
  assert.ok(calls.every(call => !call.opts));
});

test("empty archive and technical checks don't take up space", async () => {
  const { get } = await browser(["approved"]);
  assert.equal(get("agent-archive").hidden, true);
  assert.equal(get("agent-publication-checks").hidden, true);
});

test("the archive is served inside the existing authenticated admin page", async () => {
  const {default: worker} = await import("../src/index.js");
  const {fixtureEnv} = await import("./fixtures.mjs");
  const env = {...fixtureEnv(), ADMIN_PASSWORD: "test-password"};
  const url = "https://indexmod.press/admin/agents";
  assert.equal((await worker.fetch(new Request(url), env, {})).status, 401);
  const response = await worker.fetch(new Request(url, {
    headers: {authorization: "Basic " + btoa("admin:test-password")}
  }), env, {});
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<details[^>]+id="agent-archive" hidden>/);
});
