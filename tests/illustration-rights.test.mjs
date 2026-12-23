import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { illustrationRights, RIGHTS_ROUTE } from "../src/illustration-rights.js";
import { fixtureEnv } from "./fixtures.mjs";

const origin = "https://indexmod.press";
const path = RIGHTS_ROUTE;
const audit = {
  scannedAt:"2026-12-24T00:00:00Z",
  coverage:"Публичные материалы",
  items:[
    { id:"visible-first", article:origin+"/art", title:"Art & <Design>", kind:"visible",
      source:"https://creator.example/photo", image:"https://assets.example/photo.jpg",
      credit:"Author ©", finding:"Commons: лицензия не подтверждена",
      related:[origin+"/second-article", "https://hostile.example/article"] },
    { id:"waiting-first", article:origin+"/draft-image", title:"A placeholder", kind:"placeholder",
      source:"javascript:alert(1)", initialStatus:"sent" },
    { id:"preview-first", article:origin+"/preview-image", title:"Social Image", kind:"preview" },
    { id:"external-article", article:"https://hostile.example/article", title:"Offsite", kind:"visible" }
  ]
};

function bucket(){
  const records = new Map();
  return {
    records, lists:0, gets:0,
    async list({prefix,include}) {
      assert.deepEqual(include, ["customMetadata"]);
      this.lists++;
      return {truncated:false,objects:[...records].filter(([key])=>key.startsWith(prefix))
        .map(([key,row])=>({key,customMetadata:row.options.customMetadata}))};
    },
    async get(key) {
      this.gets++;
      const record = records.get(key);
      return record ? {json:async()=>JSON.parse(record.value)} : null;
    },
    async put(key,value,options) { records.set(key,{value,options}); }
  };
}

function handler(bucket, seed = audit) {
  return (query="", init={}) => {
    const url = new URL(path + query, origin);
    return illustrationRights(new Request(url, init), {PAGES:bucket}, url, seed);
  };
}
const sameOrigin = {"Origin":origin,"Sec-Fetch-Site":"same-origin"};
const healthy = {
  id:"visible-first",status:"granted",note:"Rightsholder approved in writing.",
  q:"Design",kind:"visible",filterStatus:"",page:"1"
};

test("actual Worker admin route challenges unauthenticated GET and POST", async () => {
  const env = fixtureEnv();
  env.ADMIN_PASSWORD = "only-for-local-tests";
  for (const method of ["GET","POST"]) {
    const response = await worker.fetch(new Request(origin+path,{method,headers:sameOrigin}),env,{});
    assert.equal(response.status,401);
    assert.match(response.headers.get("WWW-Authenticate"), /Basic realm=/);
  }
  const headers = {Authorization:"Basic "+btoa("admin:only-for-local-tests")};
  const page = await worker.fetch(new Request(origin+path,{headers}),env,{});
  assert.equal(page.status,200);
  assert.match(page.headers.get("Cache-Control"), /no-store/);
  assert.match(page.headers.get("X-Robots-Tag"), /noindex/);
  assert.match(await page.text(), /Права на иллюстрации/);
  const adminPanel = await worker.fetch(new Request(origin+"/admin/panel",{headers}),env,{});
  assert.match(await adminPanel.text(), /href="\/admin\/illustrations"/);
});

test("filter, source URLs and credit render safely; no remote image loaded", async () => {
  const run = handler(bucket());
  const r = await run("?q=design&kind=visible");
  assert.equal(r.status,200);
  assert.equal(r.headers.get("X-Frame-Options"),"DENY");
  const content = await r.text();
  assert.match(content, /Art &amp; &lt;Design&gt;/);
  assert.match(content, /Author ©/);
  assert.match(content, /Commons: лицензия не подтверждена/);
  assert.match(content, /href="https:\/\/creator.example\/photo"/);
  assert.match(content, /href="https:\/\/assets.example\/photo.jpg"/);
  assert.match(content, /href="https:\/\/indexmod.press\/second-article"/);
  assert.doesNotMatch(content, /src="https:\/\/assets.example|A placeholder|hostile.example/);
  const waiting = await (await run("?status=sent")).text();
  assert.match(waiting, /A placeholder/);
  assert.doesNotMatch(waiting, /javascript:|Art &amp;/);
  const previews = await (await run("?kind=preview")).text();
  assert.match(previews, /Social Image/);
  assert.match(previews, /Только превью ссылки: 1/);
  assert.match(previews, /В тексте: 1/);
  assert.match(previews, /Все: 3/);
  assert.doesNotMatch(previews, /A placeholder|Art &amp;/);

});

test("same-origin POST persists only the status and note, redirects within admin", async () => {
  const db=bucket(), run=handler(db);
  const note="<script>alert(1)</script>";
  const r=await run("",{method:"POST",headers:sameOrigin,body:new URLSearchParams({...healthy,note})});
  assert.equal(r.status,303);
  assert.equal(r.headers.get("Location"),path+"?q=Design&kind=visible&saved=1#rights-visible-first");
  assert.equal(db.records.size,1);
  const [[key,saved]]=db.records;
  assert.match(key,/^__indexmod_admin\/illustration-rights\/v1\/visible-first\.json$/);
  assert.deepEqual(saved.options.customMetadata,{status:"granted"});
  assert.equal(JSON.parse(saved.value).note,note);
  const page=await (await run("?status=granted")).text();
  assert.match(page, /value="granted" selected/);
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(page, /<script>alert/);
});

test("origin, content type, size and invalid record writes are rejected", async () => {
  const db=bucket(), run=handler(db);
  const post=(body,headers=sameOrigin) => run("",{method:"POST",headers,body});
  assert.equal((await post(new URLSearchParams(healthy),{})).status,403);
  assert.equal((await post(new URLSearchParams(healthy),{Origin:"https://other.example"})).status,403);
  assert.equal((await post(new URLSearchParams(healthy),{...sameOrigin,"Sec-Fetch-Site":"cross-site"})).status,403);
  assert.equal((await post("not a form")).status,415);
  assert.equal((await post(new URLSearchParams({...healthy,note:"я".repeat(10_000)}))).status,413);
  assert.equal((await post(new URLSearchParams({...healthy,note:"a".repeat(1_501)}))).status,400);
  assert.equal((await post(new URLSearchParams({...healthy,status:"publish"}))).status,400);
  assert.equal((await post(new URLSearchParams({...healthy,id:"unknown-row"}))).status,404);
  assert.equal(db.records.size,0);
});

test("pagination is stable, limits note reads to the visible page and handles HEAD", async () => {
  const db=bucket(), seed={items:Array.from({length:60},(_,i)=>({
    id:"sample-"+i, article:origin+"/sample-"+i, title:"Sample "+i, kind:"visible"
  }))};
  const run=handler(db,seed);
  for (let i=0;i<60;i++) db.records.set("__indexmod_admin/illustration-rights/v1/sample-"+i+".json",{
    value:JSON.stringify({status:"new",note:"Note "+i}),
    options:{customMetadata:{status:"new"}}
  });
  const result=await (await run("?page=2")).text();
  assert.match(result,/Страница 2 из 3/);
  assert.match(result, /Sample 25/);
  assert.doesNotMatch(result,/Note 10|Note 50/);
  assert.equal(db.gets,25);
  assert.equal(db.lists,1);
  assert.equal(await (await run("",{method:"HEAD"})).text(),"");
});
