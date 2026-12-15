import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { validateAgentMarkdown } from "../src/agent-publication.js";
import { attentionEntries } from "../src/agent-catalogue.js";
import { articleRevision } from "../src/agent-proposals.js";
import { fixtureEnv } from "./fixtures.mjs";

const origin="https://indexmod.press";
const prefix="/api/agents/v1";
const call=(path,init={},env=fixtureEnv(),ctx={})=>worker.fetch(new Request(origin+path,init),env,ctx);
const catalogue="index.pages.seo-v2.json";
const md=(slug,body)=>'---\ntitle: Test article\nslug: '+slug+'\ncategory: artists\n---\n\n'+body+"\n";
const entry=(slug,props={})=>({slug,title:slug.replaceAll("-"," "),storageSlug:slug,robots:"",draft:false,placeholder:false,readiness:"ready",...props});

async function publicFixture(){
  const env=fixtureEnv();
  env.ADMIN_PASSWORD="mock-only-secret";
  await env.PAGES.put(catalogue,JSON.stringify([
    entry("gateway-article",{title:"Gateway active article"}),
    entry("gateway-research",{readiness:"research-stub",updatedAt:10}),
    entry("gateway-private",{robots:"noindex",readiness:"research-stub",updatedAt:20}),
    entry("gateway-draft",{draft:true,readiness:"research-stub"})
  ]));
  const raw=md("gateway-article","A documented article for the gateway. <!-- internal note -->");
  await env.PAGES.put("gateway-article.md",raw);
  await env.PAGES.put("gateway-private.md",md("gateway-private","This is not public API data."));
  await env.PAGES.put("gateway-draft.md",md("gateway-draft","Draft data."));
  return {env,raw};
}

test("actual Worker: open discovery, bounded public search and shared task selection",async()=>{
  const {env}=await publicFixture();
  const llms=await call("/llms.txt",{},env);
  assert.equal(llms.status,200);assert.match(await llms.text(),/Remote MCP/);
  const capabilities=await (await call("/.well-known/indexmod-agent.json",{},env)).json();
  assert.equal(capabilities.mcp.url,origin+"/mcp");
  assert.match(capabilities.http.article.url,/\{slug\}$/);
  assert.equal((await call(prefix+"/search?q=gateway&limit=100",{},env)).status,400);
  const matches=await (await call(prefix+"/search?q=gateway",{},env)).json();
  assert.deepEqual(matches.articles.map(p=>p.slug),["gateway-article","gateway-research"]);
  const feed=await (await call(prefix+"/tasks",{},env)).json();
  assert.deepEqual(feed.tasks.map(p=>p.slug),["gateway-research"]);
  assert.deepEqual(attentionEntries([entry("gateway-research",{readiness:"research-stub"}),entry("gateway-private",{robots:"noindex",readiness:"research-stub"})]).map(p=>p.slug),["gateway-research"]);
});

test("actual Worker: revision is over original Markdown, hidden comments and private pages are not exposed",async()=>{
  const {env,raw}=await publicFixture();
  const res=await call(prefix+"/articles/gateway-article",{},env);
  const article=await res.json();
  assert.equal(res.status,200);
  assert.equal(article.revision,await articleRevision(raw));
  assert.equal(res.headers.get("etag"),'"'+article.revision+'"');
  assert.match(article.markdown,/documented article/);
  assert.doesNotMatch(article.markdown,/internal note/);
  for(const key of ["gateway-private","gateway-draft","%2fadmin","gateway%2fprivate"]){
    assert.equal((await call(prefix+"/articles/"+key,{},env)).status,404);
  }
  assert.equal((await call("/admin/agents",{},env)).status,401);
  assert.equal((await call("/_admin/agent-proposals",{},env)).status,401);
});

test("actual Worker: JSON-RPC negotiate, list, execute read tools and reject foreign browser Origin",async()=>{
  const {env}=await publicFixture();
  const rpc=(method,params={},id=1,headers={})=>call("/mcp",{method:"POST",
    headers:{"Content-Type":"application/json",Accept:"application/json, text/event-stream",...headers},
    body:JSON.stringify({jsonrpc:"2.0",method,id,params})},env);
  const init=await (await rpc("initialize",{protocolVersion:"2025-11-25"})).json();
  assert.equal(init.result.protocolVersion,"2025-11-25");
  const list=await (await rpc("tools/list")).json();
  assert.deepEqual(list.result.tools.map(x=>x.name),["search_articles","get_article","list_attention_tasks","submit_proposal"]);
  assert.equal(list.result.tools.at(-1).annotations.readOnlyHint,false);
  const article=await(await rpc("tools/call",{name:"get_article",arguments:{slug:"gateway-article"}})).json();
  assert.equal(article.result.structuredContent.slug,"gateway-article");
  assert.equal(article.result.isError,false);
  assert.equal((await rpc("ping",{},1,{Origin:"https://other.invalid"})).status,403);
  assert.equal((await call("/mcp",{},env)).status,405);
});

test("only safe proposed Markdown can reach the guarded article writer",()=>{
  const good=md("safe-proposal","Verified content. [1](#citation-1)\n\n<a id=\"citation-1\"></a>\n\n[Primary source](https://example.org/article)");
  assert.ok(validateAgentMarkdown(good,"safe-proposal"));
  assert.equal(validateAgentMarkdown(good,"different"),null);
  for(const body of ["<script>alert(1)</script>","<img src=x onerror=alert(1)>","[bad](javascript:alert)", "![bad](data:text/html;base64,YA==)", "[bad](//example.org/page)"]){
    assert.equal(validateAgentMarkdown(md("safe-proposal",body),"safe-proposal"),null,body);
  }
  assert.equal(validateAgentMarkdown(good.replace("title: Test article","title: <svg>"),"safe-proposal"),null);
});

test("opt-in gateway visits use returned signed token and store aggregate categories only",async()=>{
  const {env}=await publicFixture();env.ADMIN_PASSWORD="mock-only-secret";
  const {TrafficCounts}=await import("../src/traffic.js");
  const {DatabaseSync}=await import("node:sqlite");
  const db=new DatabaseSync(":memory:");
  const counts=new TrafficCounts({storage:{sql:{exec(sql,...params){const q=db.prepare(sql);if(q.columns().length)return {toArray:()=>q.all(...params)}; q.run(...params); return {toArray:()=>[]};}}}});
  env.TRAFFIC_COUNTS={idFromName:v=>v,get:()=>({fetch:(url,init)=>counts.fetch(new Request(url,init))})};
  const jobs=[];const ctx={waitUntil:p=>jobs.push(p)};
  const originalNow=Date.now;
  const start=Date.UTC(2026,11,15,12);
  try {
    Date.now=()=>start;
    const none=await call(prefix,{},env,ctx);
    assert.equal(none.headers.get("Indexmod-Visit-Token"),null);
    const first=await call(prefix,{headers:{"Indexmod-Track-Visit":"1"}},env,ctx);
    const marker=first.headers.get("Indexmod-Visit-Token");
    assert.ok(marker);
    const brief=await call(prefix,{headers:{"Indexmod-Track-Visit":"1","Indexmod-Visit-Token":marker}},env,ctx);
    assert.equal(brief.headers.get("Indexmod-Visit-Token"),null);
    Date.now=()=>start+31*60000;
    const later=await call(prefix,{headers:{"Indexmod-Track-Visit":"1","Indexmod-Visit-Token":marker}},env,ctx);
    assert.ok(later.headers.get("Indexmod-Visit-Token"));
    await Promise.all(jobs);
    const totals=db.prepare("SELECT group_id,count FROM counts ORDER BY group_id").all().map(row=>[row.group_id,row.count]);
    assert.deepEqual(totals,[["opt_in_first",1],["opt_in_return",1],["requests",4]]);
  } finally {Date.now=originalNow;db.close();}
});

test("production entry points end to end: create+edit only after authorized review, then conflict leaves later edit intact",async()=>{
  const {env}=await publicFixture();
  const {AgentProposals}=await import("../src/agent-proposals.js");
  const {DatabaseSync}=await import("node:sqlite");
  const db=new DatabaseSync(":memory:");
  const queue=new AgentProposals({storage:{sql:{exec(sql,...params){const q=db.prepare(sql);if(q.columns().length)return {toArray:()=>q.all(...params)}; q.run(...params); return {toArray:()=>[]};}}}});
  env.AGENT_PROPOSALS={idFromName:v=>v,get:()=>({fetch:(url,init)=>queue.fetch(new Request(url,init))})};
  const files=env.PAGES.files;
  const get=env.PAGES.get.bind(env.PAGES);
  const put=env.PAGES.put.bind(env.PAGES);
  env.PAGES.get=async key=>{
    const f=await get(key);
    return f ? {...f,etag:await articleRevision(files.get(key))} : null;
  };
  env.PAGES.put=async(key,value,options)=>{
    const condition=options?.onlyIf;
    if (condition instanceof Headers&&condition.get("If-None-Match")==="*"&&files.has(key)) return null;
    if (condition?.etagMatches&&(!files.has(key)||await articleRevision(files.get(key))!==condition.etagMatches)) return null;
    if(typeof value!=="string") throw new Error("unexpected fixture body");
    await put(key,value);
    return {etag:await articleRevision(value)};
  };
  const submit=proposal=>call(prefix+"/proposals",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(proposal)},env);
  const credentials="Basic "+btoa("admin:"+env.ADMIN_PASSWORD);
  const approve=(id,credit=false,other={})=>call("/_admin/agent-proposals/"+id+"/approve"+(credit?"?publishAttribution=1":""),{
    method:"POST",headers:{Origin:origin,Authorization:credentials,...other}
  },env);
  const name="gateway-new-topic";
  const articleText=md(name,"An original paragraph with public source [1](#citation-1).\n\n## Citations\n\n<a id=\"citation-1\"></a>\n\n[Primary reference](https://example.org/research)");
  try {
    const submitted=await submit({operation:"create",slug:name,markdown:articleText,summary:"Create source-based article",attribution:{assistant:"Editorial assistant",onBehalfOf:"Approved Name"}});
    assert.equal(submitted.status,202);
    const queued=await submitted.json();
    assert.equal(files.has(name+".md"),false);
    assert.equal((await approve(queued.proposal.id,false,{Origin:"https://other.invalid"})).status,403);
    const preReview=await call("/_admin/agent-proposals/"+queued.proposal.id,{headers:{Authorization:credentials}},env);
    assert.match((await preReview.json()).proposal.markdown,/original paragraph/);
    const published=await approve(queued.proposal.id,true);
    assert.equal(published.status,200,await published.clone().text());
    assert.match(files.get(name+".md"),/## Updates Review[\s\S]*Approved Name/);
    assert.match(files.get(name+".html"),/Test article/);
    const first=files.get(name+".md");
    const edit = first.replace("An original paragraph","An independently verified paragraph");
    const base=await articleRevision(first);
    const pending=await submit({operation:"edit",slug:name,baseRevision:base,markdown:edit,summary:"Verify the first paragraph"});
    assert.equal(pending.status,202,await pending.clone().text());
    const editId=(await pending.json()).proposal.id;
    const changed=await approve(editId);
    assert.equal(changed.status,200,await changed.clone().text());
    assert.match(files.get(name+".md"),/Independently|independently verified/);
    assert.equal(JSON.parse(files.get("_agent-private/revisions/"+editId+".json")).markdown,first);
    assert.match(files.get(name+".md"),/Create source.*based article[\s\S]*Verify the first paragraph/);
    const newer=files.get(name+".md");
    const stale=await submit({operation:"edit",slug:name,baseRevision:base,markdown:edit.replace("independently","further"),summary:"A stale edit"});
    assert.equal(stale.status,202);
    assert.equal((await approve((await stale.json()).proposal.id)).status,409);
    assert.equal(files.get(name+".md"),newer);
  } finally {db.close();}
});


test("gateway admin is in English and the traffic report remains in Russian", async () => {
  const {env}=await publicFixture();
  const init={headers:{Authorization:"Basic "+btoa("admin:mock-only-secret")}};
  const gateway=await call("/admin/agents",init,env);
  assert.equal(gateway.status,200);
  const html=await gateway.text();
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<h1>Agent Gateway<\/h1>/);
  assert.match(html, /<h2>Proposal review<\/h2>/);
  assert.match(html, /No proposals yet\./);
  assert.match(html, /Approve and publish/);
  assert.match(html, /Traffic statistics/);
  assert.match(html, /noindex,nofollow/);
  assert.doesNotMatch(html, /[А-Яа-яЁё]/u);
  const traffic=await call("/admin/traffic",init,env);
  assert.equal(traffic.status,200);
  assert.match(await traffic.text(), /<html lang="ru">/);
  const panel=await call("/admin/panel",init,env);
  assert.equal(panel.status,200);
  assert.match(await panel.text(), /href="\/admin\/agents"[^>]*>Agent Gateway<\/a>/);
});
