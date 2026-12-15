import {test} from "node:test";
import assert from "node:assert/strict";
import {
  AgentProposals, PROPOSAL_LIMITS, articleRevision, validateAgentProposal, readAgentProposalBody,
  submitAgentProposal, listAgentProposals, getAgentProposal, reviewAgentProposal, putAgentMarkdown,
  preparePublishedAgentMarkdown
} from "../src/agent-proposals.js";

const origin = "https://indexmod.press";
const uuid = "12345678-9abc-4def-9123-456789abcdef";
const doc = (body="New research with a source [1](#citation-1).", slug="sample") =>
  `---\ntitle: "Example"\nslug: ${slug}\ncreated: 2020-01-02\nupdated: 2025-03-04\n---\n\n${body}\n\n## Citations\n\n<a id="citation-1"></a>\n**[1]** [Source](https://example.org/article)\n`;
const edit = (overrides = {}) => ({operation:"edit",slug:"sample",baseRevision:"sha256:" + "a".repeat(64),markdown:doc(),summary:"Add sourced finding",...overrides});
const create = (overrides = {}) => ({...edit(),operation:"create",baseRevision:null,...overrides});
const request = (path, body, options = {}) => new Request(origin + path,{method:"POST",
  ...(body == null ? {} : {body:JSON.stringify(body)}),headers:{"Content-Type":"application/json",Origin:origin,...options}});

test("proposal validation: slug, fixed limits, no active markup, and attribution stays optional", () => {
  assert.equal(validateAgentProposal(edit()).slug,"sample");
  for (const bad of [
    edit({slug:"new"}), edit({slug:"sachkov-mikhail"}), edit({baseRevision:null}), edit({force:true}),
    edit({markdown:doc("Edit different page","different")}), edit({markdown:doc("Hi <img src=x onerror=alert(1)>")}),
    edit({markdown:doc("Hi [bad](<javascript:alert(1)>)")}), edit({markdown:doc("Hi [bad](//elsewhere.invalid)")}),
    edit({markdown:doc("Hello").replace("title:",'image: https://example.org/f.png)\ntitle:')}),
    edit({markdown:doc("x".repeat(PROPOSAL_LIMITS.markdownBytes))}),
    edit({attribution:{onBehalfOf:"guest@example.org"}}),
    edit({markdown:doc().replace("title:", "draft: true\ntitle:")}),
    create({baseRevision:"sha256:" + "a".repeat(64)})
  ]) assert.throws(() => validateAgentProposal(bad));
  assert.deepEqual(validateAgentProposal(edit({attribution:{assistant:"Editorial assistant"}})).attribution,
    {assistant:"Editorial assistant"});
  assert.equal(validateAgentProposal(create()).baseRevision,null);
  assert.notEqual(validateAgentProposal(edit()).markdown, "");
});

test("bounded streamed body rejects oversized and malformed JSON without calling an article API", async () => {
  const data = await readAgentProposalBody(request("/agent/proposals",edit()));
  assert.equal(data.slug,"sample");
  const huge = new Request(origin + "/agent/proposals",{method:"POST",headers:{"Content-Type":"application/json"},
    body:new ReadableStream({start(controller){controller.enqueue(new Uint8Array(PROPOSAL_LIMITS.jsonBytes+1));controller.close();}}),duplex:"half"});
  await assert.rejects(() => readAgentProposalBody(huge),{code:"body_too_large"});
  const bad = new Request(origin + "/agent/proposals",{method:"POST",headers:{"Content-Type":"application/json"},body:"{"});
  await assert.rejects(() => readAgentProposalBody(bad),{code:"invalid_json"});
});

test("approval preserves existing update history and only publishes attribution if explicitly checked", async () => {
  const history = "\n## Updates Review\n\n<a id=\"update-2\"></a>\n**[2]** 2025-03-04 — Existing entry.\n";
  const old = doc("Old article.")+history;
  const proposal = edit({markdown:doc("Revised article.")+history,baseRevision:await articleRevision(old),
    attribution:{assistant:"Support Assistant",onBehalfOf:"Indexmod author"}});
  const options = {now:Date.UTC(2026,11,15,12)};
  const normal = preparePublishedAgentMarkdown(proposal,old,options);
  assert.match(normal,/updated: 2026-12-15/);
  assert.match(normal,/created: 2020-01-02/);
  assert.ok(normal.includes(history.trim()));
  assert.match(normal,/<a id="update-3"><\/a>/);
  assert.doesNotMatch(normal,/Support Assistant|Indexmod author/);
  const credited = preparePublishedAgentMarkdown(proposal,old,{...options,publishAttribution:true});
  assert.match(credited,/Support Assistant.*Indexmod author/);
  assert.throws(() => preparePublishedAgentMarkdown({...proposal,markdown:doc("Removed history.")},old,options),{code:"history_changed"});
  assert.throws(() => preparePublishedAgentMarkdown({...proposal,markdown:proposal.markdown.replace("created: 2020-01-02","created: 2022-01-02")},old,options),{code:"history_changed"});
  assert.throws(() => preparePublishedAgentMarkdown({...proposal,markdown:old},old,options),{code:"no_change"});
  assert.notEqual(await articleRevision(old),await articleRevision(old.trim()));
});

async function sqliteQueue(t) {
  let sqlite;
  try { sqlite = await import("node:sqlite"); } catch { t.skip("Requires Node SQLite for local queue integration");return null; }
  const db = new sqlite.DatabaseSync(":memory:");
  const sql = { exec(statement,...params) {
    if (!params.length && statement.startsWith("CREATE")) { db.exec(statement);return; }
    const prepared = db.prepare(statement);
    if (statement.startsWith("SELECT")) return {toArray:() => prepared.all(...params)};
    prepared.run(...params);
  }};
  const queue = new AgentProposals({storage:{sql}});
  const env = {AGENT_PROPOSALS:{idFromName:s=>s, get:() => ({fetch:(url,init)=>queue.fetch(new Request(url,init))})}};
  const add = p => submitAgentProposal(request("/agent/proposals",p),env);
  return {env,add,db};
}

test("actual queued submissions are private, deduplicated and bounded by slug/day", async t => {
  const storage = await sqliteQueue(t);
  if (!storage) return;
  const {env,add,db} = storage;
  const one = await add(edit());
  assert.equal(one.status,202);
  const {proposal:first} = await one.json();
  assert.equal(first.status,"pending");
  const invalid = await submitAgentProposal(request("/agent/proposals",edit({markdown:doc("Denied by validator.")})),env,{validate:()=>false});
  assert.equal(invalid.status,400);
  assert.equal((await invalid.json()).error,"canonical_content_invalid");
  assert.doesNotMatch(JSON.stringify(first),/Add sourced|markdown|sample/);
  const duplicate = await (await add(edit({summary:"Same body"}))).json();
  assert.equal(duplicate.proposal.id,first.id);
  assert.equal(duplicate.duplicate,true);
  await add(edit({markdown:doc("Version two.")}));
  await add(edit({markdown:doc("Version three.")}));
  assert.equal((await add(edit({markdown:doc("Version four.")}))).status,429);
  const list = await (await listAgentProposals(env)).json();
  assert.equal(list.proposals.length,3);
  assert.equal(list.proposals[0].markdown,undefined);
  assert.equal((await (await getAgentProposal(env,first.id)).json()).proposal.markdown.includes("New research"),true);
  assert.equal((await submitAgentProposal(request("/agent/proposals",edit(),{Origin:"https://other.invalid"}),env)).status,403);
  for (let i=0;i<PROPOSAL_LIMITS.perDay-3;i++) {
    const slug = "bounded-" + i;
    assert.equal((await add(create({slug,markdown:doc("Facts from the source",slug)}))).status,202);
  }
  assert.equal((await add(create({slug:"past-limit",markdown:doc("Another source","past-limit")}))).status,429);
  db.prepare("UPDATE proposals SET expires_at=1").run();
  assert.equal((await (await listAgentProposals(env)).json()).proposals.length,0);
});

test("moderator approval claims once, checks current Base, passes exact ETag, and distinguishes derived sync failure", async t => {
  const storage = await sqliteQueue(t);
  if (!storage) return;
  const {env,add} = storage;
  const before = doc("Old text.");
  const baseline = await articleRevision(before);
  const p = await (await add(edit({baseRevision:baseline}))).json();
  const id = p.proposal.id;
  const save = [];
  const loadArticle = async () => ({slug:"sample",storageSlug:"sample",etag:"raw-etag",markdown:before});
  const handlers = {id,action:"approve",loadArticle,saveArticle:async args => {save.push(args);return {ok:true,syncNeeded:true};}};
  const wrongOrigin = await reviewAgentProposal(request("/_admin/agent-proposals/"+id,null,{Origin:"https://other.invalid"}),env,handlers);
  assert.equal(wrongOrigin.status,403);
  const replies = await Promise.all([
    reviewAgentProposal(request("/_admin/agent-proposals/"+id),env,handlers),
    reviewAgentProposal(request("/_admin/agent-proposals/"+id),env,handlers)
  ]);
  assert.deepEqual(replies.map(r=>r.status).sort(),[202,409]);
  assert.equal(save.length,1);
  assert.equal(save[0].etag,"raw-etag");
  assert.equal(save[0].previousMarkdown,before);
  assert.match(save[0].markdown,/## Updates Review/);
  const detail = await (await getAgentProposal(env,id)).json();
  assert.equal(detail.proposal.status,"sync_needed");
  assert.equal(detail.proposal.url,"/sample");

  const stale = await (await add(edit({markdown:doc("Separate rewrite.")}))).json();
  const refused = await reviewAgentProposal(request("/_admin/agent-proposals/"+stale.proposal.id),env,{...handlers,id:stale.proposal.id});
  assert.equal(refused.status,409);
  assert.equal(save.length,1);
  const duplicate = await (await add(create())).json();
  const noCreate = await reviewAgentProposal(request("/_admin/agent-proposals/"+duplicate.proposal.id),env,{...handlers,id:duplicate.proposal.id});
  assert.equal(noCreate.status,409);
  assert.equal(save.length,1);
});

test("guarded canonical write uses R2 preconditions and private backup keys", async () => {
  const calls = [];
  const env = {PAGES:{ async put(key,value,options) { calls.push([key,value,options]);return key === "sample.md" ? null : {key}; } }};
  assert.equal(await putAgentMarkdown(env,{slug:"sample",markdown:doc(),etag:"before",operation:"edit",proposalId:uuid,previousMarkdown:"old content"}),false);
  assert.match(calls[0][0],/^_agent-private\/revisions\/[^/]+\.json$/);
  assert.notEqual(calls[0][0].slice(-3),".md");
  assert.equal(JSON.parse(calls[0][1]).markdown,"old content");
  assert.equal(calls[0][2].onlyIf.get("If-None-Match"),"*");
  assert.deepEqual(calls[1][2].onlyIf,{etagMatches:"before"});
  calls.length=0;
  assert.equal(await putAgentMarkdown(env,{slug:"sample",markdown:doc(),operation:"create",proposalId:uuid}),false);
  assert.equal(calls.length,1);
  assert.equal(calls[0][2].onlyIf.get("If-None-Match"),"*");
});
