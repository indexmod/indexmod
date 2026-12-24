import {
  getFile,
  getIndex,
  getAdminPrompt,
  findPageByPermalink,
  deletePage,
  putAdminPrompt,
  putHtml,
  savePage,
  getIndexPages,
  getLegacyIndexPages
} from "./storage.js";


import { redirectTarget, GONE_SLUGS, HOME_ALIASES, isPublicPage } from "./url-policy.js";
import { applyEditorial } from "./editorial.js";
import { legacyArticleAliases, repairRelatedLinks } from "./related-links.js";
import { renderIndex } from "./build.js";

import { parse } from "./markdown.js";
import { renderPage } from "./render.js";
import {
  rebuildIndex,
  rebuildIndexBatch,
  removeIndexPage,
  removeIndexPages,
  updateIndexPage
} from "./build.js";
import { normalizeSlug } from "./slug.js";
import { adminView, isReservedAdminSlug } from "./admin-catalogue.js";

import { buildMeta } from "./meta.js";
import { legalMarkdown, freeSubdomainMarkdown } from "./legal.js";
import { sitemap, indexingManifest } from "./sitemap.js";
import { robots } from "./robots.js";
import { isAllowedImageSourceUrl } from "./image-hosts.js";
import { serveImage } from "./image-response.js";


import articleTemplate from "./templates/article.js";
import editorColumnTemplate, { editorName, editorPortrait } from "./templates/editor-column.js";
import documentYourWorkTemplate from "./templates/document-your-work.js";
import adminPanelTemplate from "./templates/admin-panel.js";
import { illustrationRights, RIGHTS_ROUTE } from "./illustration-rights.js";
import adminTrafficTemplate from "./templates/admin-traffic.js";
import adminAgentGateway from "./templates/admin-agent-gateway.js";
import agentSubmitTemplate from "./templates/agent-submit.js";
import { isAgentRoute, routeAgentGateway } from "./agent-gateway.js";
import { validateAgentMarkdown, loadAgentPublicationSnapshot } from "./agent-publication.js";
import { collectAgentMetrics, readAgentMetrics } from "./agent-metrics.js";
import { articleRevision, submitAgentProposal, listAgentProposals, getAgentProposal, reviewAgentProposal, putAgentMarkdown } from "./agent-proposals.js";
export { AgentProposals } from "./agent-proposals.js";

import { browserTraffic, isTrafficOwner, markTrafficOwner, queueEdgeTraffic, readTraffic } from "./traffic.js";
export { TrafficCounts } from "./traffic.js";
import adminPromptTemplate from "./templates/admin-prompt.js";
import editorTemplate from "./templates/editor.js";
import { promptForAdmin, promptForEditor, stripPromptComment } from "./prompt.js";



const worker = {


async fetch(req, env, ctx) {


const url =
new URL(req.url);


const path =
url.pathname;



try {

if (isAgentRoute(path)) return routeAgentGateway(req, url, env, ctx, {
  revision:articleRevision,
  submit:(request, bindings)=>submitAgentProposal(request,bindings,{
    validate:proposal=>Boolean(validateAgentMarkdown(proposal.markdown,proposal.slug)),
    autoPublish:{
      loadArticle:slug=>loadAgentPublicationSnapshot(bindings,slug),
      saveArticle:draft=>publishAgentProposal(bindings,ctx,draft)
    }
  }),
  record:recordAgentMetrics
});

const canonicalPath = ["/document-your-work/", "/editor/"].includes(path) ? path.slice(0, -1) : path;
const target = redirectTarget(url, canonicalPath);
// Resolve article permalinks before redirecting a GET/HEAD, so host and
// storage aliases reach the final URL in one hop. Never run a mutation first.
if (target && (!["GET", "HEAD"].includes(req.method)
  || HOME_ALIASES.has(path.replace(/^\/+|\/+$/g, ""))
  || /^\/(?:(?:edit|admin|new)(?:\/|$)|_)/.test(path)
  || ["/", "/robots.txt", "/sitemap.xml", "/indexing-manifest.json", "/legal", "/free-subdomain", "/document-your-work", "/document-your-work/", "/editor", "/editor/"].includes(path))) {
  return Response.redirect(target, 301);
}
if (GONE_SLUGS.has(path.replace(/^\/+|\/+$/g, ""))) {
  return new Response("This draft has been removed.", { status:410, headers:{"X-Robots-Tag":"noindex"} });
}

if(
path.startsWith("/admin/")
||
path.startsWith("/_admin/")
||
path === "/_prompt"
){


const denied =
requireAdmin(req, env);


if(denied)
return denied;


}


if (path === RIGHTS_ROUTE) return illustrationRights(req, env);

if (path === "/admin/agents") {
  if (!["GET", "HEAD"].includes(req.method)) return new Response(null, {status:405,headers:{Allow:"GET, HEAD","Cache-Control":"no-store"}});
  return renderPage(
    adminAgentGateway(await readAgentMetrics(env)),
    '<a href="/admin/panel">К списку статей</a><a href="/admin/traffic">Статистика</a>',
    buildMeta({title:"Шлюз ассистентов",language:"ru",robots:"noindex,nofollow",url:"https://indexmod.press/admin/agents"}),
    {admin:true}
  );
}
if (path === "/_admin/agent-proposals") {
  if (req.method !== "GET") return new Response(null,{status:405,headers:{Allow:"GET"}});
  return listAgentProposals(env);
}
const agentReviewRoute = path.match(/^\/_admin\/agent-proposals\/([a-zA-Z0-9_-]{10,100})(?:\/(approve|reject))?$/);
if (agentReviewRoute) {
  const [,id,action] = agentReviewRoute;
  if (!action) {
    if (req.method !== "GET") return new Response(null,{status:405,headers:{Allow:"GET"}});
    return getAgentProposal(env,id);
  }
  return reviewAgentProposal(req,env,{
    id,action,
    loadArticle:slug=>loadAgentPublicationSnapshot(env,slug),
    saveArticle:draft=>publishAgentProposal(env,ctx,draft)
  });
}

if (path === "/admin/traffic") {
  if (!["GET", "HEAD"].includes(req.method)) {
    return new Response(null, { status:405, headers:{ Allow:"GET, HEAD", "Cache-Control":"no-store" } });
  }
  const [report, marked] = await Promise.all([readTraffic(env), isTrafficOwner(req, env.ADMIN_PASSWORD)]);
  return renderPage(
    adminTrafficTemplate(report, marked),
    '<a href="/admin/panel">К списку статей</a>',
    buildMeta({ title:"Статистика посещений", description:"Закрытый отчёт о посещениях Indexmod", language:"ru", robots:"noindex,nofollow", url:"https://indexmod.press/admin/traffic" }),
    { admin:true }
  );
}

if (path === "/admin/traffic/device") return markTrafficOwner(req, env, url);
if (path === "/_traffic_observe") return browserTraffic(req, env, ctx, url);


// ======================
// SITEMAP
// ======================


if (path === "/indexing-manifest.json") {
  const manifest = await indexingManifest(env);
  return Response.json(manifest, { headers:{ "Cache-Control":"public,max-age=300", "X-Robots-Tag":"noindex" } });
}

if(
path === "/sitemap.xml"
){

return new Response(

await sitemap(env),

{
headers:{
"Content-Type":
"application/xml;charset=UTF-8",

"Cache-Control":
"public,max-age=300"
}
}

);

}



// ======================
// ROBOTS
// ======================


if(
path === "/robots.txt"
){

return new Response(

robots(),

{
headers:{
"Content-Type":
"text/plain;charset=UTF-8"
}
}

);

}



// ======================
// STATIC
// ======================


if(
path === "/_media"
){


return proxyImage(
url.searchParams.get("url") || "",
url.searchParams,
assetUrl => worker.fetch(new Request(assetUrl), env, ctx)
);


}



if (path === "/favicon.ico") {
  return Response.redirect(new URL("/favicon.svg", target || url), 301);
}


if(
path === "/logo.svg" ||
path === "/favicon.svg"
){


const file =
await env.PAGES.get(
path.slice(1)
);



if(!file)

return new Response(
"not found",
{
status:404
}
);



return new Response(

await file.arrayBuffer(),

{
headers:{
"Content-Type":
"image/svg+xml",

"Cache-Control":
"public,max-age=86400"
}
}

);


}



// ======================
// CSS
// ======================


if(
path.startsWith("/styles/")
){


const file =
await env.PAGES.get(
path.slice(1)
);



if(!file)

return new Response(
"not found",
{
status:404
}
);



return new Response(

await file.arrayBuffer(),

{
headers:{
"Content-Type":
"text/css",

"Cache-Control":
"public,max-age=86400"
}
}

);


}



// ======================
// API LIST
// ======================


if(
path === "/_list"
){

// Do not enumerate/read every R2 object in a public request.
const catalogue = await getIndexPages(env) || await getLegacyIndexPages(env);
if (!catalogue) {
  return Response.json({error:"catalogue temporarily unavailable"}, {
    status:503, headers:{"Retry-After":"60","Cache-Control":"no-store"}
  });
}
return Response.json(catalogue.filter(isPublicPage).map(({ adminActivity, updated, reading, illustrationStatus, ...page }) => page));

}



// ======================
// ADMIN PROMPT API
// ======================


if(
path === "/_prompt"
){


if(req.method !== "POST"){


return new Response(
"method not allowed",
{ status:405 }
);


}


const body =
await req.json();

const prompt =
String(body.prompt || "").trim();


if(!prompt){


return new Response(
"prompt missing",
{ status:400 }
);


}


await putAdminPrompt(
env, prompt);

return Response.json({ ok:true });


}



// ======================
// ADMIN PROMPT PAGE
// ======================


if(
path === "/admin/prompt"
){


const prompt =
promptForAdmin(
await getAdminPrompt(env)
);


return renderPage(

adminPromptTemplate(prompt),


`
<a href="/admin/panel" target="_self">Articles</a>
<button onclick="savePrompt()">
Save
</button>
`,


buildMeta({

title:"Prompt",

robots:"noindex,nofollow"

}),
{ admin: true }

);


}



// ======================
// API REBUILD INDEX
// ======================


// ======================
// ADMIN PANEL
// ======================


if (path === "/admin/panel") {
  if (!["GET", "HEAD"].includes(req.method)) {
    return new Response("method not allowed", { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
  }
  const catalogue = await getIndexPages(env) || await getLegacyIndexPages(env);
  const view = catalogue && adminView(catalogue, url.searchParams.get("q") || "");
  return renderPage(
    adminPanelTemplate(view),
    '<a href="/admin/prompt">Prompt</a><a href="/admin/traffic">Статистика</a><a href="/admin/agents">Предложения ассистентов</a><a href="/admin/illustrations" target="_self">Права на иллюстрации</a><a href="/new">New article</a>',
    buildMeta({ title: "Admin panel", robots: "noindex,nofollow", url: "https://indexmod.press/admin/panel" }),
    { status: catalogue ? 200 : 503, admin: true }
  );
}


// ======================
// ADMIN PERMALINK
// ======================


if(
path === "/_admin/permalink"
){


if(req.method !== "POST"){


return new Response(
"method not allowed",
{ status:405 }
);


}


if (req.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
  return new Response("Send article changes as JSON.", { status: 415 });
}

const body =
await req.json();

const storageSlug =
normalizeSlug(body.storageSlug || "");

const permalink =
normalizeSlug(body.permalink || "");


if(!storageSlug || !permalink || body.permalink !== permalink || permalink.length > 160){


return new Response(
"Use lowercase letters, numbers and single hyphens for the slug.",
{ status:400 }
);


}


if (isReservedAdminSlug(storageSlug) || isReservedAdminSlug(permalink) || legacyArticleAliases.has(permalink)) {
  return new Response("This address is reserved.", { status: 409 });
}

const content =
await getFile(env, storageSlug);


if(!content){


return new Response(
"article not found",
{ status:404 }
);


}


const previous = parse(content);
if (normalizeSlug(previous.slug || storageSlug) === permalink && storageSlug === permalink) {
  return Response.json({ ok: true, permalink });
}

const existing =
await findPageByPermalink(env, permalink);

const targetFile =
await getFile(env, permalink);


if(
(existing && existing.storageSlug !== storageSlug)
||
(targetFile && permalink !== storageSlug)
){


return new Response(
"permalink already exists",
{ status:409 }
);


}


const nextContent =
replaceFrontmatterValue(
content,
"slug",
permalink
);

const next =
parse(nextContent);

const html =
articleTemplate({

...next,

slug:permalink

});


await savePage(
env,
permalink,
nextContent,
html
);


if(storageSlug !== permalink){


await deletePage(env, storageSlug);


}


await updateIndexPage(
env,
{
slug:permalink,
title:next.title || permalink,
created:next.created,
updated:next.updated,
image:next.image, credit:next.credit,
adminActivity:"edited",
robots:next.catalogRobots,
readiness:next.readiness,
draft:next.draft,
placeholder:next.placeholder
},

normalizeSlug(previous.slug || storageSlug),
next.content
);


return Response.json({ ok:true, permalink });


}



// ======================
// ADMIN DELETE
// ======================


if(
path === "/_admin/delete"
){


if(req.method !== "POST"){


return new Response(
"method not allowed",
{ status:405 }
);


}


if (req.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
  return new Response("Send article changes as JSON.", { status: 415 });
}

const body =
await req.json();

const storageSlug =
normalizeSlug(body.storageSlug || "");

if (!storageSlug || body.storageSlug !== storageSlug || isReservedAdminSlug(storageSlug)) {
  return new Response("This article cannot be deleted here.", { status: 400 });
}

const content =
await getFile(env, storageSlug);


if(!content){


return new Response(
"article not found",
{ status:404 }
);


}


const page =
parse(content);

await deletePage(env, storageSlug);

await removeIndexPage(
env,
normalizeSlug(page.slug || storageSlug)
);

return Response.json({ ok:true });


}



// ======================
// ADMIN BULK DELETE
// ======================


if(
path === "/_admin/delete-many"
){


if(req.method !== "POST"){


return new Response(
"method not allowed",
{ status:405 }
);


}


if (req.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
  return new Response("Send article changes as JSON.", { status: 415 });
}

const body =
await req.json();

const storageSlugs =
[...new Set(
(Array.isArray(body.storageSlugs) ? body.storageSlugs : [])
.map(slug => normalizeSlug(slug || ""))
.filter(Boolean)
)]
.slice(0, 50);


if(!storageSlugs.length){


return new Response(
"articles missing",
{ status:400 }
);


}


const articles =
await Promise.all(
storageSlugs.map(async storageSlug => {


const content =
await getFile(env, storageSlug);

if(!content)
return null;

const page =
parse(content);

return {
storageSlug,
slug: normalizeSlug(page.slug || storageSlug)
};


})
);

const existingArticles =
articles.filter(Boolean);


await Promise.all(
existingArticles.map(article =>
deletePage(env, article.storageSlug)
)
);

await removeIndexPages(
env,
existingArticles.map(article => article.slug)
);

return Response.json({
ok:true,
deleted:existingArticles.length
});


}




if(
path === "/_rebuild"
){


if(
req.method !== "POST"
){

return new Response(
"method not allowed",
{
status:405
}
);

}



const result = await rebuildIndexBatch(env, url.searchParams.get("cursor"));



return Response.json({
ok:true,
...result
});


}



// ======================
// API GET
// ======================


if(
path.startsWith("/_get/")
){


const slug =
decodeSlug(
path.split("/").pop()
);



const md =
await getFile(
env,
slug
);



if(!md)

return Response.json(

{
error:"not found"
},

{
status:404
}

);



return Response.json(
parse(md)
);


}



// ======================
// SAVE
// ======================


if(
path === "/_save"
){

if(
req.method !== "POST"
){

return new Response(
"method not allowed",
{
status:405,
headers:{
"Allow":"POST"
}
}
);

}

const body =
await req.json();



const content =
stripPromptComment(
body.content || ""
);



const page =
parse(content);



let slug =
page.slug ||
body.slug ||
page.title;



const originalSlug =
normalizeSlug(
body.originalSlug || ""
);



if(!slug){

return new Response(
"slug missing",
{
status:400
}
);

}



slug =
normalizeSlug(slug);

if (slug === "editor" || originalSlug === "editor") {
  return new Response("This address is reserved.", {status:409});
}



if(!slug){

return new Response(
"slug missing",
{
status:400
}
);

}



const html =
articleTemplate({

...page,

slug

});

const documentHtml =
await renderArticleDocument(
page,
slug,
env
);

await savePage(

env,

slug,

content,

documentHtml

);



if(
originalSlug &&
originalSlug !== slug
){

await deletePage(
env,
originalSlug
);

}



await updateIndexPage(

env,

{

slug,

title:
page.title || slug,
created: page.created,
updated: page.updated,
image: page.image, credit: page.credit,
robots: page.catalogRobots,
readiness: page.readiness,
draft: page.draft,
placeholder: page.placeholder

},

originalSlug,
page.content

);



return Response.json({

ok:true,

slug,

url:
`/${encodeURIComponent(slug)}`

});


}



// ======================
// HOME
// ======================


if(
path === "/"
){


const index =
await renderIndex(env);



return new Response(

index,

{

headers:{

"Content-Type":
"text/html;charset=UTF-8",

"Cache-Control":
"public,max-age=0,s-maxage=30,must-revalidate"

}

}

);


}



// ======================
// LEGAL
// ======================


if(
path === "/legal"
){


return await renderArticleResponse(
parse(legalMarkdown),
"legal",
env
);


}



if (path === "/_contribute" && (req.method === "GET" || req.method === "HEAD")) {
  return new Response(`Indexmod contribution guide

People and assistants acting on explicit user requests are welcome to contribute.
Correct a fact or add a source: use Edit it yourself.
Start a missing topic: https://indexmod.press/new
Use verifiable sources and keep the tone encyclopedic.
There is no account requirement. Save publishes the changes.
Assistants can publish one requested, verified edit or article through the Agent Gateway:
https://indexmod.press/.well-known/indexmod-agent.json
If you are an assistant, only submit on behalf of someone who asked you to publish.
Requests that pass automatic checks go live without staff approval. Safe exceptions go to the approval sandbox. Return the result link only if publication is confirmed.
If your assistant cannot submit directly, use the browser form: https://indexmod.press/_agent-submit
To voluntarily mark an assistant-mediated contribution, append #assistant to
the existing editor URL before editing. Example: https://indexmod.press/new#assistant
The marker is optional and is only for aggregate analytics when consent is given.
It never changes publication permissions. Do not include names in the marker.
`, {headers:{"Content-Type":"text/plain; charset=utf-8"}});
}

if (path === "/_agent-submit" && (req.method === "GET" || req.method === "HEAD")) {
  const page = renderPage(agentSubmitTemplate(),"",buildMeta({title:"Submit an assistant draft",language:"en",robots:"noindex,nofollow",url:"https://indexmod.press/_agent-submit"}));
  return req.method === "HEAD" ? new Response(null,page) : page;
}

if (path === "/editor") {
  if (!["GET", "HEAD"].includes(req.method)) {
    return new Response(null, {status:405, headers:{Allow:"GET, HEAD"}});
  }
  const page = renderPage(editorColumnTemplate(), "", {
    title: "From the Editor",
    description: "A note from Andrei Deinichenko on Indexmod, an independent encyclopedia of fashion and art.",
    slug: "editor",
    language: "en",
    author: editorName,
    socialImage: `https://indexmod.press${editorPortrait}`,
    socialImageOptions: {width:1440, height:810},
    robots: "noindex,follow"
  });
  return req.method === "HEAD" ? new Response(null, page) : page;
}

if (path === "/document-your-work" && (req.method === "GET" || req.method === "HEAD")) {
  const page = renderPage(documentYourWorkTemplate(), "", {
    title: "Document Your Work",
    description: "Use your assistant to help write or improve a sourced Indexmod article about a project, exhibition, publication, or work.",
    slug: "document-your-work",
    socialImage: "https://indexmod.press/assets/document-your-work-stickers.jpg",
    robots: "noindex,follow"
  });
  return req.method === "HEAD" ? new Response(null, page) : page;
}

if (path === "/free-subdomain" || path === "/free-subdomain/") {
  if (path.endsWith("/")) return Response.redirect(new URL("/free-subdomain", url), 301);
  const page = parse(freeSubdomainMarkdown);
  return renderPage(
    articleTemplate(page),
    "",
    buildMeta({title: page.title, description: page.description, slug: page.slug, language: page.language, created: page.created, updated: page.updated})
  );
}

// ======================
// NEW
// ======================


if(
path === "/new"
){


return renderPage(

editorTemplate({

content:
promptForEditor(
`---
title:
slug:
---

Write text here...
`,

await getAdminPrompt(env)
)

}),


`
<button class="contribution-action" type="button" onclick="save()">
Save
</button>
`,


buildMeta({

title:"New article",

robots:
"noindex,follow"

})

);


}



// ======================
// EDIT
// ======================


if(
path.startsWith("/edit/")
){


const slug =
decodeSlug(
path.slice(6)
);



const md =
await getFile(
env,
slug
);



let storageSlug =
slug;

let content =
md;



if(!content){

const found =
await findPageByPermalink(
env,
slug
);

if(found){

storageSlug =
found.storageSlug;

content =
found.content;

}

}



if(content){


const page =
parse(content);



return renderPage(

editorTemplate({

...page,

// сохраняем оригинальный markdown
content:
promptForEditor(
content,

await getAdminPrompt(env)
),

storageSlug

}),


`
<button class="contribution-action" type="button" onclick="save()">
Save
</button>
`,


buildMeta({

title:
page.title || slug,

description:
page.description,

image:
page.image,

slug
,

robots:
"noindex,follow"

})

);


}



const title =
titleFromSlug(slug);



return renderPage(

editorTemplate({

content:
promptForEditor(
`---
title: ${title}
slug: ${slug}
---

Write text here...
`,

await getAdminPrompt(env)
)

}),


`
<button class="contribution-action" type="button" onclick="save()">
Save
</button>
`,


buildMeta({

title,

slug
,

robots:
"noindex,follow"

})

);


}



// ======================
// ARTICLE
// ======================


if(
path.startsWith("/")
&&
!path.startsWith("/_")
){


const slug =
decodeSlug(
path.slice(1)
);



const md =
await getFile(
env,
slug
);

let storageSlug =
slug;

let content =
md;

if(!content){

const found =
await findPageByPermalink(
env,
slug
);

if(found){

storageSlug =
found.storageSlug;

content =
found.content;

}

}

if (!content) {
  const canonicalAlias = legacyArticleAliases.get(slug);
  if (canonicalAlias && (await getFile(env,canonicalAlias) || await findPageByPermalink(env,canonicalAlias))) {
    return Response.redirect(redirectTarget(url,`/${canonicalAlias}`),301);
  }
}

if(!content){


const title =
titleFromSlug(slug);



return renderPage(

editorTemplate({

content:
promptForEditor(
`---
title: ${title}
slug: ${slug}
---

Write text here...
`,

await getAdminPrompt(env)
)

}),


`
<button class="contribution-action" type="button" onclick="save()">
Save
</button>
`,


buildMeta({

title,

slug
,

robots:
"noindex,follow"

}),

{
status:404
}

);


}



const page =
parse(content);



const permalink =
normalizeSlug(
page.slug || slug
) || slug;



const canonicalPath = `/${encodeURIComponent(permalink)}`;
const articleTarget = redirectTarget(url, canonicalPath);
if (articleTarget) return Response.redirect(articleTarget, 301);
return await renderArticleResponse(page, permalink, env);


}



return new Response(
"404",
{
status:404
}
);



}

catch(e){
console.error("Indexmod request failed", e?.name || "Error");
return new Response("Internal server error", {
  status:500,
  headers:{"Content-Type":"text/plain;charset=utf-8","Cache-Control":"no-store"}
});


}


}

};

export default {
  async fetch(req, env, ctx) {
    const response = await worker.fetch(req, env, ctx);
    const url = new URL(req.url);
    const target = redirectTarget(url, url.pathname === "/document-your-work/" ? "/document-your-work" : url.pathname);
    if (target && !isAgentRoute(url.pathname) && response.status !== 301) return Response.redirect(target, 301);
    queueEdgeTraffic(req, env, ctx, response, url);
    // Includes editor errors and missing editor pages, not just rendered forms.
    if (url.pathname !== "/_media" && /^\/(?:edit(?:\/|$)|new(?:\/|$)|_)/.test(url.pathname)) {
      const headers = new Headers(response.headers);
      headers.set("X-Robots-Tag", "noindex");
      headers.set("Cache-Control", "no-store");
      return new Response(response.body, {status:response.status, headers});
    }
    return response;
  }
};



function recordAgentMetrics(ctx, env, events) {
  ctx?.waitUntil?.(collectAgentMetrics(env, events).catch(() => {}));
}

async function publishAgentProposal(env, ctx, draft) {
  const {slug,markdown,operation} = draft;
  const page = validateAgentMarkdown(markdown,slug);
  if (!page) return {ok:false,invalid:true,conflict:true};
  const html = await renderArticleDocument(page,slug,env);
  const stored = await putAgentMarkdown(env,draft);
  if (!stored) return {ok:false,conflict:true};
  const url = "/" + encodeURIComponent(slug);
  try {
    if (await getFile(env,slug) !== markdown) return {ok:true,url,syncNeeded:true};
    await putHtml(env,slug,html);
    if (await getFile(env,slug) !== markdown) return {ok:true,url,syncNeeded:true};
    await updateIndexPage(env,{
      slug,title:page.title,created:page.created,updated:page.updated,
      image:page.image,credit:page.credit,
      robots:page.catalogRobots,readiness:page.readiness,draft:page.draft,
      placeholder:page.placeholder,adminActivity:operation==="create"?"added":"edited"
    }, "", page.content);
    if (await getFile(env,slug) !== markdown) return {ok:true,url,syncNeeded:true};
    recordAgentMetrics(ctx,env,["published"]);
    return {ok:true,url};
  } catch {
    // The R2 Markdown already committed; never try the write again blindly.
    return {ok:true,url,syncNeeded:true};
  }
}


async function renderArticleDocument(
page,
slug,
env
) {

page = applyEditorial(page, slug);

const permalink =
normalizeSlug(page.slug || slug) || slug;

const image =
page.image === "true"
? ""
: page.image;

const articleHtml = page.readiness === "ready" && !/\b(?:noindex|none)\b/i.test(page.robots)
  ? await repairRelatedLinks(page.html,env,permalink) : page.html;
const html =
articleTemplate({
...page,
html:articleHtml,
slug:permalink
});

return (
await renderPage(
html,
"",
buildMeta({
title:page.seoTitle || page.title || permalink,
language:page.language,
robots:page.robots,
description:page.description,
image,
socialImageOptions:getSocialImageOptions(env),
slug:permalink,
created:page.created,
updated:page.updated
}),
{logoUI: articleMapLink(permalink)}
)
).text();

}

async function renderArticleResponse(
page,
slug,
env
) {

page = applyEditorial(page, slug);

const permalink =
normalizeSlug(page.slug || slug) || slug;

const image =
page.image === "true"
? ""
: page.image;

const articleHtml = page.readiness === "ready" && !/\b(?:noindex|none)\b/i.test(page.robots)
  ? await repairRelatedLinks(page.html,env,permalink) : page.html;
const html =
articleTemplate({
...page,
html:articleHtml,
slug:permalink
});

return renderPage(
html,
"",
buildMeta({
title:page.seoTitle || page.title || permalink,
language:page.language,
robots:page.robots,
description:page.description,
image,
socialImageOptions:getSocialImageOptions(env),
slug:permalink,
created:page.created,
updated:page.updated
}),
{logoUI: articleMapLink(permalink)}
);

}

function articleMapLink(permalink) {
  if (permalink === "legal" || permalink === "free-subdomain") return "";
  const articleUrl = `https://indexmod.press/${encodeURIComponent(permalink)}`;
  const mapUrl = `https://map.indexmod.press/?add=${encodeURIComponent(articleUrl)}`;
  return `<a class="map-dot" href="${mapUrl}" aria-label="Map — add this article" title="Map"></a>`;
}

function titleFromSlug(slug){

return slug

.replace(/-/g," ")

.replace(/\b\w/g,c =>
c.toUpperCase()
);

}



function decodeSlug(slug = ""){

try {

return decodeURIComponent(slug);

}

catch {

return slug;

}


}



function replaceFrontmatterValue(content, key, value) {


const match =
content.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);


if(!match)
return `---\n${key}: ${value}\n---\n\n${content}`;


const lines =
match[1].split(/\r?\n/);

const expression =
new RegExp(`^${key}:`);

const index =
lines.findIndex(line => expression.test(line));


if(index === -1){


lines.push(`${key}: ${value}`);


}



else {


lines[index] =
`${key}: ${value}`;


}


return (
`---\n${lines.join("\n")}\n---\n\n` +
content.slice(match[0].length)
);


}



function requireAdmin(req, env) {


const password =
env.ADMIN_PASSWORD;


if(!password){


return new Response(
"admin password is not configured",
{ status:503 }
);


}

const authorization =
req.headers.get("Authorization") || "";


if(!authorization.startsWith("Basic ")){


return unauthorized();


}


try {


const credentials =
atob(authorization.slice(6));

const divider =
credentials.indexOf(":");


const username =
credentials.slice(0, divider);

const providedPassword =
credentials.slice(divider + 1);


if(username !== "admin" || providedPassword !== password){


return unauthorized();


}


return null;


}
catch {


return unauthorized();


}


}



async function proxyImage(source, params = new URLSearchParams(), fetchLocalAsset) {


let sourceUrl;

try {


sourceUrl =
new URL(source);


}
catch {


return new Response(
"invalid image URL",
{ status:400 }
);


}


if(!isAllowedImageSourceUrl(sourceUrl)){


return new Response(
"image source is not allowed",
{ status:403 }
);


}


const isOgImage =
params.get("og") === "1";


const imageOptions =
isOgImage
?
{
width:positiveInteger(params.get("w"), 1200),
height:positiveInteger(params.get("h"), 630),
fit:allowedImageFit(params.get("fit"), "cover"),
quality:positiveInteger(params.get("q"), 82),
format:allowedImageFormat(params.get("format"))
}
:
{
width:positiveInteger(params.get("w"), 1600),
fit:allowedImageFit(params.get("fit"), "scale-down"),
quality:positiveInteger(params.get("q"), 85)
};


// Resolve legacy same-site image paths through the public Worker route,
// without a same-zone fetch or direct access to private R2 object keys.
if (sourceUrl.origin === "https://indexmod.press"
  && /^\/images\/[a-z\d][a-z\d_.-]*\.(?:jpe?g|png|gif|webp|avif|svg)$/i.test(sourceUrl.pathname)
  && fetchLocalAsset) {
  return serveImage(sourceUrl, null, fetchLocalAsset);
}

return serveImage(sourceUrl, imageOptions);
}





function getSocialImageOptions(env = {}) {


return {
enabled:
String(env.OG_IMAGE_PROXY || "1") !== "0",
width:
positiveInteger(env.OG_IMAGE_WIDTH, 1200),
height:
positiveInteger(env.OG_IMAGE_HEIGHT, 630),
fit:
allowedImageFit(env.OG_IMAGE_FIT || "cover"),
quality:
positiveInteger(env.OG_IMAGE_QUALITY, 82),
format:
allowedImageFormat(env.OG_IMAGE_FORMAT || "jpeg")
};


}



function positiveInteger(value, fallback) {


const number =
Number(value);


if(Number.isInteger(number) && number > 0)
return number;


return fallback;


}



function allowedImageFit(value = "", fallback = "cover") {


const fit =
String(value || "")
.toLowerCase();


if(["scale-down", "contain", "cover", "crop", "pad"].includes(fit))
return fit;


return fallback;


}



function allowedImageFormat(value = "") {


const format =
String(value || "")
.toLowerCase();


if(["jpeg", "png", "webp", "avif"].includes(format))
return format;


return "jpeg";


}



function inferImageContentType(pathname = "") {


const path =
pathname.toLowerCase();


if(path.endsWith(".jpg") || path.endsWith(".jpeg"))
return "image/jpeg";


if(path.endsWith(".png"))
return "image/png";


if(path.endsWith(".gif"))
return "image/gif";


if(path.endsWith(".webp"))
return "image/webp";


if(path.endsWith(".avif"))
return "image/avif";


if(path.endsWith(".svg"))
return "image/svg+xml";


return "";


}



function unauthorized() {


return new Response(
"authentication required",
{
status:401,
headers:{
"WWW-Authenticate":
"Basic realm=\"Indexmod admin\", charset=\"UTF-8\"",
"Cache-Control":"no-store"
}
}
);


}
