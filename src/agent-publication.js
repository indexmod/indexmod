import { marked } from "marked";
import { parse } from "./markdown.js";
import { parseFrontmatter } from "./storage.js";
import { agentCatalogue, isAgentArticleSlug, isAgentPublicEntry } from "./agent-catalogue.js";
import { isReservedAdminSlug } from "./admin-catalogue.js";

const citationTag = /^\s*(?:<a id="(?:citation|update)-[a-z0-9-]{1,60}">(?:<\/a>)?|<\/a>)\s*$/i;
const namePattern = /^(?:title|slug|category|created|updated|image|credit|description|language|seo_title|robots|draft|editorial_status):/;
const attributesUnsafe = /[<>"'\u0000-\u0020\u007f\\]/u;
function safeTarget(raw, image) {
  if(typeof raw !== "string" || !raw || attributesUnsafe.test(raw)) return false;
  if (/^https?:\/\//i.test(raw)) {
    try { const u=new URL(raw); return !(u.username || u.password); } catch { return false; }
  }
  if (image) return false;
  return raw.startsWith("#") || (raw.startsWith("/") && !raw.startsWith("//"));
}

// Covers machine-proposed text only. Existing manual wiki writes retain their behavior.
export function validateAgentMarkdown(markdown, slug) {
  if (!isAgentArticleSlug(slug) || isReservedAdminSlug(slug)) return null;
  if (typeof markdown !== "string" || markdown.length > 51000 || markdown.includes("\u0000")) return null;
  const front = markdown.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n/);
  if (!front || /[<>]/.test(front[1])) return null;
  const fields = front[1].split(/\r?\n/).filter(Boolean);
  if (fields.some(line=>!namePattern.test(line)) || new Set(fields.map(x=>x.split(":")[0])).size!==fields.length) return null;
  const page = parse(markdown);
  if (page.slug !== slug || !page.title.trim() || page.title.length>200 || page.draft || page.placeholder) return null;
  if (page.image && !safeTarget(page.image,true)) return null;
  let valid = true;
  try {
    const source=page.content.replace(/\{\{\s*(?:credit:\s*)?page:credit\s*\}\}/gi,()=>page.credit);
    const tokens=marked.lexer(source);
    marked.walkTokens(tokens, token=>{
      if (token.type==="html"&&!citationTag.test(token.raw)) valid=false;
      if (["link","image","def"].includes(token.type)&&!safeTarget(token.href,token.type==="image")) valid=false;
    });
  } catch { return null; }
  return valid?page:null;
}

export async function loadAgentPublicationSnapshot(env, slug) {
  if (!isAgentArticleSlug(slug) || isReservedAdminSlug(slug)) return {slug,storageSlug:"reserved"};
  const pages = await agentCatalogue(env);
  if (!pages) throw new Error("Catalogue unavailable.");
  const match=pages.find(x=>x.slug===slug||x.storageSlug===slug);
  if (match && (match.slug!==slug||(match.storageSlug||slug)!==slug||!isAgentPublicEntry(match))) {
    return {slug,storageSlug:"unavailable"};
  }
  const object = await env.PAGES.get(slug+".md");
  if (!object) return match ? {slug,storageSlug:"unavailable"} : null;
  const markdown=await object.text();
  const page=parseFrontmatter(markdown);
  if ((page.slug && page.slug!==slug) || !isAgentPublicEntry({...match,...page,slug})) return {slug,storageSlug:"unavailable"};
  return {slug,storageSlug:slug,markdown,etag:object.etag};
}
