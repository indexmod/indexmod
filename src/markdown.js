import { marked } from "marked";
import { isPlaceholder } from "./url-policy.js";
import { classifyReadiness } from "./readiness.js";
import { extractDescription } from "./meta.js";
import { isAllowedImageSourceUrl } from "./image-hosts.js";


// ===============================
// PARSE MARKDOWN
// ===============================

export function parse(md = "") {


let title = "";
let description = "";
let image = "";
let credit = "";
let slug = "";
let created = "";
let updated = "";
let seoTitle = "";
let language = "";
let robots = "";
let draft = false;
let editorialStatus = "";

let content = md;



// ===============================
// FRONTMATTER
// ===============================


const fm =
md.trimStart().match(
/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/
);



if(fm){


const meta =
fm[1];


content =
fm[2];



meta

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
stripEnclosingQuotes(
line
.slice(i+1)
.trim()
);



switch(key){


case "seo_title": seoTitle = value; break;
case "language": language = value; break;
case "robots": robots = value; break;
case "draft": draft = value === "true"; break;
case "editorial_status": editorialStatus = value.toLowerCase(); break;

case "title":

title = value;

break;


case "description":

description = value;

break;


case "image":

image =
unwrapMarkdownUrl(value);

break;

case "credit":

credit = value;

break;


case "slug":

slug = value;

break;

case "created":

created = value;

break;

case "updated":

updated = value;

break;


}


});


}



// ===============================
// TITLE FALLBACK
// ===============================


if(!title){


const h =
content.match(
/^#\s+(.+)$/m
);



if(h)
title =
h[1].trim();


}



// ===============================
// DESCRIPTION FALLBACK
// ===============================


if(!description){
description = extractDescription(content);
}

// ===============================
// IMAGE FALLBACK
// ===============================


if(!image){


const img =
content.match(
/!\[.*?\]\((.*?)\)/
);



if(img)
image =
unwrapMarkdownUrl(img[1]);


}



// ===============================
// HTML
// ===============================


const html =
proxyExternalImages(
marked.parse(
normalizeImageMarkdown(
renderPageSelectors(content, {
image,
credit
})
)
)
);



// ===============================
// RETURN
// ===============================


const placeholder = isPlaceholder(content);
const readiness = placeholder ? "empty-template" : classifyReadiness(content, editorialStatus);
const catalogRobots = draft || placeholder ? "noindex,follow" : robots;
const indexingRobots = draft || placeholder ? catalogRobots
  : readiness !== "ready" && !/\b(?:noindex|none)\b/i.test(robots)
    ? (/\bnofollow\b/i.test(robots) ? "noindex,nofollow" : "noindex,follow") : robots;

return {

seoTitle, language, robots: indexingRobots, catalogRobots, readiness,
draft, placeholder,
title,

description,

image,

credit,

slug,

created,

updated,

content,

html,

raw: md

};


}



// These exact source dimensions were measured. Use only widths the source can supply.
const responsivePictures = new Map([
  ["https://cdn.shopify.com/s/files/1/1018/1547/files/Blackhaine.jpg?v=1763654131", [1600, 2160]]
]);

function proxyExternalImages(html = "") {


return html.replace(
/<img\b([^>]*?)\bsrc="(https?:\/\/[^"\s]+)"([^>]*)>/gi,
(_match, before, source, after) => {


let sourceUrl;

try {


sourceUrl =
new URL(source);


}
catch {


return `<img${before}src="${source}"${after}>`;


}


if(!isAllowedImageSourceUrl(sourceUrl))
return `<img${before}src="${source}"${after}>`;


const proxy = `/_media?url=${encodeURIComponent(source)}`;
const dimensions = responsivePictures.get(source);
if (dimensions && !/\b(?:srcset|width|height|onerror)\s*=/i.test(before + after)) {
  const [width,height] = dimensions;
  const variant = size => `${proxy}&amp;w=${size}&amp;q=76`;
  const srcset = [480,800,1200].map(size => `${variant(size)} ${size}w`).join(", ");
  return `<img${before}src="${variant(800)}" srcset="${srcset}" sizes="(max-width: 980px) calc(100vw - 80px), 900px" width="${width}" height="${height}" data-source="${escapeHtmlAttribute(source)}" onerror="this.onerror=null;this.removeAttribute('srcset');this.src=this.dataset.source"${after}>`;
}
return `<img${before}src="${proxy}" data-source="${escapeHtmlAttribute(source)}" onerror="this.onerror=null;this.src=this.dataset.source"${after}>`;


}
);


}



function escapeHtmlAttribute(value = "") {


return String(value)
.replace(/&/g, "&amp;")
.replace(/"/g, "&quot;")
.replace(/</g, "&lt;")
.replace(/>/g, "&gt;");


}



function renderPageSelectors(content = "", page = {}) {


return String(content)
.split(/(<!--[\s\S]*?-->)/g)
.map(part =>
part.startsWith("<!--")
?
part
:
part
.replace(
/\{\{\s*(?:image:\s*)?page:image\s*\}\}/gi,
page.image
?
`![](${unwrapMarkdownUrl(page.image)})`
:
""
)
.replace(
/\{\{\s*(?:credit:\s*)?page:credit\s*\}\}/gi,
page.credit
?
`*Image credit: ${page.credit}*`
:
""
)
)
.join("");


}



function normalizeImageMarkdown(content = "") {


return String(content).replace(
/!\[([^\]]*)\]\(\s*\[[^\]]*\]\((https?:\/\/[^)\s]+)\)\s*\)/gi,
(_match, alt, source) =>
`![${alt}](${source})`
);


}



function unwrapMarkdownUrl(value = "") {


const source =
String(value).trim();


const markdownLink =
source.match(/^\[[^\]]*\]\((https?:\/\/[^)\s]+)\)$/i);


return markdownLink
?
markdownLink[1]
:
source;


}



function stripEnclosingQuotes(value = "") {


const source =
String(value).trim();


const quote =
source[0];


return (quote === `"` || quote === `'`) && source.endsWith(quote)
?
source.slice(1, -1)
:
source;


}
