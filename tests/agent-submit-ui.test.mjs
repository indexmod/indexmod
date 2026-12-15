import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import render from "../src/templates/agent-submit.js";
import worker from "../src/index.js";
import { fixtureEnv } from "./fixtures.mjs";
const origin="https://indexmod.press", revision="sha256:"+"a".repeat(64), another="sha256:"+"b".repeat(64);
const input={operation:"edit",slug:"kyiv",markdown:"Full sourced replacement.",summary:"Add sourced definition"};
function browser(response) {
  const script=render().match(/<script>([\s\S]*?)<\/script>/)[1];
  const fields=new Map(), calls=[];
  const el=id=>{if(!fields.has(id))fields.set(id,{value:"",listeners:{},addEventListener(e,fn){this.listeners[e]=fn;}});return fields.get(id);};
  runInNewContext(script,{
    document:{getElementById:el},location:{origin},
    fetch:async(path,options)=>{calls.push({path,options});
      return path.endsWith("/proposals")?Response.json(response,{status:response.published?200:202}):
       Response.json({revision,markdown:"Current starter text",canProposeEdit:true});}
  });
  const paste=p=>{el("agent-draft").value="```json\n"+JSON.stringify(p)+"\n```";el("agent-draft").listeners.input();};
  return {el,calls,paste,preview:()=>el("agent-preview").listeners.click(),publish:()=>el("agent-publish").listeners.click()};
}
test("browser handoff loads and shows a baseline and waits for an explicit publish click",async()=>{
  const b=browser({published:true,proposal:{url:origin+"/kyiv"}});
  b.paste({...input,publishAttribution:true,attribution:{onBehalfOf:"Name"}});
  await b.preview();
  assert.equal(b.calls.length,1);
  assert.equal(b.el("agent-current").value,"Current starter text");
  assert.equal(b.el("agent-proposed").value,input.markdown);
  assert.equal(b.el("agent-credit-optin").checked,false);
  await b.publish();
  const post=JSON.parse(b.calls.at(-1).options.body);
  assert.deepEqual(post,{...input,baseRevision:revision,publish:true});
  assert.equal(b.el("agent-result").href,"/kyiv");
  assert.equal(b.el("agent-result").hidden,false);
});
test("browser handoff honors user prohibition and prevents stale submissions",async()=>{
  const b=browser({published:true,proposal:{url:origin+"/kyiv"}});
  b.paste({...input,publish:false});
  await b.preview();
  assert.equal(b.calls.length,0);
  assert.match(b.el("agent-submit-status").textContent,/not for publication/);
  b.paste({...input,baseRevision:another});
  await b.preview();
  await b.publish();
  assert.equal(b.calls.length,1);
  assert.match(b.el("agent-submit-status").textContent,/older version/);
});
test("browser handoff reports pending review without a publication link",async()=>{
  const b=browser({published:false,proposal:{status:"sandbox",id:"expected-id"}});
  b.paste({...input,baseRevision:revision,publishAttribution:true,attribution:{onBehalfOf:"Public name",scope:"article"}});
  await b.preview();
  b.el("agent-credit-optin").checked=true;
  await b.publish();
  assert.match(b.el("agent-submit-status").textContent,/Sent for editorial review.*expected-id/);
  assert.equal(b.el("agent-result").hidden,true);
  assert.equal(JSON.parse(b.calls.at(-1).options.body).attribution.onBehalfOf,"Public name");
});
test("public handoff form responds without registration and is not indexable",async()=>{
  const res=await worker.fetch(new Request(origin+"/_agent-submit"),fixtureEnv(),{});
  assert.equal(res.status,200);
  assert.equal(res.headers.get("X-Robots-Tag"),"noindex");
  assert.match(await res.text(),/<h1>Submit an assistant draft<\/h1>/);
});
