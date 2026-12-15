import { canonicalUrl, isPublicPage } from "./url-policy.js";
import { getIndexPages, getLegacyIndexPages } from "./storage.js";

const service = new Set(["api", "mcp", "document-your-work", "legal", "free-subdomain"]);
export const isAgentArticleSlug = slug => typeof slug === "string" && slug.length > 0 && slug.length <= 120 &&
  /^[a-z0-9а-яё]+(?:-[a-z0-9а-яё]+)*$/u.test(slug) && !service.has(slug);

export function isAgentPublicEntry(page) {
  return isAgentArticleSlug(page?.slug) && isPublicPage(page);
}

// One selector backs both the homepage and the machine-readable attention feed.
export function attentionEntries(pages, limit = 3) {
  const ordinary = pages.filter(isAgentPublicEntry);
  const attention = ordinary.filter(p => p.readiness === "research-stub")
    .sort((a,b) => (b.updatedAt || 0) - (a.updatedAt || 0) || a.slug.localeCompare(b.slug))
    .slice(0, limit);
  const pinned = ordinary.find(p => p.slug === "hezi-ma" && p.readiness === "starter-template");
  if (pinned) attention.unshift(pinned);
  return attention;
}

export async function agentCatalogue(env) {
  return await getIndexPages(env) || await getLegacyIndexPages(env);
}

export function agentEntry(page) {
  return {
    slug: page.slug,
    title: page.title || page.slug,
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
  hits.sort((a,b) => b.score - a.score || (a.page.title || a.page.slug).localeCompare(b.page.title || b.page.slug));
  return { totalMatches: hits.length, articles: hits.slice(0, limit).map(hit => agentEntry(hit.page)) };
}
