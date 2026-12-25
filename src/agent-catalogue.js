import { canonicalUrl, isPublicPage } from "./url-policy.js";
import { getIndexPages, getLegacyIndexPages } from "./storage.js";

const service = new Set(["api", "mcp", "document-your-work", "legal", "free-subdomain", "editor"]);
export const isAgentArticleSlug = slug => typeof slug === "string" && slug.length > 0 && slug.length <= 120 &&
  /^[a-z0-9а-яё]+(?:-[a-z0-9а-яё]+)*$/u.test(slug) && !service.has(slug);

export function isAgentPublicEntry(page) {
  return isAgentArticleSlug(page?.slug) && isPublicPage(page);
}

// A daily order shared by the homepage and the agent feed. No extra storage reads.
function attentionRank(day, slug) {
  let hash = 2166136261;
  for (const char of day + "|" + slug) {
    hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

export function attentionEntries(pages, limit = 3, day = new Date().toISOString().slice(0,10)) {
  return pages.filter(p => p.readiness === "starter-template" && isAgentPublicEntry(p))
    .map(page => ({page, rank:attentionRank(day,page.slug)}))
    .sort((a,b) => a.rank-b.rank || a.page.slug.localeCompare(b.page.slug))
    .slice(0,limit).map(({page})=>page);
}

export async function agentCatalogue(env) {
  return await getIndexPages(env) || await getLegacyIndexPages(env);
}

export function agentEntry(page) {
  return {
    slug: page.slug,
    title: page.title || page.slug,
    readiness: page.readiness || "unclassified",
    url: canonicalUrl(page.slug),
    readUrl: "/api/agents/v1/articles/" + encodeURIComponent(page.slug)
  };
}

export function searchEntries(pages, query, limit) {
  const normalize = s => String(s || "").normalize("NFKC").toLowerCase();
  const normalized = normalize(query);
  const words = normalized.split(/\s+/u);
  const hits = [];
  for (const page of pages) {
    if (!isAgentPublicEntry(page)) continue;
    const title = normalize(page.title);
    const slug = normalize(page.slug);
    if (!words.every(word => slug.includes(word) || title.includes(word))) continue;
    const score = title === normalized || slug === normalized ? 3 : title.startsWith(normalized) || slug.startsWith(normalized) ? 2 : 1;
    hits.push({ page, score });
  }
  hits.sort((a,b) => b.score - a.score ||
    Number(b.page.readiness === "ready") - Number(a.page.readiness === "ready") || (a.page.title || a.page.slug).localeCompare(b.page.title || b.page.slug));
  return { totalMatches: hits.length, articles: hits.slice(0, limit).map(hit => agentEntry(hit.page)) };
}
