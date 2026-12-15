import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import worker from "../src/index.js";
import layout from "../src/templates/layout.js";
import { classifyTraffic, trafficOwnerCookie, isTrafficOwner, trafficWindows, TrafficCounts } from "../src/traffic.js";
import { fixtureEnv } from "./fixtures.mjs";

const origin = "https://indexmod.press";
const secret = "test-admin-only";
const auth = "Basic " + btoa("admin:" + secret);
const day = Date.UTC(2026, 11, 15, 12);
const request = (path, init = {}) => new Request(origin + path, init);

test("only trusted classifications or positive engagement leave unknown", () => {
  assert.equal(classifyTraffic({cf:{}}), "unknown");
  assert.equal(classifyTraffic({cf:{botManagement:{score:1, verifiedBot:false}}}), "unknown");
  assert.equal(classifyTraffic({interaction:true}), "human");
  assert.equal(classifyTraffic({owner:true, interaction:true}), "owner");
  assert.equal(classifyTraffic({cf:{verifiedBotCategory:"AI Assistant"}, interaction:true}), "ai_agent");
  for (const verifiedBotCategory of ["AI Crawler","AI Search","Search Engine Crawler","Page Preview"]) {
    assert.equal(classifyTraffic({cf:{verifiedBotCategory}, interaction:true}), "crawler");
  }
  assert.equal(classifyTraffic({cf:{botManagement:{verifiedBot:true}}}), "crawler");
});

test("persistent marker is signed, reversible and independent of IP and VPN", async () => {
  const set = await trafficOwnerCookie(true, secret, day);
  assert.match(set, /; Secure; HttpOnly; SameSite=Lax; Path=\/; Max-Age=31536000$/);
  const marker = set.split(";")[0];
  const req = ip => request("/", {headers:{Cookie:marker,"CF-Connecting-IP":ip}});
  assert.equal(await isTrafficOwner(req("192.0.2.1"), secret, day), true);
  assert.equal(await isTrafficOwner(req("192.0.2.2"), secret, day), true);
  assert.equal(await isTrafficOwner(req("192.0.2.1"), "rotated", day), false);
  assert.equal(await isTrafficOwner(req("192.0.2.1"), secret, day + 365 * 86400000), false);
  const last = marker.endsWith("0") ? "1" : "0";
  assert.equal(await isTrafficOwner(request("/", {headers:{Cookie:marker.slice(0,-1)+last}}), secret, day), false);
  assert.match(await trafficOwnerCookie(false, secret), /__Host-indexmod-owner=; .*Max-Age=0$/);
});

function environment() {
  const operations = [];
  const env = fixtureEnv();
  env.ADMIN_PASSWORD = secret;
  env.TRAFFIC_COUNTS = {
    idFromName: x => x,
    get: () => ({ fetch(url, init) {
      operations.push([new URL(url).pathname, init?.method || "GET"]);
      if (new URL(url).pathname === "/report") {
        return Promise.resolve(Response.json(trafficWindows([
          {day:new Date().toISOString().slice(0,10),kind:"edge",group_id:"ai_agent",count:2}
        ])));
      }
      return Promise.resolve(new Response(null, {status:204}));
    } })
  };
  const promises = [];
  return { env, operations, promises, ctx:{waitUntil:p => promises.push(p)} };
}

test("actual Worker routes: report is private, enable/clear endpoint authenticated and same origin", async () => {
  const {env, ctx, operations} = environment();
  const marker = (await trafficOwnerCookie(true, secret)).split(";")[0];
  const unauthed = await worker.fetch(request("/admin/traffic",{headers:{Cookie:marker}}),env,ctx);
  assert.equal(unauthed.status,401,"marker must not grant admin access");
  const noOrigin = await worker.fetch(request("/admin/traffic/device?enabled=1",{method:"POST",headers:{Authorization:auth}}),env,ctx);
  assert.equal(noOrigin.status,403);
  const get = await worker.fetch(request("/admin/traffic/device?enabled=1",{headers:{Authorization:auth}}),env,ctx);
  assert.equal(get.status,405);
  const marked = await worker.fetch(request("/admin/traffic/device?enabled=1",{
    method:"POST",headers:{Origin:origin,Authorization:auth,"Sec-Fetch-Site":"same-origin"}
  }),env,ctx);
  assert.equal(marked.status,303);
  const nowMarker = marked.headers.get("Set-Cookie").split(";")[0];
  const report = await worker.fetch(request("/admin/traffic",{headers:{Authorization:auth,Cookie:nowMarker}}),env,ctx);
  assert.equal(report.status,200);
  assert.equal(report.headers.get("Cache-Control"),"no-store");
  const html = await report.text();
  assert.match(html,/<html lang="ru">/);
  assert.match(html,/Уже отмечен как ваш\. Ничего нажимать не нужно\./);
  assert.match(html,/Снять отметку/);
  assert.doesNotMatch(html,/Отметить как мой браузер/);
  assert.match(html,/Запросы страниц \(Cloudflare\)/);
  assert.match(html,/Просмотры с согласием на аналитику/);
  assert.match(html,/Сегодня.*7 дней.*30 дней/);
  assert.match(html,/не уникальных посетителей/);
  assert.match(html,/<th scope="row">ИИ-ассистенты<\/th><td>2<\/td><td>2<\/td><td>2<\/td>/);
  assert.doesNotMatch(html,/googletagmanager|__Host-indexmod-owner/);
  assert.deepEqual(operations,[["/report","GET"]]);

  const cleared = await worker.fetch(request("/admin/traffic/device?enabled=0",{
    method:"POST",headers:{Origin:origin,Authorization:auth}
  }),env,ctx);
  assert.equal(cleared.status,303);
  assert.match(cleared.headers.get("Set-Cookie"),/Max-Age=0/);
  const unmarked = await worker.fetch(request("/admin/traffic",{headers:{Authorization:auth}}),env,ctx);
  const unmarkedHtml = await unmarked.text();
  assert.match(unmarkedHtml,/Не отмечен как ваш\./);
  assert.match(unmarkedHtml,/Отметить как мой браузер/);
  assert.doesNotMatch(unmarkedHtml,/Снять отметку/);
});

test("HTML instrumentation leaves response/analytics behavior unchanged and ignores spoofed bots", async () => {
  const {env, ctx, operations, promises} = environment();
  const headers = {"CF-Verified-Bot-Category":"AI Assistant","User-Agent":"ChatGPT-User"};
  const requestOne = request("/sample",{headers});
  const normal = await worker.fetch(requestOne,env,ctx);
  const ai = request("/sample");
  Object.defineProperty(ai,"cf",{value:{verifiedBotCategory:"AI Assistant"}});
  const other = await worker.fetch(ai,env,ctx);
  assert.equal(normal.status,200);
  assert.equal(other.status,normal.status);
  assert.equal(other.headers.get("Cache-Control"),normal.headers.get("Cache-Control"));
  assert.equal(await other.text(),await normal.text());
  await worker.fetch(request("/sample",{method:"HEAD"}),env,ctx);
  await worker.fetch(request("/sitemap.xml"),env,ctx);
  await Promise.all(promises);
  assert.deepEqual(operations,[["/edge/unknown","POST"],["/edge/ai_agent","POST"]]);
});

test("browser collector emits only a coarse group and rejects cross-origin traffic", async () => {
  const {env, ctx, operations, promises} = environment();
  const make = headers => worker.fetch(request("/_traffic_observe",{method:"POST",headers}),env,ctx);
  assert.equal((await make({Origin:"https://other.invalid","X-Indexmod-Interaction":"1"})).status,403);
  assert.equal((await make({Origin:origin,"X-Indexmod-Interaction":"owner"})).status,403);
  const unknown = await make({Origin:origin,"X-Indexmod-Interaction":"0"});
  assert.deepEqual(await unknown.json(),{group:"unknown"});
  assert.equal(unknown.headers.get("Cache-Control"),"no-store");
  assert.deepEqual(await (await make({Origin:origin,"X-Indexmod-Interaction":"1"})).json(),{group:"human"});
  const marker = (await trafficOwnerCookie(true,secret)).split(";")[0];
  assert.deepEqual(await (await make({Origin:origin,"X-Indexmod-Interaction":"0",Cookie:marker})).json(),{group:"owner"});
  await Promise.all(promises);
  assert.deepEqual(operations,[["/browser/unknown","POST"],["/browser/human","POST"],["/browser/owner","POST"]]);
});

test("date windows are UTC, gap-filled, and do not backfill pre-rollout dates", () => {
  const result = trafficWindows([
    {day:"2026-12-15",kind:"edge",group_id:"unknown",count:4},
    {day:"2026-12-14",kind:"browser",group_id:"human",count:3},
    {day:"2026-12-09",kind:"edge",group_id:"ai_agent",count:2},
    {day:"2026-12-08",kind:"edge",group_id:"ai_agent",count:1},
    {day:"2026-11-15",kind:"edge",group_id:"unknown",count:9}
  ], day);
  assert.equal(result.days.length,30);
  assert.equal(result.days[0],"2026-12-15");
  assert.equal(result.days.at(-1),"2026-11-16");
  assert.equal(result.sections.edge.unknown.reduce((a,b)=>a+b),4);
  assert.equal(result.sections.edge.ai_agent.slice(0,7).reduce((a,b)=>a+b),2);
  assert.equal(result.sections.edge.ai_agent.slice(0,30).reduce((a,b)=>a+b),3);
  assert.deepEqual(result.sections.browser.human.slice(0,3),[0,3,0]);
});

test("browser instrumentation respects existing consent and adds one isolated GA event", async () => {
  const scripts = [...layout("<p>fixture</p>").matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const analytics = scripts.find(match => match[1].includes("function startAnalytics"))[1];
  function run(consent) {
    const listeners = new Map(), timers = [], calls = [];
    const banner = { hidden:true, querySelector:() => null };
    const window = {
      location:{hash:"",pathname:"/sample"},
      localStorage:{ getItem:() => consent },
      addEventListener:(name, fn) => listeners.set(name,fn),
      removeEventListener:name => listeners.delete(name),
      setTimeout:fn => timers.push(fn),
      clearTimeout:() => {}
    };
    const document = {
      visibilityState:"visible",
      head:{appendChild:() => {}},
      getElementById:() => banner,
      querySelector:() => null,
      createElement:() => ({}),
      addEventListener:(name, fn) => listeners.set(name,fn),
      removeEventListener:name => listeners.delete(name)
    };
    vm.runInNewContext(analytics,{ window,document,navigator:{webdriver:false},fetch:async (path,init) => {
      calls.push([path,init.headers["X-Indexmod-Interaction"]]);
      return Response.json({group:init.headers["X-Indexmod-Interaction"]==="1"?"human":"unknown"});
    } });
    return {window,listeners,timers,calls};
  }
  for(const consent of ["rejected", null]) {
    const state = run(consent);
    assert.deepEqual(state.calls,[]);
    assert.equal(state.window.gtag,undefined);
    assert.equal(state.timers.length,0);
  }
  const state = run("accepted");
  state.listeners.get("pointerdown")({ isTrusted:false });
  assert.equal(state.calls.length,0);
  state.listeners.get("keydown")({ isTrusted:true,key:"Alt" });
  assert.equal(state.calls.length,0);
  state.listeners.get("pointerdown")({ isTrusted:true });
  state.timers[0]();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(state.calls,[["/_traffic_observe","1"]]);
  const events = state.window.dataLayer.map(x=>Array.from(x));
  assert.deepEqual(events.find(x=>x[0]==="config"),["config","G-RERFC3F88M"]);
  const event = events.find(x=>x[0]==="event");
  assert.equal(event[1],"indexmod_traffic_observed");
  assert.equal(JSON.stringify(event[2]),'{"indexmod_traffic_group":"human"}');
});

test("Durable Object SQL retains aggregate rows only and returns current report", async t => {
  let sqlite;
  try { sqlite = await import("node:sqlite"); } catch { return t.skip("Node runtime has no built-in SQLite"); }
  const db = new sqlite.DatabaseSync(":memory:");
  const sql = { exec(statement, ...params) {
    if (!params.length && statement.startsWith("CREATE")) { db.exec(statement); return; }
    const prepared = db.prepare(statement);
    if (statement.startsWith("SELECT")) return {toArray:() => prepared.all(...params)};
    prepared.run(...params);
  }};
  const object = new TrafficCounts({storage:{sql}});
  const hit = (path,method="POST") => object.fetch(new Request("https://traffic.internal/"+path,{method}));
  assert.equal((await hit("edge/crawler")).status,204);
  assert.equal((await hit("edge/crawler")).status,204);
  assert.equal((await hit("browser/human")).status,204);
  assert.equal((await hit("browser/not-a-class")).status,404);
  const actual = await (await hit("report","GET")).json();
  assert.equal(actual.sections.edge.crawler[0],2);
  assert.equal(actual.sections.browser.human[0],1);
  assert.deepEqual(db.prepare("PRAGMA table_info(counts)").all().map(row=>row.name),["day","kind","group_id","count"]);
});
