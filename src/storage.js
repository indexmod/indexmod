import { illustrationStatus } from "./illustration-status.js";
import { readingSignals } from "./selected-reading.js";
// ===============================
// R2 STORAGE
// ===============================

import { normalizeSlug } from "./slug.js";
import { classifyReadiness } from "./readiness.js";
import { isPublicPage, isPlaceholder } from "./url-policy.js";


const mdFile = (slug) =>
  `${slug}.md`;


const htmlFile = (slug) =>
  `${slug}.html`;


const indexMetaFile =
"index.meta.json";


const indexPagesFile =
"index.pages.seo-v2.json";

const legacyIndexPagesFile =
"index.pages.json";

const buildingIndexPagesFile =
"index.pages.seo-v2.build.json";


const promptFile =
"admin-prompt.txt";



// ===============================
// GET MARKDOWN
// ===============================


export async function getFile(
  env,
  slug
) {

  const obj =
    await env.PAGES.get(
      mdFile(slug)
    );


  return obj
    ? await obj.text()
    : null;

}



// ===============================
// GET HTML CACHE
// ===============================


export async function getHtml(
  env,
  slug
) {

  const obj =
    await env.PAGES.get(
      htmlFile(slug)
    );


  return obj
    ? await obj.text()
    : null;

}



// ===============================
// GET INDEX CACHE
// ===============================


export async function getIndex(
  env
) {

  const obj =
    await env.PAGES.get(
      "index.html"
    );


  return obj
    ? await obj.text()
    : null;

}



// ===============================
// ADMIN PROMPT
// ===============================


export async function getAdminPrompt(env) {


const obj =
await env.PAGES.get(promptFile);


return obj
? await obj.text()
: null;


}



export async function putAdminPrompt(env, prompt) {


await env.PAGES.put(

promptFile,

prompt,

{

httpMetadata:{

contentType:
"text/plain;charset=UTF-8"

}

}

);


}



// ===============================
// GET INDEX META
// ===============================


export async function getIndexMeta(
  env
) {


const obj =
await env.PAGES.get(
  indexMetaFile
);


if(!obj)
return null;


try {


return JSON.parse(
await obj.text()
);


}
catch {


return null;


}


}



// ===============================
// SAVE MARKDOWN
// ===============================


export async function putFile(
  env,
  slug,
  content
) {


await env.PAGES.put(

mdFile(slug),

content

);


}



// ===============================
// SAVE HTML
// ===============================


export async function putHtml(
  env,
  slug,
  html
) {


await env.PAGES.put(

htmlFile(slug),

html

);


}



// ===============================
// SAVE INDEX
// ===============================


export async function putIndex(
  env,
  html
) {


await env.PAGES.put(

"index.html",

html,

{

httpMetadata:{

contentType:
"text/html;charset=UTF-8"

}

}

);


}



// ===============================
// SAVE INDEX META
// ===============================


export async function putIndexMeta(
  env,
  meta
) {


await env.PAGES.put(

indexMetaFile,

JSON.stringify(meta),

{

httpMetadata:{

contentType:
"application/json;charset=UTF-8"

}


}


);


}



// ===============================
// INDEX PAGE LIST
// ===============================


export async function getIndexPages(
  env
) {


const obj =
await env.PAGES.get(indexPagesFile);


if(!obj)
return null;


try {


const pages =
JSON.parse(await obj.text());


return Array.isArray(pages)
? pages
: null;


}


catch {


return null;


}


}


export async function getLegacyIndexPages(env) {
  const obj = await env.PAGES.get(legacyIndexPagesFile);
  if (!obj) return null;
  try {
    const pages = JSON.parse(await obj.text());
    return Array.isArray(pages) ? pages : null;
  } catch {
    return null;
  }
}


export async function rebuildIndexPagesBatch(
  env,
  cursor = null
) {

const result = await env.PAGES.list({
  limit: 100,
  ...(cursor ? { cursor } : {})
});

const markdownObjects = result.objects.filter(object =>
  object.key.endsWith(".md") &&
  !object.key.includes("/") &&
  ![
    "index.html.md",
    "sitemap.xml.md",
    "robots.txt.md"
  ].includes(object.key)
);

const batch = await Promise.all(markdownObjects.map(async object => {
  const storageSlug = object.key.slice(0, -3);
  const md = await getFile(env, storageSlug);
  const parsed = parseFrontmatter(md || "");
  const slug = normalizeSlug(parsed.slug || storageSlug) || storageSlug;

  const readiness = isPlaceholder(parsed.content) ? "empty-template" : classifyReadiness(parsed.content, parsed.editorialStatus);
  return {
    slug,
    title: parsed.title || storageSlug,
    created: parsed.created || "",
    updated: parsed.updated || "",
    robots: parsed.robots,
    draft: parsed.draft,
    illustrationStatus: illustrationStatus(parsed),
    placeholder: isPlaceholder(parsed.content),
readiness,
    ...(readiness === "ready" ? {reading: readingSignals(parsed.content, parsed.title || storageSlug)} : {}),
    storageSlug,
    updatedAt: object.uploaded ? new Date(object.uploaded).getTime() : 0
  };
}));

let pages = [];
if (cursor) {
  const building = await env.PAGES.get(buildingIndexPagesFile);
  if (building) {
    try {
      const parsed = JSON.parse(await building.text());
      if (Array.isArray(parsed)) pages = parsed;
    } catch {}
  }
}

const bySlug = new Map(pages.map(page => [page.slug, page]));
batch.forEach(page => bySlug.set(page.slug, page));
pages = [...bySlug.values()].sort((a, b) => a.title.localeCompare(b.title));

if (result.truncated) {
  await env.PAGES.put(buildingIndexPagesFile, JSON.stringify(pages), {
    httpMetadata:{contentType:"application/json;charset=UTF-8"}
  });
  return { done:false, cursor:result.cursor, count:pages.length };
}

// Keep the last known write type if this is still the exact same stored revision.
const old = new Map((await getIndexPages(env) || []).map(page => [page.slug, page]));
for (const page of pages) {
  const prior = old.get(page.slug);
  if (prior?.adminActivity && prior.storageSlug === page.storageSlug && prior.updatedAt === page.updatedAt) {
    page.adminActivity = prior.adminActivity;
  }
}
await putIndexPages(env, pages);
await env.PAGES.delete(buildingIndexPagesFile);
return { done:true, cursor:null, count:pages.length };
}



export async function putIndexPages(
  env,
  pages
) {


await env.PAGES.put(

indexPagesFile,

JSON.stringify(pages),

{

httpMetadata:{

contentType:
"application/json;charset=UTF-8"

}

}

);


}



// ===============================
// SAVE PAGE
// ===============================


export async function savePage(
  env,
  slug,
  content,
  html = null
) {


const writes = [
  putFile(
    env,
    slug,
    content
  )
];



if(html){


writes.push(
  putHtml(
    env,
    slug,
    html
  )
);


}



await Promise.all(writes);


}



// ===============================
// DELETE PAGE
// ===============================


export async function deletePage(
  env,
  slug
) {

await Promise.all([

env.PAGES.delete(
mdFile(slug)
),

env.PAGES.delete(
htmlFile(slug)
)

]);

}



// ===============================
// LIST PAGES
// ===============================


export async function list(
  env
) {


const objects =
await listMarkdownObjects(env);



const pages =
await Promise.all(

objects.map(async object=>{


const key = object.key;


const slug =
key.replace(
".md",
""
);



const md =
await getFile(
env,
slug
);



const parsed =
parseFrontmatter(md);



const permalink =
normalizeSlug(
parsed.slug || slug
);

const readiness = isPlaceholder(parsed.content) ? "empty-template" : classifyReadiness(parsed.content, parsed.editorialStatus);

return {

slug:
permalink || slug,

title:
parsed.title || slug,
created: parsed.created || "",
updated: parsed.updated || "",
robots: parsed.robots,
draft: parsed.draft,
illustrationStatus: illustrationStatus(parsed),
placeholder: isPlaceholder(parsed.content),
readiness,
...(readiness === "ready" ? {reading: readingSignals(parsed.content, parsed.title || slug)} : {}),
storageSlug: slug,

updatedAt:
object.uploaded
? new Date(object.uploaded).getTime()
: 0

};


})

);



const uniquePages =
[
...new Map(
pages.map(page => [
page.slug,
page
])
)
.values()
];



uniquePages.sort(

(a,b)=>

a.title.localeCompare(
b.title
)

);



return uniquePages;


}



// ===============================
// LIST STORED PAGES
// ===============================


export async function listStoredPages(env) {


const keys =
await listMarkdownKeys(env);


const pages =
await Promise.all(
keys.map(async key => {


const storageSlug =
key.replace(".md", "");

const content =
await getFile(env, storageSlug);

const page =
parseFrontmatter(content);

const permalink =
normalizeSlug(page.slug || storageSlug) || storageSlug;

return {
storageSlug,
permalink,
title: page.title || storageSlug
};


})
);


return pages.sort(
(a,b) =>
a.title.localeCompare(b.title)
);


}



// ===============================
// LIST STORED PAGES FOR ADMIN
// ===============================


export async function listStoredPagesPage(
env,
{
limit = 50,
cursor = undefined
} = {}
) {


const result =
await env.PAGES.list({
limit,
...(cursor ? { cursor } : {})
});


const markdownObjects =
result.objects.filter(
object =>
object.key.endsWith(".md") && !object.key.includes("/")
&&
![
"index.html.md",
"sitemap.xml.md",
"robots.txt.md"
].includes(object.key)
);


const pages =
await Promise.all(
markdownObjects.map(async object => {


const storageSlug =
object.key.slice(0, -3);

const content =
await getFile(env, storageSlug);

const page =
parseFrontmatter(content || "");

const permalink =
normalizeSlug(page.slug || storageSlug) || storageSlug;

return {
storageSlug,
permalink,
title: page.title || storageSlug
};


})
);


return {
pages: pages.sort(
(a,b) =>
a.title.localeCompare(b.title)
),
nextCursor: result.truncated ? result.cursor : null
};


}



// ===============================
// LIST SEO PAGES
// ===============================


export async function listSeoPages(
env
) {


const objects =
await listMarkdownObjects(env);


const pages =
await Promise.all(

objects.map(async object=>{


const storageSlug =
object.key.replace(
".md",
""
);


const md =
await getFile(
env,
storageSlug
);


const parsed =
parseFrontmatter(md);


const slug =
normalizeSlug(
parsed.slug || storageSlug
);


return {

slug,

title:
parsed.title || storageSlug,
robots: parsed.robots,
draft: parsed.draft,
placeholder: isPlaceholder(parsed.content),
readiness: isPlaceholder(parsed.content) ? "empty-template" : classifyReadiness(parsed.content, parsed.editorialStatus),

lastmod:
formatDate(object.uploaded)

};


})

);


const uniquePages =
new Map();


pages.forEach(page=>{


if(!isPublicPage(page))
return;


const current =
uniquePages.get(page.slug);


if(
!current ||
(
page.lastmod &&
page.lastmod > current.lastmod
)
){

uniquePages.set(
page.slug,
page
);

}


});


return [...uniquePages.values()]

.sort(
(a,b)=>
a.slug.localeCompare(b.slug)
);


}



// ===============================
// FIND PAGE BY PERMALINK
// ===============================


export async function findPageByPermalink(env, permalink) {
  const target = normalizeSlug(permalink);
  if (!target) return null;
  const pages = await getIndexPages(env) || await getLegacyIndexPages(env) || await list(env);
  const match = pages.find(page => page.slug === target);
  if (!match) return null;
  const storageSlug = match.storageSlug || match.slug;
  const content = await getFile(env, storageSlug);
  return content ? {storageSlug, slug:target, content} : null;
}

// ===============================
// LIST MARKDOWN KEYS
// ===============================


export async function listMarkdownKeys(
env
) {


const objects =
await listMarkdownObjects(env);



return objects

.map(
o =>
o.key
)


.sort();


}



async function listMarkdownObjects(
env
) {


const objects = [];

let cursor;



do {


const res =
await env.PAGES.list(

cursor
?
{
cursor
}
:
undefined

);



objects.push(
...res.objects
);



cursor =
res.truncated
?
res.cursor
:
null;


}
while(cursor);



return objects

.filter(

object =>
object.key.endsWith(".md") && !object.key.includes("/")

)


.filter(

object =>

![

"index.html.md",

"sitemap.xml.md",

"robots.txt.md"

]
.includes(object.key)

)


}



// ===============================
// INDEX SIGNATURE
// ===============================


export function indexSignature(
keys=[]
) {


return keys

.slice()

.sort()

.join("\n");


}



function formatDate(value){


if(!value)
return "";


const date =
new Date(value);


if(Number.isNaN(date.getTime()))
return "";


return date
.toISOString()
.slice(0,10);


}



// ===============================
// FRONTMATTER
// ===============================


export function parseFrontmatter(
md=""
) {


const m =
md.trimStart().match(

/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/

);



if(!m){


return {

title:"",

slug:"",

content:md

};


}



const fm = {};



m[1]

.split(/\r?\n/)

.forEach(line=>{


const i =
line.indexOf(":");



if(i === -1)
return;



const key =
line
.slice(0,i)
.trim();



const value =
line
.slice(i+1)
.trim();



fm[key]=value.replace(/^(["'])([\s\S]*)\1$/, "$2");


});



return {

title:
fm.title || "",


slug:
fm.slug || "",

created: fm.created || "",
updated: fm.updated || "",

robots: fm.robots || "",
draft: fm.draft === "true",
editorialStatus: (fm.editorial_status || "").toLowerCase(),
description:
fm.description || "",


image:
fm.image || "",

credit: fm.credit || "",


content:
m[2]

};


}
