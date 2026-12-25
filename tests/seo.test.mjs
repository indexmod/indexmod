import {test} from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import {parse} from "../src/markdown.js";
import {buildMeta, extractDescription} from "../src/meta.js";
import {metadata, applyEditorial} from "../src/editorial.js";
import {isPlaceholder, publicLinks} from "../src/url-policy.js";
import {fixtureEnv} from "./fixtures.mjs";

const request = (url, env, options) => worker.fetch(new Request(url, options), env);
const warmSeoIndex = env => request("https://indexmod.press/_rebuild", env, {method:"POST"});

test("protocol, www, home aliases and article aliases redirect straight to final URLs", async () => {
  const env = fixtureEnv();
  assert.equal((await warmSeoIndex(env)).status,200);
  for (const host of ["http://indexmod.press", "http://www.indexmod.press", "https://www.indexmod.press", "https://indexmod.press"]) {
    for (const [path, final] of [["/sample", "/sample"], ["/home", "/"], ["/index", "/"], ["/home/", "/"], ["/old-slug", "/new-slug"]]) {
      const response = await request(host+path+"?ref=test", env, {method:"HEAD"});
      const target = "https://indexmod.press"+final+"?ref=test";
      if (host+path+"?ref=test" === target) assert.equal(response.status, 200);
      else {
        assert.equal(response.status, 301, host+path);
        assert.equal(response.headers.get("Location"), target);
        assert.equal((await request(target, env)).status, 200, "no second redirect");
      }
    }
  }
});

test("noncanonical POST redirects without writing anything", async () => {
  const env = fixtureEnv();
  const before = [...env.PAGES.files];
  const response = await request("http://www.indexmod.press/_save", env, {method:"POST",body:"{}"});
  assert.equal(response.status,301);
  assert.deepEqual([...env.PAGES.files], before);
});

test("public templates have one absolute query-free canonical and article edit actions", async () => {
  const env = fixtureEnv();
  assert.equal((await warmSeoIndex(env)).status,200);
  for (const path of ["/", "/sample", "/legal", "/тема"]) {
    const response = await request("https://indexmod.press"+path+"?utm_source=test", env);
    assert.equal(response.status,200);
    const html = await response.text();
    const canonicals = [...html.matchAll(/rel="canonical" href="([^"]+)"/g)].map(m=>m[1]);
    assert.deepEqual(canonicals, ["https://indexmod.press"+encodeURI(path)]);
    assert.match(response.headers.get("Cache-Control"),path === "/" ? /s-maxage=30\b/ : /s-maxage=3600/);
    assert.doesNotMatch(html, /href="\/(?:home(?:"|\/)|index(?:"|\/)|new-page(?:"|\/))/);
    if (path === "/sample") assert.match(html, /href="\/edit\/sample"[^>]*>\s*Edit it yourself\s*<\/a>/);
    if (path === "/тема") assert.match(html, /href="\/edit\/%D1%82%D0%B5%D0%BC%D0%B0"[^>]*>\s*Edit it yourself\s*<\/a>/);
    if (path === "/legal") assert.match(html, /href="\/edit\/legal"[^>]*>\s*Edit it yourself\s*<\/a>/);
    if (path !== "/" && path !== "/legal") {
      const articleURL = `https://indexmod.press${encodeURI(path)}`;
      assert.match(html, new RegExp(`<div class="site-brand">[\\s\\S]*?<a class="map-dot" href="https://map\\.indexmod\\.press/\\?add=${encodeURIComponent(articleURL)}"[^>]*aria-label="Map — add this article"`));
      assert.doesNotMatch(html.match(/<div class="actions">[\s\S]*?<\/div>/)?.[0] || "", /Map/);
    }
    if (path === "/") {
      assert.doesNotMatch(html, /class="map-dot"/);
      assert.match(html, /class="actions">\s*<a [^>]*href="\/new"[^>]*>New article<\/a>/);
      assert.doesNotMatch(html, /href="\/edit\//);
    }
    else assert.doesNotMatch(html, /href="\/new"/);
    if (path === "/") {
      assert.match(html, /An independent encyclopedia anyone can edit\. No account needed\./);
      assert.doesNotMatch(html, /Anyone can add or edit an article/);
    }
    if (path === "/sample") {
      assert.equal((html.match(/data-contribution-edit href=/g) || []).length, 1);
      assert.match(html, /<\/h1>[\s\S]*?<a[^>]*>Edit it yourself<\/a>/);
      assert.match(html, /rel="service-desc" href="\/.well-known\/indexmod-agent.json"/);
    }
    if (path === "/") assert.doesNotMatch(html, /href="\/(?:empty|blank|hidden|draft|missing)/);
  }
});

test("New on the home page opens the article editor", async () => {
  const response = await request("https://indexmod.press/new", fixtureEnv());
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<textarea id="md">/);
  assert.match(html, /data-contribution-editor="new"/);
  assert.match(html, /No account needed\. Changes go live when you save/);
  assert.match(html, /if\(!result\?\.ok \|\| !savedUrl\)/);
});

test("edit pages remain crawlable but always have an HTTP noindex header", async () => {
  const env = fixtureEnv();
  for (const slug of ["index", "home", "cyprus", "kazumi-mico", "sample", "missing"]) {
    const response = await request("https://indexmod.press/edit/"+slug, env, {method:"HEAD"});
    assert.equal(response.status,200);
    assert.equal(response.headers.get("X-Robots-Tag"),"noindex");
    assert.equal(response.headers.get("Cache-Control"),"no-store");
  }
  const failing = {PAGES:{async get(){throw new Error("Storage unavailable");}}};
  assert.equal((await request("https://indexmod.press/edit/sample", failing)).headers.get("X-Robots-Tag"),"noindex");
  const robots = await (await request("https://indexmod.press/robots.txt", env)).text();
  assert.doesNotMatch(robots,/^Disallow:\s*\/(edit|empty|blank)/m);
  assert.match(robots,/Sitemap: https:\/\/indexmod.press\/sitemap.xml/);
  assert.match(robots,/Write here/);
});

test("empty topics stay editable and get noindex; removed template gets 410", async () => {
  const env = fixtureEnv();
  for (const slug of ["empty", "empty-ascii", "empty-editor", "blank", "hidden", "draft"]) {
    const response = await request("https://indexmod.press/"+slug, env);
    assert.equal(response.status,200);
    assert.equal(response.headers.get("X-Robots-Tag"),"noindex",slug);
    assert.match(await response.text(),/name="robots" content="noindex/);
  }
  assert.equal((await request("https://indexmod.press/new-page",env)).status,410);
  assert.equal((await request("https://indexmod.press/not-a-page",env)).status,404);
  assert.equal(isPlaceholder("Useful article text.\n<!-- Write here... -->"),false);
  assert.equal(isPlaceholder("# Empty\n\nWrite here…"),true);
});

test("sitemap excludes legacy, service, draft, empty and missing URLs on cold and warm catalogs", async () => {
  const env = fixtureEnv();
  assert.equal((await warmSeoIndex(env)).status,200);
  for (const warmed of [false,true]) {
    if (warmed) await request("https://indexmod.press/",env);
    const xml = await (await request("https://indexmod.press/sitemap.xml",env)).text();
    const urls = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m=>m[1]);
    assert.equal(urls.length,new Set(urls).size);
    assert(urls.includes("https://indexmod.press/sample"));
    for (const url of urls) {
      assert.match(url,/^https:\/\/indexmod.press\//);
      assert.doesNotMatch(url,/\/(?:home|index|edit|new-page|empty|hidden|blank|draft|missing|old-slug)(?:$|\/|-)/);
      assert.equal((await request(url,env)).status,200);
    }
    assert.match(xml,/<lastmod>\s*2026-09-01\s*<\/lastmod>/);
  }
});

test("saving a filled topic removes noindex and restores sitemap membership", async () => {
  const env = fixtureEnv();
  await request("https://indexmod.press/",env);
  const response = await request("https://indexmod.press/_save",env,{method:"POST",body:JSON.stringify({slug:"empty", content:"---\ntitle: Filled topic\nslug: empty\n---\n\nA substantial new article describing its subject."})});
  assert.equal(response.status,200);
  const page = await request("https://indexmod.press/empty",env);
  assert.equal(page.headers.get("X-Robots-Tag"),null);
  assert.match(env.PAGES.files.get("empty.html"), /class="map-dot"/);
  const xml = await (await request("https://indexmod.press/sitemap.xml",env)).text();
  assert.match(xml,/https:\/\/indexmod.press\/empty\s*</);
});

test("editorial metadata fits limits; CMS overrides win; article content is never injected", () => {
  for (const [slug, meta] of Object.entries(metadata)) {
    assert([...meta.title+" — Indexmod"].length<=60,slug);
    assert([...meta.description].length>=140 && [...meta.description].length<=160,slug);
    const page = applyEditorial(parse("---\ntitle: Original\n---\nReal text."),slug);
    assert.equal(page.description,meta.description);
  }
  const explicit = applyEditorial(parse("---\ntitle: Original\nseo_title: CMS title\ndescription: CMS description\n---\nBody."),"karput-olga");
  assert.equal(explicit.seoTitle,"CMS title"); assert.equal(explicit.description,"CMS description");
  for (const slug of ["acne-studios","oriflame-company","unrelated-article"]) {
    const page = parse("---\ntitle: Brand\n---\nOriginal text.");
    const result = applyEditorial(page,slug);
    assert.equal(result.content,page.content);
    assert.equal(result.html,page.html);
    assert.doesNotMatch(result.html,/Questions and answers|seo-editorial-2026-09-22/);
  }
  assert.doesNotMatch(extractDescription("***Updated 2026-09-01***\n\n[Person](/person) writes books.[1]"), /Updated|\[1\]|\/person/);
  assert.equal(buildMeta({slug:"sample"}).url,"https://indexmod.press/sample");
  assert.doesNotThrow(()=>publicLinks('<a href="/%ZZ">Malformed legacy link</a>'));
});

test("legacy corpus scaffolds are noindex and absent from the sitemap and the publishing manifest, not deleted", async () => {
  const env = fixtureEnv();
  env.PAGES.files.set("legacy-outline.md", `---
title: Sample placeholder
slug: legacy-outline
---

Sample is a person relevant to Indexmod's coverage of fashion, art, design, media, and cultural geography. Sample is a painter.

## Context

General information goes here.

## Chronology

| Year | Event |
|---|---|
| 2026 | Article prepared for the Indexmod reference corpus. |`);
  await warmSeoIndex(env);
  const page = await request("https://indexmod.press/legacy-outline",env);
  assert.equal(page.status,200);
  assert.equal(page.headers.get("X-Robots-Tag"),"noindex");
  assert.match(await page.text(),/name="robots" content="noindex/);
  const home = await (await request("https://indexmod.press/",env)).text();
  assert.doesNotMatch(home,/href="\/legacy-outline"/);
  const xml = await (await request("https://indexmod.press/sitemap.xml",env)).text();
  const response = await request("https://indexmod.press/indexing-manifest.json",env);
  const manifest = await response.json();
  assert.equal(response.headers.get("X-Robots-Tag"),"noindex");
  assert.doesNotMatch(xml,/\/legacy-outline\s*</);
  assert.equal(manifest.articles.some(page => page.slug === "legacy-outline"),false);
  assert.deepEqual([...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].slice(1).map(m => m[1]),manifest.articles.map(page => page.url));
  assert(manifest.counts.templates >= 1);
});

test("finishing an editorial template updates indexing eligibility on save but does not bypass safeguards", async () => {
  const env = fixtureEnv();
  await warmSeoIndex(env);
  const save = (extra,body) => request("https://indexmod.press/_save",env,{method:"POST",body:JSON.stringify({slug:"sample",content:`---
title: Article
slug: sample
${extra}
---
${body}`})});
  const body = "The Paris journal first appeared in 1984. Its founding editor published photographic essays and artists' interviews.";
  await save("editorial_status: template",body);
  const get = () => request("https://indexmod.press/sample",env);
  const inManifest = async () => (await (await request("https://indexmod.press/indexing-manifest.json",env)).json()).articles.some(article => article.slug === "sample");
  assert.equal((await get()).headers.get("X-Robots-Tag"),"noindex");
  assert.equal(await inManifest(),false);
  await save("editorial_status: ready",body);
  assert.equal((await get()).headers.get("X-Robots-Tag"),null);
  assert.equal(await inManifest(),true);
  await save("editorial_status: ready\nrobots: noindex,follow",body);
  assert.equal((await get()).headers.get("X-Robots-Tag"),"noindex");
  assert.equal(await inManifest(),false);
  await save("editorial_status: ready","Write here...");
  assert.equal((await get()).headers.get("X-Robots-Tag"),"noindex");
  assert.equal(await inManifest(),false);
});

test("short sourced entries are not classified as templates by word count or generic See also links", () => {
  const page = parse("Aperture is a photography journal launched in 1952. It is the flagship publication of the Aperture Foundation. [1]\n\n## See also\n\n- [Photography](/photography)\n\n## Citations\n\n[1] [Aperture](https://aperture.org)");
  assert.equal(page.readiness,"ready");
  assert.equal(page.robots,"");
});


test("Indexmod starter instructions do not turn into an indexable article even when they are lengthy", () => {
  const page = parse(`---
title: A real name
slug: real-name
editorial_status: ready
---

This is a starter template for the Indexmod article **A real name**.

The article has not yet been completed. It can be finished manually in the editor.

## Minimal Markdown Guide

Use headings for main sections and subsections.`);
  assert.equal(page.readiness,"starter-template");
  assert.equal(page.robots,"noindex,follow");
});

test("homepage topic entrances promote only ready articles and preserve the alphabetical directory", async () => {
  const env = fixtureEnv({
    "adire.md": "---\ntitle: Adire & Textiles\ncreated: 2026-11-02\n---\nAdire is a Yoruba resist-dyed textile.",
    "alex-da-corte.md": "---\ntitle: Alex Da Corte\neditorial_status: template\n---\nAn article being prepared by the editors.",
    "hezi-ma.md": "---\ntitle: Hezi Ma\n---\nThis is a starter template for the Indexmod article **Hezi Ma**.\n\nThe article has not yet been completed.\n\n## Minimal Markdown Guide\n\nUse headings.",
    "research.md": "---\ntitle: Research candidate\n---\nFurther identification is needed before a reliable biography can be written.",
    "emmelines.md": "---\ntitle: Emmelines\nrobots: noindex,follow\n---\nAn exhibition space in New York."
  });
  assert.equal((await warmSeoIndex(env)).status,200);
  const html = await (await request("https://indexmod.press/",env)).text();
  const topics = html.slice(html.indexOf('aria-label="Read and contribute"'), html.indexOf('aria-label="Alphabetical index"'));
  assert.ok(topics);
  assert.doesNotMatch(html,/Browse by topic/i);
  assert.match(topics,/>Recently added<\/h2>/);
  assert.match(topics,/>On the Map<\/h2>/);
  assert.match(topics,/>Needs attention<\/h2>/);
  assert.match(topics,/<a href="\/adire"[^>]*>Adire &amp; Textiles<\/a>/);
  assert.doesNotMatch(topics,/href="\/edit\/research#attention"/);
  assert.match(topics,/<a href="\/hezi-ma"[^>]*>Hezi Ma<\/a>/);
  assert.match(topics,/href="\/edit\/hezi-ma#attention"/);
  const pinned = await request("https://indexmod.press/hezi-ma",env);
  assert.equal(pinned.headers.get("X-Robots-Tag"),"noindex");
  const xml = await (await request("https://indexmod.press/sitemap.xml",env)).text();
  assert.doesNotMatch(xml,/\/hezi-ma\s*</);
  const manifest = await (await request("https://indexmod.press/indexing-manifest.json",env)).json();
  assert.equal(manifest.articles.some(page => page.slug === "hezi-ma"),false);
  assert.doesNotMatch(topics,/\/alex-da-corte|\/nicklas-skovaard|\/emmelines/);
  const directory = html.slice(html.indexOf('aria-label="Alphabetical index"'));
  assert.match(directory,/href="\/adire"/);
  assert.doesNotMatch(directory,/href="\/(alex-da-corte|hezi-ma|research)"/);
  assert.ok(html.includes(`<strong>${manifest.articles.length}</strong> published entries`));
  assert.doesNotMatch(directory,/href="\/emmelines"/);
});

test("the public list uses the cached catalogue without scanning R2 and hides drafts", async () => {
  const env = fixtureEnv();
  await warmSeoIndex(env);
  env.PAGES.list = async () => { throw new Error("Do not enumerate bucket for public catalogue"); };
  const page = await request("https://indexmod.press/_list",env);
  assert.equal(page.status,200);
  const items = await page.json();
  assert(items.some(item => item.slug === "sample"));
  assert(!items.some(item => item.slug === "draft" || item.slug === "hidden"));
  assert.equal(page.headers.get("X-Robots-Tag"),"noindex");
});

test("errors cannot leak a stack trace and catalog unavailability is retryable", async () => {
  const empty = {PAGES:{async get(){return null;}}};
  const retry = await request("https://indexmod.press/_list",empty);
  assert.equal(retry.status,503);
  assert.equal(retry.headers.get("Retry-After"),"60");
  const broken = {PAGES:{async get(){throw new Error("sensitive storage implementation detail");}}};
  const err = await request("https://indexmod.press/sample",broken);
  assert.equal(err.status,500);
  assert.equal(await err.text(),"Internal server error");
  assert.equal(err.headers.get("Cache-Control"),"no-store");
});

test("the measured large cover gets correct responsive widths without changing the source", () => {
  const original = "https://cdn.shopify.com/s/files/1/1018/1547/files/Blackhaine.jpg?v=1763654131";
  const article = parse(`![032c cover](${original})`);
  assert.match(article.html,/srcset="[^"]+w=480&amp;q=76 480w,[^"]+w=800&amp;q=76 800w,[^"]+w=1200&amp;q=76 1200w"/);
  assert.match(article.html,/width="1600" height="2160"/);
  assert(article.html.includes(`data-source="${original}"`));
  assert.doesNotMatch(parse("![Other](https://example.com/image.jpg)").html,/srcset=/);
});

test("ready articles hide missing links only in See also, preserving their labels and current links", async () => {
  const env = fixtureEnv({
    "test-links.md": `---
title: Ready article
slug: test-links
---
[An editorial reference](/missing-reference).

## See also

- [Read sample](/sample)
- [An unfinished title](/missing-topic)
- [External source](https://example.com/example)

## Citations

[1] [Source URL](/missing-source)`
  });
  const url = "https://indexmod.press/test-links";
  const cold = await (await request(url,env)).text();
  assert.match(cold,/href="\/missing-topic"/);
  env.PAGES.files.set("index.pages.seo-v2.json",JSON.stringify([{slug:"sample",readiness:"ready"},{slug:"test-links",readiness:"ready"}]));
  // Start with a new binding to mimic another worker request after the cache interval.
  const hot = await (await request(url,{PAGES:{...env.PAGES}})).text();
  assert.match(hot,/An unfinished title/);
  assert.doesNotMatch(hot,/href="\/missing-topic"/);
  for (const href of ["/sample","/missing-reference","/missing-source","https://example.com/example"]) {
    assert(hot.includes(`href="${href}"`),href);
  }
  assert(env.PAGES.files.get("test-links.md").includes("[An unfinished title](/missing-topic)"));
});

test("verified historical article aliases redirect once and do not shadow existing articles", async () => {
  const env = fixtureEnv({"dizajn-zavod.md":"---\ntitle: Design Zavod\n---\n\nThe creative hub is in Moscow."});
  await warmSeoIndex(env);
  const old = "http://www.indexmod.press/design-zavod?ref=source";
  const redirect = await request(old,env);
  assert.equal(redirect.status,301);
  assert.equal(redirect.headers.get("Location"),"https://indexmod.press/dizajn-zavod?ref=source");
  assert.equal((await request(redirect.headers.get("Location"),env)).status,200);
  env.PAGES.files.set("design-zavod.md","---\ntitle: A separate existing article\n---\n\nText.");
  assert.equal((await request("https://indexmod.press/design-zavod",env)).status,200);
  env.PAGES.files.delete("design-zavod.md");
  env.PAGES.files.delete("dizajn-zavod.md");
  assert.equal((await request("https://indexmod.press/design-zavod",env)).status,404);
});

test("the legacy favicon redirects to the current SVG", async () => {
  for (const host of ["https://indexmod.press", "http://www.indexmod.press"]) {
    const response = await request(host + "/favicon.ico", fixtureEnv(), {method:"HEAD"});
    assert.equal(response.status, 301);
    assert.equal(response.headers.get("Location"), "https://indexmod.press/favicon.svg");
  }
});

test("image optimization falls back once and preserves real upstream failures", async () => {
  const {serveImage} = await import("../src/image-response.js");
  const source = new URL("https://cdn.shopify.com/test.jpg");
  for (const [statuses, type, expected, count] of [
    [[200], "image/jpeg", 200, 1],
    [[401,200], "image/webp", 200, 2],
    [[200,200], "text/html", 415, 2],
    [[404,404], null, 404, 2],
    [[502,410], null, 410, 2],
    [[403,403], null, 403, 2],
    [[502,503], null, 502, 2],
    [[null,null], null, 502, 2]
  ]) {
    let calls = 0;
    const fetchImage = async (url, opts) => {
      assert.equal(url, source);
      assert.equal(Boolean(opts?.cf.image), calls === 0);
      const status = statuses[calls++];
      if (!status) throw new Error("offline");
      return new Response("data", {status, headers: type ? {"Content-Type":type} : {}});
    };
    const response = await serveImage(source, {width:800}, fetchImage);
    assert.equal(response.status, expected);
    assert.equal(calls, count);
    assert.match(response.headers.get("Cache-Control"), expected === 200 ? /max-age/ : /no-store/);
    await response.text();
  }
});

test("the homepage and article footers link to On Air and Mod Chat", async () => {
  const env = fixtureEnv();
  assert.equal((await warmSeoIndex(env)).status,200);
  for (const path of ["/", "/sample"]) {
    const response = await request("https://indexmod.press" + path, env);
    assert.equal(response.status, 200);
    const footer = (await response.text()).match(/<footer class="site-footer">[\s\S]*?<\/footer>/)?.[0];
    assert.ok(footer, path);
    assert.match(footer, /<a href="https:\/\/onair\.indexmod\.press\/"[^>]*>Listen on Air<\/a>/);
    assert.match(footer, /<a href="https:\/\/mod\.indexmod\.press\/"[^>]*>Mod Chat<\/a>/);
    assert.doesNotMatch(footer, /footer-badge|XX лет/);
    assert.match(footer, /<a href="\/legal"[^>]*>Legal<\/a>/);
  }
});

import vm from "node:vm";

test("Map attribution is preserved on the single edit action; contribution analytics respects consent and excludes draft text", async () => {
  const env = fixtureEnv();
  const run = async (path, hash, consent) => {
    const html = await (await request("https://indexmod.press"+path,env)).text();
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    const action = {href:"/edit/sample",getAttribute(){ return this.href; },setAttribute(_,v){this.href=v;}};
    const editor = path === "/new" || path.startsWith("/edit/") ? {dataset:{contributionEditor:path === "/new"?"new":"edit"}} : null;
    const window = {location:{pathname:path,hash,origin:"https://indexmod.press"},localStorage:{getItem:()=>consent}};
    const document = {getElementById:()=>null, querySelector:s=>({"[data-contribution-edit]":action,"[data-contribution-editor]":editor})[s],createElement:()=>({}),head:{appendChild(){}}};
    vm.runInNewContext(scripts.at(-1)[1],{window,document,URL});
    return {window,action};
  };
  const article = await run("/sample","#from-map","rejected");
  assert.equal(article.action.href,"/edit/sample#from-map");
  assert.equal(article.window.gtag,undefined);
  assert.equal((await run("/sample","","accepted")).action.href,"/edit/sample");
  const rejected = await run("/edit/sample","#from-map","rejected");
  rejected.window.IndexmodContribution.saved("/sample");
  assert.equal(rejected.window.dataLayer,undefined);
  const approved = await run("/edit/sample","#from-map","accepted");
  approved.window.IndexmodContribution.saved("/sample?not-for-analytics=secret#anything");
  const events = JSON.parse(JSON.stringify(approved.window.dataLayer.filter(x=>x[0]==="event").map(x=>[x[1],x[2]])));
  const assistant = await run("/new","#assistant","accepted");
  const assistantEvent = JSON.parse(JSON.stringify(assistant.window.dataLayer.find(x=>x[0]==="event")[2]));
  assert.equal(assistantEvent.contribution_actor,"assistant_declared");
  assistant.window.IndexmodContribution.saved("/sample");
  assert.equal(assistant.window.dataLayer.find(x=>x[1]==="indexmod_contribution_saved")[2].contribution_actor,"assistant_declared");
  const portal = await (await request("https://indexmod.press/document-your-work",env)).text();
  const ordinaryEditor = new URL(portal.match(/<a [^>]*href="([^"]+)"[^>]*>Open the article editor<\/a>/)[1],"https://indexmod.press");
  const ordinary = await run(ordinaryEditor.pathname,ordinaryEditor.hash,"accepted");
  ordinary.window.IndexmodContribution.saved("/sample");
  const untagged = JSON.parse(JSON.stringify(ordinary.window.dataLayer.filter(x=>x[0]==="event").map(x=>[x[1],x[2]])));
  assert.deepEqual(untagged,[
    ["indexmod_contribution_opened",{contribution_source:"site",contribution_type:"new"}],
    ["indexmod_contribution_saved",{contribution_source:"site",contribution_type:"new",article_url:"https://indexmod.press/sample"}]
  ]);
  assert.deepEqual(events,[
    ["indexmod_contribution_opened",{contribution_source:"map",contribution_type:"edit",article_url:"https://indexmod.press/sample"}],
    ["indexmod_contribution_saved",{contribution_source:"map",contribution_type:"edit",article_url:"https://indexmod.press/sample"}]
  ]);
});

test("public contribution guide explicitly keeps declared actor optional", async () => {
  const response = await request("https://indexmod.press/_contribute",fixtureEnv());
  assert.equal(response.status,200);
  assert.match(response.headers.get("Content-Type"),/text\/plain/);
  assert.equal(response.headers.get("X-Robots-Tag"),"noindex");
  const guide=await response.text();
  assert.match(guide, /only submit on behalf of someone who asked you to publish/);
  assert.match(guide, /#assistant/);
  assert.match(guide, /never changes publication permissions/);
});

test("the campaign landing page is read-only, has sharing metadata, and uses the existing editor", async () => {
  const env = fixtureEnv();
  const url = "https://indexmod.press/document-your-work";
  const before = [...env.PAGES.files];
  const response = await request(url+"?utm_source=facebook", env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex");
  const html = await response.text();
  assert.match(html, /<h1>Document Your Work<\/h1>/);
  assert.match(html, /name="robots" content="noindex,follow"/);
  assert.match(html, /rel="canonical" href="https:\/\/indexmod\.press\/document-your-work"/);
  assert.match(html, /property="og:title" content="Document Your Work"/);
  assert.match(html, /property="og:image" content="https:\/\/indexmod\.press\/assets\/document-your-work-stickers\.jpg"/);
  assert.match(html, /property="og:image:type" content="image\/jpeg"/);
  assert.match(html, /property="og:url" content="https:\/\/indexmod\.press\/document-your-work"/);
  assert.match(html, /id="dyw-brief"[^>]+readonly/);
  assert.match(html, /navigator\.clipboard\.writeText\(field\.value\)/);
  assert.match(html, /href="\/new"[^>]*>Open the article editor<\/a>/);
  assert.match(html, /optionally append #assistant/);
  assert.match(html, /href="\/_contribute"/);
  assert.equal((await request(url, env, {method:"HEAD"})).status, 200);
  assert.equal((await request(url+"/?x=1", env)).headers.get("Location"), url+"?x=1");
  assert.equal((await request("http://www.indexmod.press/document-your-work/", env)).headers.get("Location"), url);
  assert.deepEqual([...env.PAGES.files], before);
});

test("editor and article actions use the shared contribution design", async () => {
  const env = fixtureEnv();
  assert.equal((await warmSeoIndex(env)).status, 200);
  const htmlFor = async (path) => (await request("https://indexmod.press" + path, env)).text();
  const [home, article, edit, create, missing, campaign] = await Promise.all(
    ["/", "/sample", "/edit/sample", "/new", "/not-a-published-title", "/document-your-work"].map(htmlFor)
  );
  for (const html of [edit, create, missing]) {
    assert.match(html, /<button class="contribution-action" type="button" onclick="save\(\)">\s*Save\s*<\/button>/);
  }
  assert.match(home, /<a class="contribution-action" href="\/new">New article<\/a>/);
  assert.match(home, /<body class="index-home">/);
  assert.doesNotMatch(article, /<body class="index-home">/);
  assert.match(home, /\.index-home \.letter \{\s*font-size:inherit;/);
  assert.match(article, /<a class="contribution-action" data-contribution-edit/);
  assert.match(article, /class="contribution-action article-task-copy"/);
  assert.doesNotMatch(article, /data-map-edit|>Agent API</);
  assert.match(edit, /class="contribution-note" data-contribution-editor="edit".*<a href="\/_contribute"/);
  assert.match(campaign, /class="contribution-action"[^>]+href="\/new"/);
  assert.match(edit, /\.alphabet, \.footer-nav, \.contribution-action,\s*\[data-contribution-editor\] \{[^}]*monospace/);
  assert.doesNotMatch(home, /\.contribution-note[^{}]*\{[^}]*font-family/);
  assert.doesNotMatch(home.match(/<main>[\s\S]*?<\/main>/)?.[0] || "", /Open Call Free subdomain 2027/);
  assert.match(home, /<footer[\s\S]*?<a class="footer-open-call" href="\/free-subdomain"[^>]*>Open Call Free subdomain 2027<\/a>/);
  assert.match(home, /\.footer-nav a\.footer-open-call \{color:#d00000;/);
  assert.match(edit, /\.contribution-action, \.contribution-note a \{[^}]*color:\s*#1a73e8;[^}]*font-weight:\s*600;[^}]*text-decoration:\s*none;/);
});

const adminHost = "https://indexmod.press";
const adminRequest = (env, path, body) => request(adminHost + path, env, {
  headers: { Authorization: "Basic " + btoa("admin:fixture-only"), "Content-Type": "application/json" },
  ...(body ? {method:"POST", body:JSON.stringify(body)} : {})
});

test("private admin displays twenty total recent entries and searches the whole catalogue with one R2 read", async () => {
  const cat = Array.from({length: 32}, (_, i) => ({
    slug: "article-" + i, title: "Article & " + i,
    created: "2026-09-01", updatedAt: Date.UTC(2026, 8, 1 + i), adminActivity: i % 2 ? "edited" : "added"
  }));
  cat.push({slug:"редкая-страница",storageSlug:"архив",title:"Редкая страница",created:"2022-01-10",draft:true});
  cat.push({slug:"legal",title:"Reserved",updatedAt:Date.UTC(2027,0,1)});
  const env = fixtureEnv({"index.pages.seo-v2.json":JSON.stringify(cat)});
  env.ADMIN_PASSWORD = "fixture-only";
  const get = env.PAGES.get;
  const reads = [];
  env.PAGES.get = async key => { reads.push(key); return get(key); };
  env.PAGES.list = async () => { throw new Error("Admin must not enumerate R2"); };
  assert.equal((await request(adminHost + "/admin/panel", env)).status,401);
  assert.deepEqual(reads, []);
  const panel = await adminRequest(env, "/admin/panel");
  const html = await panel.text();
  assert.equal(panel.headers.get("Cache-Control"), "no-store");
  assert.equal(panel.headers.get("X-Robots-Tag"), "noindex");
  assert.match(html, /class="admin-page"/);
  assert.doesNotMatch(html, /googletagmanager|Next articles|Delete selected/);
  assert.equal((html.match(/class="admin-row"/g) || []).length,20);
  assert.match(html, /Recently edited[\s\S]*Article &amp; 31[\s\S]*Recently added[\s\S]*Article &amp; 30/);
  assert.doesNotMatch(html, /data-slug="(?:article-0|legal|редкая-страница)"/);
  assert.deepEqual(reads.splice(0), ["index.pages.seo-v2.json"]);
  for (const q of ["редкая", "/редкая-страница", "архив", adminHost + "/%D1%80%D0%B5%D0%B4%D0%BA%D0%B0%D1%8F-%D1%81%D1%82%D1%80%D0%B0%D0%BD%D0%B8%D1%86%D0%B0?q=one"]) {
    const search = await adminRequest(env, "/admin/panel?q=" + encodeURIComponent(q));
    const result = await search.text();
    assert.match(result, /Showing 1 of 1 matches/);
    assert.match(result, /data-storage="архив"/);
    assert.match(result, /Редкая страница/);
    assert.deepEqual(reads.splice(0), ["index.pages.seo-v2.json"]);
  }
  const many = await (await adminRequest(env, "/admin/panel?q=article")).text();
  assert.match(many, /Showing 20 of 32 matches/);
  const none = await (await adminRequest(env, "/admin/panel?q=%3Cno%3E")).text();
  assert.match(none, /No articles found/);
  assert.match(none, /value="&lt;no&gt;"/);
});

test("admin prefers the SEO catalogue, uses a legacy fallback, and never sweeps R2 when both are missing", async () => {
  const env = fixtureEnv();
  env.ADMIN_PASSWORD = "fixture-only";
  env.PAGES.list = async () => { throw new Error("Admin must not enumerate R2"); };
  assert.match(await (await adminRequest(env, "/admin/panel?q=empty")).text(), /Old cache/);
  env.PAGES.files.delete("index.pages.json");
  assert.equal((await adminRequest(env, "/admin/panel")).status,503);
});

test("only authenticated admin operations can rename and delete fixture articles; activity survives rebuild", async () => {
  const env = fixtureEnv();
  env.ADMIN_PASSWORD = "fixture-only";
  await warmSeoIndex(env);
  const path = "/_admin/permalink";
  assert.equal((await request(adminHost + path, env, {method:"POST",body:"{}"})).status,401);
  for (const bad of ["legal", "home", "sample?query", "old-slug", "тема"]) {
    assert.ok([400,409].includes((await adminRequest(env, path, {storageSlug:"sample",permalink:bad})).status));
  }
  const newContent = "---\ntitle: Fixture article\nslug: fixture-article\ncreated: 2020-01-01\n---\n\nExample article content.";
  const publish = content => request(adminHost + "/_save", env, {method:"POST",body:JSON.stringify({content})});
  assert.equal((await publish(newContent)).status,200);
  const marker = slug => JSON.parse(env.PAGES.files.get("index.pages.seo-v2.json")).find(item => item.slug === slug)?.adminActivity;
  assert.equal(marker("fixture-article"),"added");
  await warmSeoIndex(env);
  assert.equal(marker("fixture-article"),"added");
  assert.equal((await publish(newContent + " An edit.")).status,200);
  await warmSeoIndex(env);
  assert.equal(marker("fixture-article"),"edited");
  const renamed = await adminRequest(env, path, {storageSlug:"fixture-article",permalink:"fixture-renamed"});
  assert.equal(renamed.status,200);
  assert.equal(marker("fixture-renamed"),"edited");
  assert.equal(marker("fixture-article"),undefined);
  assert.match(await (await adminRequest(env, "/admin/panel?q=fixture-renamed")).text(), /Fixture article/);
  assert.equal((await request(adminHost + "/fixture-renamed", env)).status,200);
  assert.equal((await adminRequest(env, "/_admin/delete", {storageSlug:"fixture-renamed"})).status,200);
  assert.equal(env.PAGES.files.has("fixture-renamed.md"),false);
  assert.equal(env.PAGES.files.has("fixture-renamed.html"),false);
  assert.match(await (await adminRequest(env, "/admin/panel?q=fixture-renamed")).text(), /No articles found/);
});


test("missing same-site legacy image sources return 404 from the proxy", async () => {
  const env = fixtureEnv();
  const url = "https://indexmod.press/_media?url=https://indexmod.press/images/missing.jpg&og=1&w=1200&h=630&fit=cover&q=82&format=jpeg";
  const response = await request(url, env);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(await response.text(), "Image unavailable");
});
