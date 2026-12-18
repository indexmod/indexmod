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
    entry("gateway-research",{readiness:"starter-template",updatedAt:10}),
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
  assert.deepEqual(attentionEntries([entry("gateway-research",{readiness:"starter-template"}),entry("gateway-private",{robots:"noindex",readiness:"starter-template"})]).map(p=>p.slug),["gateway-research"]);
});

test("attention rotates a stable daily set of three public starters and replaces published ones", () => {
  const ordinary=Array.from({length:12},(_,i)=>entry("topic-"+i,{readiness:"starter-template"}));
  const others=[entry("ready-topic"),entry("research-draft",{readiness:"research-stub"}),
    entry("private-template",{readiness:"starter-template",robots:"noindex"}),
    entry("draft-template",{readiness:"starter-template",draft:true})];
  const pages=ordinary.concat(others);
  const select=(value,day)=>attentionEntries(value,3,day).map(p=>p.slug);
  const now=select(pages,"2026-12-15");
  assert.equal(now.length,3);
  assert.ok(now.every(slug=>ordinary.some(p=>p.slug===slug)));
  assert.deepEqual(select([...pages].reverse(),"2026-12-15"),now);
  assert.notDeepEqual(select(pages,"2026-12-16"),now);
  const published=select(pages.map(p=>p.slug===now[0]?{...p,readiness:"ready"}:p),"2026-12-15");
  assert.equal(published.length,3);
  assert.ok(!published.includes(now[0])&&now.slice(1).every(slug=>published.includes(slug)));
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

test("production endpoints publish authorized submissions, preserve history, and leave old queued proposals untouched",async()=>{
  const {env}=await publicFixture();
  const {AgentProposals,enqueueAgentProposal}=await import("../src/agent-proposals.js");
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
    if (key==="partial.html") throw new Error("Cannot write derived cache");
    const condition=options?.onlyIf;
    if (condition instanceof Headers&&condition.get("If-None-Match")==="*"&&files.has(key)) return null;
    if (condition?.etagMatches&&(!files.has(key)||await articleRevision(files.get(key))!==condition.etagMatches)) return null;
    if(typeof value!=="string") throw new Error("unexpected fixture body");
    await put(key,value);
    return {etag:await articleRevision(value)};
  };
  const submit=proposal=>call(prefix+"/proposals",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(proposal)},env);
  const rpc=proposal=>call("/mcp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
    jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"submit_proposal",arguments:proposal}
  })},env);
  const cred={Authorization:"Basic "+btoa("admin:"+env.ADMIN_PASSWORD)};
  const article=(name)=>md(name,"An original paragraph with public source [1](#citation-1).\n\n## Citations\n\n<a id=\"citation-1\"></a>\n\n[Primary reference](https://example.org/research)");
  const create=(slug)=>({operation:"create",slug,markdown:article(slug),summary:"Create source-based article"});
  const name="gateway-new-topic";
  try {
    const unsourced=await submit({...create("unsourced"),markdown:md("unsourced","An uncited opening paragraph."),publish:true});
    assert.equal(unsourced.status,409);
    assert.equal((await unsourced.json()).error,"source_required");
    assert.equal(files.has("unsourced.md"),false);
    const stuff=Array.from({length:220},(_,i)=>"fact"+i).join(" ");
    const long=md("gateway-article",stuff);
    await put("gateway-article.md",long);
    const big={operation:"edit",slug:"gateway-article",baseRevision:await articleRevision(long),publish:true,
      markdown:md("gateway-article","Only a tiny replacement."),summary:"Remove old article content"};
    const held=await submit(big);
    assert.equal(held.status,202);
    const heldResult=await held.json();
    assert.equal(heldResult.error,"edit_too_large");
    assert.equal(heldResult.proposal.status,"sandbox");
    assert.equal(heldResult.published,false);
    assert.equal(heldResult.proposal.url,undefined);
    assert.equal(files.get("gateway-article.md"),long);
    const repeatHeld=await (await submit(big)).json();
    assert.equal(repeatHeld.duplicate,true);
    assert.equal(repeatHeld.proposal.id,heldResult.proposal.id);
    assert.equal(repeatHeld.proposal.status,"sandbox");
    assert.equal(files.get("gateway-article.md"),long);
    const retitle=await submit({...big,markdown:long.replace("Test article","A different title"),summary:"Clarify the official title",
      attribution:{onBehalfOf:"Name not cleared for publication",scope:"revision"}});
    assert.equal(retitle.status,202);
    const titleResult=await retitle.json();
    assert.equal(titleResult.error,"protected_metadata");
    assert.equal(titleResult.proposal.status,"sandbox");
    assert.equal(files.get("gateway-article.md"),long);
    const reviewPath="/_admin/agent-proposals/";
    const requestDecision=(id,action,auth=cred)=>call(reviewPath+id+"/"+action,{
      method:"POST",headers:{...auth,Origin:origin,"X-Indexmod-Review":"1"}
    },env);
    assert.equal((await requestDecision(titleResult.proposal.id,"approve",{})).status,401);
    const listing=await (await call("/_admin/agent-proposals",{headers:cred},env)).json();
    assert.equal(listing.proposals.filter(p=>p.status==="sandbox").length,2);
    assert.equal(listing.proposals.find(p=>p.slug==="unsourced").status,"conflict");
    const titleDetail=await (await call(reviewPath+titleResult.proposal.id,{headers:cred},env)).json();
    assert.equal(titleDetail.proposal.attribution,null);
    assert.match(titleDetail.proposal.markdown,/A different title/);
    const approved=await requestDecision(titleResult.proposal.id,"approve");
    assert.equal(approved.status,200,await approved.clone().text());
    assert.match(files.get("gateway-article.md"),/A different title/);
    const latest=files.get("gateway-article.md");
    const staleApproval=await requestDecision(heldResult.proposal.id,"approve");
    assert.equal(staleApproval.status,409);
    assert.equal((await staleApproval.json()).proposal.error,"current_revision_changed");
    assert.equal(files.get("gateway-article.md"),latest);
    const unsafe=await submit({...create("unsafe"),markdown:md("unsafe","A raw element <img src=x onerror=alert(1)>"),publish:true});
    assert.equal(unsafe.status,400);
    assert.equal((await unsafe.json()).error,"unsafe_markdown");
    assert.equal(files.has("unsafe.md"),false);
    const retained=await (await call("/_admin/agent-proposals",{headers:cred},env)).json();
    assert.ok(!retained.proposals.some(p=>p.slug==="unsafe"));
    // A homepage-pinned starter invites editing; it must not block sourced publication.
    const initialStub=md("hezi-ma","This is a starter template for the Indexmod article **Hezi Ma**.");
    const entries=JSON.parse(files.get(catalogue));
    await put(catalogue,JSON.stringify([...entries,entry("hezi-ma",{readiness:"starter-template"})]));
    await put("hezi-ma.md",initialStub);
    const taskFeed=await (await call(prefix+"/tasks",{},env)).json();
    assert.ok(taskFeed.tasks.some(page=>page.slug==="hezi-ma"));
    const start=await (await call(prefix+"/articles/hezi-ma",{},env)).json();
    assert.equal(start.revision,await articleRevision(initialStub));
    const stubEdit=await submit({operation:"edit",slug:"hezi-ma",baseRevision:start.revision,
      markdown:article("hezi-ma"),summary:"Establish opening facts",publish:true});
    assert.equal(stubEdit.status,200,await stubEdit.clone().text());
    const stubReceipt=await stubEdit.json();
    assert.equal(stubReceipt.published,true);
    assert.equal(stubReceipt.proposal.url,origin+"/hezi-ma");
    assert.match(await (await call("/hezi-ma",{},env)).text(),/An original paragraph/);
    const remainingTasks=await (await call(prefix+"/tasks",{},env)).json();
    assert.ok(!remainingTasks.tasks.some(p=>p.slug==="hezi-ma"));
    const homepage=await (await call("/",{},env)).text();
    const recentlyEdited=homepage.slice(homepage.indexOf('id="latest-edited"'),homepage.indexOf('id="on-the-map"'));
    assert.match(recentlyEdited,/href="\/hezi-ma"/);
    const old=create("legacy-queued");
    const queued=(await (await enqueueAgentProposal(env,old)).json()).proposal;
    const dupOld=await submit({...old,publish:true});
    assert.equal(dupOld.status,202);
    const oldReceipt=await dupOld.json();
    assert.equal(oldReceipt.proposal.id,queued.id);
    assert.equal(oldReceipt.proposal.status,"pending");
    assert.equal(oldReceipt.published,false);
    assert.equal(files.has(old.slug+".md"),false);
    const unauthorized=await submit(create(name));
    assert.equal(unauthorized.status,400);
    assert.equal((await unauthorized.json()).error,"publication_intent_required");
    assert.equal(files.has(name+".md"),false);
    const payload={...create(name),publish:true,attribution:{assistant:"Editorial assistant",onBehalfOf:"Private Name"}};
    const published=await submit(payload);
    assert.equal(published.status,200,await published.clone().text());
    const receipt=await published.json();
    assert.equal(receipt.published,true);
    assert.equal(receipt.proposal.url,origin+"/"+name);
    assert.equal(receipt.proposal.status,"approved");
    assert.doesNotMatch(JSON.stringify(receipt),/Private Name|Editorial assistant|original paragraph/);
    const first=files.get(name+".md");
    assert.match(first,/## Updates Review/);
    assert.doesNotMatch(first,/Private Name/);
    assert.match(await (await call("/"+name,{},env)).text(),/An original paragraph/);
    const repeat=await (await submit(payload)).json();
    assert.equal(repeat.duplicate,true);
    assert.equal(repeat.proposal.id,receipt.proposal.id);
    assert.equal(files.get(name+".md"),first);
    const edit = first.replace("An original paragraph","An independently verified paragraph");
    const base=await articleRevision(first);
    const alteration={operation:"edit",slug:name,baseRevision:base,markdown:edit,summary:"Verify the first paragraph",publish:true,publishAttribution:true,attribution:{assistant:"Indexmod test writer",onBehalfOf:"Approved Name"}};
    const changed=(await (await rpc(alteration)).json()).result;
    assert.equal(changed.isError,false,JSON.stringify(changed));
    assert.equal(changed.structuredContent.published,true);
    assert.equal(changed.structuredContent.proposal.url,origin+"/"+name);
    const editId=changed.structuredContent.proposal.id;
    assert.match(await (await call("/"+name,{},env)).text(),/independently verified/);
    assert.match(files.get(name+".md"),/Create source.*based article[\s\S]*Verify the first paragraph.*Approved Name/);
    assert.equal(JSON.parse(files.get("_agent-private/revisions/"+editId+".json")).markdown,first);
    assert.equal((await call("/_admin/agent-proposals/"+editId,{},env)).status,401);
    const detail=await (await call("/_admin/agent-proposals/"+editId,{headers:cred},env)).json();
    assert.equal(detail.proposal.status,"approved");
    const newer=files.get(name+".md");
    const stale=await submit({...alteration,markdown:edit.replace("independently","further")});
    assert.equal(stale.status,409);
    const staleReceipt=await stale.json();
    assert.equal(staleReceipt.published,false);
    assert.equal(staleReceipt.proposal.url,undefined);
    assert.equal(files.get(name+".md"),newer);
    // Per-target bounds still apply after prior submissions have resolved.
    const capped=await submit({...alteration,baseRevision:await articleRevision(newer),markdown:newer.replace("An independently","A carefully")});
    assert.equal(capped.status,429);
    const named="gateway-credited";
    const receiptWithCredit=await submit({...create(named),publish:true,publishAttribution:true,
      attribution:{onBehalfOf:"Public Display Name",scope:"article"}});
    assert.equal(receiptWithCredit.status,200,await receiptWithCredit.clone().text());
    assert.match(await (await call("/"+named,{},env)).text(),/<strong>Published by:<\/strong> Public Display Name/);
    const credited=files.get(named+".md");
    const creditedEdit={operation:"edit",slug:named,baseRevision:await articleRevision(credited),publish:true,
      markdown:credited.replace("An original paragraph","An edited paragraph"),summary:"Improve this paragraph"};
    const extraCredit=await submit({...creditedEdit,publishAttribution:true,attribution:{onBehalfOf:"Different Name",scope:"article"}});
    assert.equal(extraCredit.status,409);
    assert.equal((await extraCredit.json()).error,"attribution_scope_unavailable");
    const noCredit=await submit({...creditedEdit,markdown:creditedEdit.markdown.replace("An edited paragraph","An updated paragraph"),
      attribution:{onBehalfOf:"Private Again",scope:"revision"}});
    assert.equal(noCredit.status,200,await noCredit.clone().text());
    assert.match(files.get(named+".md"),/\*\*Published by:\*\* Public Display Name/);
    assert.doesNotMatch(files.get(named+".md"),/Private Again|Different Name/);
    const partial=await submit({...create("partial"),publish:true});
    assert.equal(partial.status,202);
    const partialReceipt=await partial.json();
    assert.equal(partialReceipt.proposal.status,"sync_needed");
    assert.equal(partialReceipt.published,false);
    assert.equal(partialReceipt.proposal.url,undefined);
    assert.ok(files.has("partial.md"));
  } finally {db.close();}
});

test("homepage shows only live public article links from the active review queue, then stays visible when empty",async()=>{
  const {env}=await publicFixture();
  const {DatabaseSync}=await import("node:sqlite");
  const {AgentProposals}=await import("../src/agent-proposals.js");
  const db=new DatabaseSync(":memory:");
  try {
    const queue=new AgentProposals({storage:{sql:{exec(sql,...params){const q=db.prepare(sql);if(q.columns().length)return {toArray:()=>q.all(...params)}; q.run(...params); return {toArray:()=>[]};}}}});
    env.AGENT_PROPOSALS={idFromName:v=>v,get:()=>({fetch:(url,init)=>queue.fetch(new Request(url,init))})};
    const insert=db.prepare("INSERT INTO proposals (id,operation,slug,markdown,summary,digest,created_at,expires_at,status) VALUES (?,?,?,'private markdown','private summary','private digest',?,?,?)");
    const now=Date.now();
    for(const [id,operation,slug,status,expiry] of [
      ["public-1","edit","gateway-article","sandbox",now+500000],
      ["public-2","edit","gateway-article","pending",now+500000],
      ["draft-proposal","edit","gateway-draft","pending",now+500000],
      ["private-proposal","edit","gateway-private","pending",now+500000],
      ["new-proposal","create","never-published","pending",now+500000],
      ["expired-proposal","edit","gateway-article","pending",now-1000]
    ]) insert.run(id,operation,slug,now,expiry,status);
    const section = async()=> (await (await call("/",{},env)).text()).match(/<section aria-labelledby="under-review">([\s\S]*?)<\/section>/)?.[1];
    const active=await section();
    assert.match(active,/>Under review<\/h2>/);
    assert.equal((active.match(/href="\/gateway-article"/g)||[]).length,1);
    assert.doesNotMatch(active,/gateway-draft|gateway-private|never-published|private summary|public-1/);
    db.prepare("UPDATE proposals SET status='approved'").run();
    const empty=await section();
    assert.match(empty,/>Under review<\/h2>/);
    assert.match(empty,/No articles under review right now/);
    assert.doesNotMatch(empty,/href=/);
  } finally { db.close(); }
});
