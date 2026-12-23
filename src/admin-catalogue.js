import { normalizeSlug } from "./slug.js";
import { HOME_ALIASES, GONE_SLUGS } from "./url-policy.js";

const reserved = new Set([...HOME_ALIASES, ...GONE_SLUGS, "admin", "edit", "new", "legal", "free-subdomain", "document-your-work", "editor"]);
export const isReservedAdminSlug = slug => reserved.has(slug);
const limit = 20;
const time = value => (typeof value === "number" ? value : Date.parse(value)) || 0;
const day = value => Math.floor(value / 86400000);
const fold = value => String(value || "").normalize("NFKC").toLowerCase().trim();

export function adminView(catalogue, rawQuery = "") {
  const query = rawQuery.trim().slice(0, 160);
  const needle = fold(query);
  let exactSlug = "";
  try {
    exactSlug = fold(decodeURIComponent(query.replace(/^https?:\/\/[^/]+\//i, "").replace(/^\/|[?#].*$|\/$/g, "")));
  } catch {}
  const words = fold(needle).split(/[\s-]+/).filter(Boolean);
  const rows = catalogue.flatMap(page => {
    const slug = page?.slug;
    const storageSlug = page?.storageSlug || slug;
    if (!slug || !storageSlug || normalizeSlug(slug) !== slug || normalizeSlug(storageSlug) !== storageSlug ||
        isReservedAdminSlug(slug) || isReservedAdminSlug(storageSlug)) return [];
    const title = page.title || slug;
    const created = time(page.created);
    const updated = time(page.updated);
    const uploaded = time(page.updatedAt);
    const added = page.adminActivity === "added" || (page.adminActivity !== "edited" &&
      created > 0 && day(updated || uploaded || created) <= day(created));
    const at = added ? uploaded || created : uploaded || updated || created;
    const name = fold(title);
    const address = fold(slug);
    const actual = fold(storageSlug);
    const exact = Boolean(exactSlug) && (address === exactSlug || actual === exactSlug);
    let rank = 0;
    if (needle) {
      if (exact) rank = 4;
      else if (name === needle) rank = 3;
      else if (name.startsWith(needle) || address.startsWith(needle)) rank = 2;
      else if (words.length && words.every(word => (name + " " + address + " " + actual).includes(word))) rank = 1;
      else return [];
    }
    return [{ slug, storageSlug, title, added, at, rank }];
  });
  rows.sort((a, b) => b.rank - a.rank || b.at - a.at || a.title.localeCompare(b.title) || a.slug.localeCompare(b.slug));
  return { query, rows: rows.slice(0, limit), total: rows.length };
}
