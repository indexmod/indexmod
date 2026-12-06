import { getIndexPages, getLegacyIndexPages, listSeoPages } from "./storage.js";

import { ORIGIN as DOMAIN, isPublicPage, canonicalUrl } from "./url-policy.js";
import { editorialUpdated } from "./editorial.js";

const isIndexableArticle = page => isPublicPage(page)
  && (!page.readiness || page.readiness === "ready");

async function getPublishingCatalogue(env) {
  const cached = await getIndexPages(env) || await getLegacyIndexPages(env);
  const pages = cached
    ? cached.map(page => ({...page, lastmod:formatDate(page.updatedAt)}))
    : await listSeoPages(env);
  return {pages: [...new Map(pages.map(page => [page.slug, page])).values()], fromCatalogue: !!cached};
}

function indexableArticles(pages) {
  return pages.filter(isIndexableArticle).map(page => ({
    slug: page.slug,
    title: page.title,
    url: pageUrl(page.slug),
    lastmod: [page.lastmod, editorialUpdated(page.slug)].filter(Boolean).sort().at(-1)
  }));
}

export async function indexingManifest(env) {
  const {pages, fromCatalogue} = await getPublishingCatalogue(env);
  const articles = indexableArticles(pages);
  const counts = {ready:0, templates:0, otherExcluded:0, unclassified:0};
  for (const page of pages) {
    if (page.draft || (!isPublicPage(page) && !page.placeholder)) {
      counts.otherExcluded++;
    } else if (page.placeholder || (page.readiness && page.readiness !== "ready")) {
      counts.templates++;
    } else if (!page.readiness) {
      counts.unclassified++;
    } else {
      counts.ready++;
    }
  }
  return {version:1, fromCatalogue, total:pages.length, counts, articles};
}

export async function generateSitemap(env){
const {pages} = await getPublishingCatalogue(env);
const urls = indexableArticles(pages).map(page => {
return `

<url>

<loc>
${escapeXml(page.url)}
</loc>

${page.lastmod ? `
<lastmod>
${escapeXml(page.lastmod)}
</lastmod>
` : ""}

<changefreq>
weekly
</changefreq>

<priority>
0.8
</priority>

</url>

`;

}).join("");

return `<?xml version="1.0" encoding="UTF-8"?>

<urlset
xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">

<url>

<loc>
${DOMAIN}/
</loc>

<changefreq>
daily
</changefreq>

<priority>
1.0
</priority>

</url>

${urls}

</urlset>

`;

}

export const sitemap =
generateSitemap;

function formatDate(value){
if(!value)
return "";

const date =
new Date(value);

return Number.isNaN(date.getTime()) || date.getTime() > Date.now()
? ""
: date.toISOString().slice(0,10);
}

function escapeXml(value = ""){
return String(value)
.replace(/&/g,"&amp;")
.replace(/</g,"&lt;")
.replace(/>/g,"&gt;")
.replace(/"/g,"&quot;")
.replace(/'/g,"&apos;");
}

function pageUrl(slug = ""){
return canonicalUrl(slug);
}
