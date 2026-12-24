import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { RIGHTS_ROUTE } from "../src/illustration-rights.js";
import { illustrationStatus } from "../src/illustration-status.js";
import { rebuildIndexPagesBatch } from "../src/storage.js";
import { updateIndexPage, removeIndexPage } from "../src/build.js";
import { fixtureEnv } from "./fixtures.mjs";

const origin = "https://indexmod.press";
const catalogue = "index.pages.seo-v2.json";
const admin = {Authorization:"Basic "+btoa("admin:local-tests")};
const req = (env, path=RIGHTS_ROUTE, init={}) =>
  worker.fetch(new Request(origin+path,{headers:admin,...init}),env,{});
const html = async env => (await req(env)).text();
const image = "https://example.com/photo.jpg";
const other = "https://example.com/other.jpg";

test("classifies visible, preview, and pending images from article metadata", () => {
  assert.equal(illustrationStatus({image,credit:"Photograph: Name; CC BY-SA 4.0"}),"cc");
  assert.equal(illustrationStatus({image,credit:"Published with permission from DesignChat."}),"no-cc");
  assert.equal(illustrationStatus({image,credit:"Reuse rights not confirmed; verification pending."}),"pending");
  assert.equal(illustrationStatus({image:"https://placehold.co/560x420/d9d9d9/png"}),"pending");
  assert.equal(illustrationStatus({credit:"The photograph will appear after permission has been confirmed."}),"pending");
  assert.equal(illustrationStatus({image,content:`![Other](${other})`,credit:"CC BY 4.0"}),"no-cc");
  assert.equal(illustrationStatus({content:`![Caption](${image})\n\nФото: Имя, CC BY 2.0`}),"cc");
  assert.equal(illustrationStatus({content:`<!-- ![Hidden](${image}) -->`}),"none");
  assert.equal(illustrationStatus({content:`<img src="${image}">`}),"no-cc");
});

test("closed route gives exact page totals, stable five-link samples and no form", async () => {
  const seed = [
    ...Array.from({length:7},(_,i)=>({slug:"photo-"+i,title:`Title ${i}`,illustrationStatus:"no-cc"})).reverse(),
    {slug:"permission",title:"<Pending & one>",illustrationStatus:"pending"},
    {slug:"cc-one",title:"CC one",illustrationStatus:"cc"},
    {slug:"draft-photo",title:"Private",draft:true,illustrationStatus:"cc"},
    {slug:"none",title:"No illustration",illustrationStatus:"none"}
  ];
  const env = fixtureEnv({[catalogue]:JSON.stringify(seed)});
  env.ADMIN_PASSWORD="local-tests";
  assert.equal((await req(env,RIGHTS_ROUTE,{headers:{}})).status,401);
  assert.equal((await req(env,RIGHTS_ROUTE,{method:"POST",headers:{}})).status,401);
  const response = await req(env);
  assert.equal(response.status,200);
  assert.match(response.headers.get("Cache-Control"),/no-store/);
  assert.match(response.headers.get("X-Robots-Tag"),/noindex/);
  assert.equal(response.headers.get("X-Frame-Options"),"DENY");
  const body = await response.text();
  assert.match(body,/На рассмотрении: 1/);
  assert.match(body,/С кредитом Creative Commons: 1/);
  assert.match(body,/Без кредита Creative Commons: 7/);
  assert.match(body,/&lt;Pending &amp; one&gt;/);
  const noCc = body.match(/data-illustration-group="no-cc">([^]*?)<\/section>/)[1];
  assert.deepEqual([...noCc.matchAll(/href="\/photo-(\d)"/g)].map(m=>m[1]),["0","1","2","3","4"]);
  assert.doesNotMatch(body,/<form|draft-photo|No illustration|<textarea/);
  assert.equal((await req(env,RIGHTS_ROUTE,{method:"POST"})).status,405);
  assert.equal(await (await req(env,RIGHTS_ROUTE,{method:"HEAD"})).text(),"");
});

test("rebuild, save, and delete update the report automatically", async () => {
  const env = fixtureEnv({
    "portrait.md": `---\ntitle: Portrait\nimage: ${image}\ncredit: Photo: A; CC BY 4.0\n---\nA substantial public article.`,
    "preview.md": `---\ntitle: Preview\nimage: ${image}\n---\nA public article with a preview only.`
  });
  env.ADMIN_PASSWORD="local-tests";
  assert.match(await html(env), /сводка пока недоступна/i);
  await rebuildIndexPagesBatch(env);
  let body = await html(env);
  assert.match(body,/С кредитом Creative Commons: 1/);
  assert.match(body,/Без кредита Creative Commons: 1/);
  await updateIndexPage(env,{slug:"portrait",title:"Portrait",image,credit:"Permission pending."},"","A public article.");
  body = await html(env);
  assert.match(body,/На рассмотрении: 1/);
  assert.match(body,/С кредитом Creative Commons: 0/);
  await removeIndexPage(env,"portrait");
  assert.match(await html(env),/На рассмотрении: 0/);
});
