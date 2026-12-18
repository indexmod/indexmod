import { marked } from "marked";
import { normalizeSlug } from "./slug.js";
import { isReservedAdminSlug } from "./admin-catalogue.js";
import { legacyArticleAliases } from "./related-links.js";
import { ORIGIN, isPlaceholder } from "./url-policy.js";

const DAY = 86400000;
export const PROPOSAL_LIMITS = Object.freeze({ jsonBytes:65536, markdownBytes:49152, perDay:40, pending:100, perSlug:3, autoPerSlugDay:3, pendingDays:3, resolvedDays:14 });
const revisionPattern = /^sha256:[0-9a-f]{64}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const headers = { "Cache-Control":"no-store", "X-Robots-Tag":"noindex", "X-Content-Type-Options":"nosniff" };
const encoder = new TextEncoder();
const format = body => typeof body === "string" ? body.replace(/\r\n?/g, "\n").trim() : body;
const reviewHeading = /^##[ \t]+Updates Review[ \t]*$/gim;
const statuses = new Set(["approved","conflict","needs_check","sync_needed","sandbox"]);
const sandboxReasons = new Set(["protected_metadata","edit_too_large"]);
const reviewable = status => status === "pending" || status === "sandbox";
const plain = /^[^\u0000-\u001f\u007f<>]+$/u;

export class AgentProposalError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function fail(status, code, message) {
  throw new AgentProposalError(status, code, message);
}
function response(data, status = 200, extra = {}) {
  return Response.json(data, {status, headers:{...headers,...extra}});
}
function errorResponse(error) {
  if (error instanceof AgentProposalError) return response({error:error.code,message:error.message},error.status,
    error.status === 429 ? {"Retry-After":"3600"} : {});
  return response({error:"queue_unavailable",message:"The proposal queue could not complete this request."},503);
}

function canonicalSlug(slug) {
  return typeof slug === "string" && slug.length > 0 && slug.length <= 120 && normalizeSlug(slug) === slug &&
    !isReservedAdminSlug(slug) && !legacyArticleAliases.has(slug) && !["assets","styles","robots","sitemap","favicon","logo","llms","agent-gateway"].includes(slug);
}
function eta(att) {
  if (att == null) return null;
  if (!att || typeof att !== "object" || Array.isArray(att) || Object.keys(att).some(k => !["assistant","onBehalfOf","scope"].includes(k))) {
    fail(400,"invalid_attribution","Attribution accepts display labels and a revision or article scope.");
  }
  const normalized = {};
  for (const k of ["assistant","onBehalfOf"]) {
    if (att[k] == null) continue;
    if (typeof att[k] !== "string" || att[k].length > 100 || !plain.test(att[k].trim())) {
      fail(400,"invalid_attribution","Use short plain-text display labels, not contact details.");
    }
    const label = att[k].trim();
    if (label.includes("@") || /:\/\//.test(label)) fail(400,"invalid_attribution","Use display labels, not contact details or URLs.");
    normalized[k] = label;
  }
  if (att.scope !== undefined) {
    if (!["revision","article"].includes(att.scope) || (att.scope === "article" && !normalized.onBehalfOf)) {
      fail(400,"invalid_attribution","Use revision or article as the scope; article credit requires a public display name.");
    }
    if (normalized.onBehalfOf || normalized.assistant) normalized.scope = att.scope;
  }
  return Object.keys(normalized).length ? normalized : null;
}

function splitFrontmatter(markdown) {
  const match = markdown.match(/^---\s*\n([\s\S]*?)\n---[ \t]*\n([\s\S]+)$/);
  if (!match) fail(400,"invalid_frontmatter","Supply the complete Markdown article with frontmatter and a non-empty body.");
  const meta = new Map();
  for (const line of match[1].split("\n")) {
    if (!line.trim()) continue;
    const field = line.match(/^([a-z][a-z0-9_-]*):[ \t]*(.*)$/i);
    if (!field || meta.has(field[1])) fail(400,"invalid_frontmatter","Use one line per unique frontmatter field.");
    const [,k,value] = field;
    if (/[\u0000-\u001f\u007f<>]/.test(value)) fail(400,"invalid_frontmatter","Markup is not allowed in frontmatter.");
    meta.set(k,value.trim().replace(/^(["'])([\s\S]*)\1$/, "$2"));
  }
  return {meta, lines:match[1].split("\n"), body:match[2]};
}

function safeDestination(url) {
  if (!url || /[\u0000-\u0020\u007f\\]/.test(url)) return false;
  if (url.startsWith("#")) return /^#[a-z0-9_-]+$/i.test(url);
  if (url.startsWith("/")) return !url.startsWith("//");
  if (!/^https?:\/\//i.test(url)) return false;
  try {
    const target = new URL(url);
    return !target.username && !target.password;
  } catch { return false; }
}

function inspectMarkdown(body) {
  // Marked (the site's own parser) does not sanitize raw HTML. Only harmless citation anchors are admitted here.
  const markdown = body.replace(/<a id="[a-z][a-z0-9_.:-]{0,80}"><\/a>/gi, "");
  marked.walkTokens(marked.lexer(markdown), node => {
    if (node.type === "html") {
      fail(400,"unsafe_markdown","Raw HTML is not allowed, apart from simple named citation anchors.");
    }
    if (["link","image","def"].includes(node.type) && !safeDestination(node.href)) {
      fail(400,"unsafe_markdown","Links and images must use HTTP(S) or a safe site-relative destination.");
    }
  });
}

export function validateAgentProposal(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(k => !["operation","slug","baseRevision","markdown","summary","attribution"].includes(k))) {
    fail(400,"invalid_proposal","Send one article proposal with operation, slug, markdown, summary and optional attribution.");
  }
  const { operation, slug, baseRevision, markdown, summary, attribution } = input;
  if (!["edit","create"].includes(operation) || !canonicalSlug(slug)) {
    fail(400,"invalid_proposal","Use create or edit and an unreserved, canonical article slug.");
  }
  if (operation === "edit" ? typeof baseRevision !== "string" || !revisionPattern.test(baseRevision) : baseRevision != null) {
    fail(400,"invalid_revision","Edits require a baseRevision from the current article. New articles must not specify a revision.");
  }
  if (typeof markdown !== "string" || encoder.encode(markdown).length > PROPOSAL_LIMITS.markdownBytes) {
    fail(413,"markdown_too_large","Complete Markdown must be at most 48 KiB.");
  }
  const md = format(markdown);
  if (!md || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(md)) fail(400,"invalid_markdown","Supply readable article Markdown.");
  if (typeof summary !== "string" || summary.length > 400 || !plain.test(summary.trim())) {
    fail(400,"invalid_summary","Summarize the change in one line of plain text (up to 400 characters).");
  }
  const {meta, body} = splitFrontmatter(md);
  if (meta.get("slug") !== slug || !meta.get("title") || meta.get("title").length > 260 || isPlaceholder(body)) {
    fail(400,"article_mismatch","The frontmatter must include a title and the exact proposal slug, and the body must not be a placeholder.");
  }
  if (meta.get("draft")?.toLowerCase() === "true" || meta.get("editorial_status")?.toLowerCase() === "draft") {
    fail(400,"draft_not_publishable","Submit a publishable proposal rather than draft frontmatter.");
  }
  // Selector values are interpolated as Markdown by the site's existing renderer.
  const source = meta.get("image");
  if (source && source !== "true" && (!safeDestination(source) || /[()<>]/.test(source))) {
    fail(400,"unsafe_markdown","The article cover must use a clean, direct image URL.");
  }
  if (meta.get("credit")) inspectMarkdown(meta.get("credit"));
  inspectMarkdown(body);
  return { operation, slug, baseRevision:baseRevision ?? null, markdown:md, summary:summary.trim(), attribution:eta(attribution) };
}

export async function readAgentProposalBody(req) {
  if (req.headers.get("Content-Type")?.split(";",1)[0].trim().toLowerCase() !== "application/json") {
    fail(415,"json_required","Send application/json.");
  }
  const max = PROPOSAL_LIMITS.jsonBytes;
  const length = req.headers.get("Content-Length");
  if (length !== null && Number(length) > max) fail(413,"body_too_large","Proposal JSON must be at most 64 KiB.");
  if (!req.body) fail(400,"invalid_json","A JSON body is required.");
  const reader = req.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const {value,done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        try { await reader.cancel(); } catch {}
        fail(413,"body_too_large","Proposal JSON must be at most 64 KiB.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) { bytes.set(chunk,at); at += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  } catch (error) {
    if (error instanceof AgentProposalError) throw error;
    fail(400,"invalid_json","Send valid UTF-8 JSON.");
  } finally { reader.releaseLock(); }
}

export async function articleRevision(rawMarkdown) {
  if (typeof rawMarkdown !== "string") throw new TypeError("Expected the exact stored article Markdown.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(rawMarkdown)));
  return "sha256:" + [...digest].map(b=>b.toString(16).padStart(2,"0")).join("");
}

function stub(env) {
  const namespace = env.AGENT_PROPOSALS;
  if (!namespace) fail(503,"queue_unavailable","The proposal queue is not configured.");
  return namespace.get(namespace.idFromName("indexmod-agent-proposals-v1"));
}
function bus(env, path, input) {
  return stub(env).fetch("https://agent-proposals.internal" + path, input === undefined ? undefined
    : {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)});
}
export async function enqueueAgentProposal(env, input, { validate, autoPublish } = {}) {
  try {
    let publishAttribution = false;
    if (autoPublish) {
      if (!input || typeof input !== "object" || Array.isArray(input) || input.publish !== true) {
        fail(400,"publication_intent_required","Set publish to true only when the person you represent has asked to publish this change.");
      }
      const {publish: _publish, publishAttribution: credit, ...proposal} = input;
      if (credit !== undefined && typeof credit !== "boolean") {
        fail(400,"invalid_publication_intent","publishAttribution must be a boolean.");
      }
      publishAttribution = credit === true;
      input = proposal;
    }
    const validated = validateAgentProposal(input);
    // New submissions without permission for a public credit must not offer that credit for later approval.
    if (autoPublish && !publishAttribution) validated.attribution = null;
    if (typeof validate === "function") {
      const result = await validate(validated);
      if (result === false || result?.ok === false) fail(400,"canonical_content_invalid","The article did not pass publication validation.");
    }
    const digest = await articleRevision(JSON.stringify([
      validated.operation,validated.slug,validated.baseRevision,validated.markdown
    ]));
    const accepted = await bus(env,"/submit",{...validated,digest,autoPublish:Boolean(autoPublish)});
    if (!autoPublish || !accepted.ok) return accepted;
    const receipt = await accepted.json();
    if (receipt.duplicate) return automaticReceipt(receipt.proposal,true);
    const id = receipt.proposal.id;
    const outcome = await runClaimedPublication(env,id,validated,{
      ...autoPublish, publishAttribution, automatic:true, validatePrepared:validate
    });
    const data = await outcome.json();
    return automaticReceipt(data.proposal ?? {id,status:"needs_check",error:data.error},false);
  } catch (error) { return errorResponse(error); }
}

export async function submitAgentProposal(req,env,options) {
  try {
    if (req.method !== "POST") return response({error:"method_not_allowed"},405,{Allow:"POST"});
    const origin = req.headers.get("Origin");
    if (origin && origin !== ORIGIN) return response({error:"origin_not_allowed"},403);
    return await enqueueAgentProposal(env,await readAgentProposalBody(req),options);
  } catch (error) { return errorResponse(error); }
}
// Internal homepage projection; only the public catalogue decides which slugs get displayed.
export async function listReviewArticleSlugs(env) {
  try {
    const result = await bus(env,"/homepage-review");
    if (!result.ok) return null;
    const { slugs } = await result.json();
    return Array.isArray(slugs) ? [...new Set(slugs.filter(slug => typeof slug === "string" && canonicalSlug(slug)))] : null;
  } catch { return null; }
}

// Only route these admin methods behind the site's existing admin authentication.
export async function listAgentProposals(env) {
  try { return await bus(env,"/list"); } catch (error) { return errorResponse(error); }
}
export async function getAgentProposal(env,id) {
  if (!uuidPattern.test(id)) return response({error:"proposal_not_found"},404);
  try { return await bus(env,"/detail/" + id); } catch (error) { return errorResponse(error); }
}

function privateArchiveKey(proposalId) {
  return "_agent-private/revisions/" + proposalId + ".json";
}

export async function putAgentMarkdown(env, { slug, markdown, etag, operation, proposalId, previousMarkdown }) {
  // This is a private integration point for the canonical save path, never a public endpoint.
  if (!canonicalSlug(slug) || !uuidPattern.test(proposalId) || !["create","edit"].includes(operation)) {
    throw new TypeError("Invalid trusted agent Markdown write.");
  }
  const createOnly = () => new Headers({"If-None-Match":"*"});
  if (operation === "edit") {
    if (typeof etag !== "string" || !etag || typeof previousMarkdown !== "string") throw new TypeError("Missing current revision.");
    // Archive before writing the new Markdown. This key is reserved, has no .md suffix and is never routed.
    const archive = await env.PAGES.put(privateArchiveKey(proposalId), JSON.stringify({
      slug, proposalId, archivedAt:new Date().toISOString(), etag, markdown:previousMarkdown
    }), {onlyIf:createOnly(),httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"}});
    if (archive === null) {
      const saved = await env.PAGES.get(privateArchiveKey(proposalId));
      const data = saved && JSON.parse(await saved.text());
      if (!data || data.slug !== slug || data.etag !== etag || data.markdown !== previousMarkdown) {
        throw new Error("Cannot verify previous article archive.");
      }
    }
  }
  const onlyIf = operation === "edit" ? {etagMatches:etag} : createOnly();
  return (await env.PAGES.put(slug + ".md",markdown,{onlyIf, httpMetadata:{contentType:"text/markdown;charset=UTF-8"}})) !== null;
}

function history(markdown) {
  const text = format(markdown || "");
  const matches = [...text.matchAll(reviewHeading)];
  if (matches.length > 1) fail(409,"history_changed","Resolve multiple Updates Review headings before proposing an edit.");
  return matches.length ? text.slice(matches[0].index).trimEnd() : "";
}

function escapedWords(text) {
  return text.replace(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/g, c => "\\" + c);
}

export function preparePublishedAgentMarkdown(proposal, previousMarkdown, { publishAttribution = false, now = Date.now() } = {}) {
  const candidate = validateAgentProposal(proposal);
  const oldHistory = history(previousMarkdown);
  if (history(candidate.markdown) !== oldHistory) fail(409,"history_changed","Preserve the existing Updates Review section unchanged.");
  const {meta,lines,body} = splitFrontmatter(candidate.markdown);
  if (previousMarkdown) {
    const previous = format(previousMarkdown).match(/^---\s*\n([\s\S]*?)\n---[ \t]*\n/);
    const created = previous?.[1].match(/^created:[ \t]*(.*?)\s*$/m)?.[1]?.replace(/^(["'])([\s\S]*)\1$/,"$2");
    if (created !== undefined && meta.get("created") !== created) {
      fail(409,"history_changed","Preserve the article creation date.");
    }
    if (format(previousMarkdown) === candidate.markdown) fail(409,"no_change","The proposal does not change the current article.");
  }
  const date = new Date(now).toISOString().slice(0,10);
  const updated = lines.findIndex(line => /^updated:/.test(line));
  if (updated === -1) lines.push("updated: " + date);
  else lines[updated] = "updated: " + date;
  if (candidate.operation === "create" && !meta.has("created")) lines.push("created: " + date);
  const nums = Array.from(candidate.markdown.matchAll(/(?:citation|update)-(\d{1,8})\b/g),m=>Number(m[1]));
  const n = Math.max(0,...nums) + 1;
  const publicCredit = publishAttribution ? candidate.attribution : null;
  const articleCredit = publicCredit?.scope === "article";
  const footerPattern = /^\*\*Published by:\*\*[^\n]*$/gm;
  const footers = text => Array.from((text || "").matchAll(footerPattern), match => match[0]);
  if (JSON.stringify(footers(previousMarkdown)) !== JSON.stringify(footers(body))) {
    fail(409,"history_changed","Preserve the publication credit and set new credits only through attribution.");
  }
  if (articleCredit && previousMarkdown && !isStarterArticle(previousMarkdown)) {
    fail(409,"attribution_scope_unavailable","Use revision attribution for changes to an established article.");
  }
  const by = publicCredit && !articleCredit
    ? [publicCredit.assistant && "Assistant: " + escapedWords(publicCredit.assistant),
        publicCredit.onBehalfOf && "On behalf of: " + escapedWords(publicCredit.onBehalfOf)].filter(Boolean).join("; ")
    : "";
  const footer = articleCredit ? "**Published by:** " + escapedWords(publicCredit.onBehalfOf) : "";
  let articleBody = body.trim();
  if (footer) {
    const index = oldHistory ? articleBody.lastIndexOf(oldHistory) : -1;
    articleBody = index >= 0
      ? articleBody.slice(0,index).trimEnd() + "\n\n" + footer + "\n\n" + articleBody.slice(index)
      : articleBody + "\n\n" + footer;
  }
  const summary = escapedWords(candidate.summary);
  return "---\n" + lines.join("\n") + "\n---\n\n" + articleBody +
    (oldHistory ? "" : "\n\n## Updates Review") +
    "\n\n<a id=\"update-" + n + "\"></a>\n**[" + n + "]** " + date + " — " + summary +
    (by ? " (" + by + ")." : "") + "\n";
}

function isStarterArticle(markdown) {
  return isPlaceholder(markdown) || /(?:^|\n)This is a starter template for the Indexmod article\b/i.test(markdown);
}

function sourceSupportedArticle(body) {
  const sources = /^#{2,3}[ \t]+(?:Citations|References|Sources)[ \t]*$/im.exec(body);
  if (!sources) return false;
  const prose = body.slice(0,sources.index);
  const refs = body.slice(sources.index+sources[0].length).split(/^#{2,3}[ \t]+/m)[0];
  const cited = new Set([...prose.matchAll(/\]\(#citation-([0-9]{1,8})\)/g)].map(m=>m[1]));
  const entries = [...refs.matchAll(/<a id="citation-([0-9]{1,8})"><\/a>/g)];
  const publicLink = href => {
    try {
      const url = new URL(href);
      const host = url.hostname;
      return /^https?:$/.test(url.protocol) && /\.[a-z][a-z0-9-]+$/i.test(host)
        && !/(?:^|\.)(?:localhost|local|internal|invalid|test|indexmod\.press)$/i.test(host);
    } catch { return false; }
  };
  return entries.some((entry,i)=>{
    if (!cited.has(entry[1])) return false;
    let found = false;
    const citation = refs.slice(entry.index+entry[0].length,entries[i+1]?.index ?? refs.length);
    marked.walkTokens(marked.lexer(citation), token=>{ if(token.type==="link"&&publicLink(token.href)) found=true; });
    return found;
  });
}

function visibleWords(body) {
  // Count words rather than bytes so equivalent scripts are treated alike. Keep URL words in the bound.
  return body.replace(/^##[ \t]+Updates Review[ \t]*$[\s\S]*/im,"")
    .replace(/<!--[\s\S]*?(?:-->|$)/g,"")
    .normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

function requireEditorialBasics(proposed, previous) {
  const next = splitFrontmatter(proposed);
  if (/(?:^|[\s,])(?:noindex|none)(?=$|[\s,])/i.test(next.meta.get("robots") || "")) {
    fail(409,"visibility_change","Automatic proposals cannot hide an article from search.");
  }
  if (!previous || isStarterArticle(previous)) {
    if (!sourceSupportedArticle(next.body)) fail(409,"source_required","New articles and starter-template replacements require an in-text citation linked to an external public source.");
    return;
  }
}

function requireAutomaticEditorialBounds(proposed, previous) {
  if (!previous || isStarterArticle(previous)) return;
  const next = splitFrontmatter(proposed);
  const old = splitFrontmatter(format(previous));
  for (const key of ["title","language","seo_title","image","credit","robots","draft","editorial_status"]) {
    if (String(old.meta.get(key) || "") !== String(next.meta.get(key) || "")) {
      fail(409,"protected_metadata","Automatic edits must preserve title, language, image, credit and visibility settings.");
    }
  }
  const before = visibleWords(old.body);
  const after = visibleWords(next.body);
  const counts = new Map();
  for (const word of before) counts.set(word,(counts.get(word) || 0)+1);
  let kept=0;
  for (const word of after) {
    const n=counts.get(word) || 0;
    if(n){ kept++;counts.set(word,n-1); }
  }
  const removed = before.length - kept;
  const added = after.length - kept;
  if (removed > Math.min(300,Math.max(2,Math.floor(before.length/4))) ||
      added > Math.min(300,Math.max(45,Math.ceil(before.length/5))) ||
      after.length < Math.ceil(before.length*0.70)) {
    fail(409,"edit_too_large","Automatic publication allows a focused edit, not a rewrite. Reduce the change or use the manual editor.");
  }
}

function convertProjection(p) {
  const {operation,slug,baseRevision,markdown,summary,attribution} = p;
  return {operation,slug,baseRevision,markdown,summary,attribution};
}
async function resolve(env,id,status,url = null,error = null) {
  return bus(env,"/resolve/" + id,{status,url,error});
}
async function resolved(env,id,status,url,error) {
  try {
    const outcome = await resolve(env,id,status,url,error);
    if (!outcome.ok) return response({error:"review_state_uncertain",message:"The review result could not be recorded. Check the article and queue."},202);
    const data = await outcome.json();
    return response(data, status === "conflict" ? 409 : ["sandbox","sync_needed","needs_check"].includes(status) ? 202 : 200);
  } catch {
    return response({error:"review_state_uncertain",message:"The review result could not be recorded. Check the article and queue."},202);
  }
}

export async function reviewAgentProposal(req,env,{id,action,loadArticle,saveArticle}) {
  if (req.method !== "POST") return response({error:"method_not_allowed"},405,{Allow:"POST"});
  const url = new URL(req.url);
  const fetchSite = req.headers.get("Sec-Fetch-Site");
  if (url.origin !== ORIGIN || req.headers.get("Origin") !== ORIGIN || (fetchSite && fetchSite !== "same-origin")) {
    return response({error:"origin_not_allowed"},403);
  }
  if (!uuidPattern.test(id)) return response({error:"proposal_not_found"},404);
  if (!["approve","reject"].includes(action)) return response({error:"invalid_action"},400);
  if (action === "approve" && (typeof loadArticle !== "function" || typeof saveArticle !== "function")) {
    return response({error:"canonical_save_unavailable"},503);
  }
  try {
    if (action === "reject") return await bus(env,"/reject/" + id,{});
    const claim = await bus(env,"/claim/" + id,{});
    if (!claim.ok) return claim;
    const {proposal:p,fromSandbox} = await claim.json();
    return await runClaimedPublication(env,id,p,{
      loadArticle,saveArticle,fromSandbox,publishAttribution:url.searchParams.get("publishAttribution") === "1"
    });
  } catch (error) {
    if (error instanceof AgentProposalError) return errorResponse(error);
    return await resolved(env,id,"needs_check",null,"canonical_save_unconfirmed");
  }
}

async function runClaimedPublication(env,id,p,{loadArticle,saveArticle,publishAttribution=false,automatic=false,fromSandbox=false,validatePrepared}) {
  try {
    const snap = await loadArticle(p.slug);
    if (p.operation === "create" ? snap !== null : (
      !snap || snap.slug !== p.slug || snap.storageSlug !== p.slug || !snap.etag ||
      typeof snap.markdown !== "string" || await articleRevision(snap.markdown) !== p.baseRevision
    )) return await resolved(env,id,"conflict",null,"current_revision_changed");
    let markdown;
    try {
      if (automatic || fromSandbox) requireEditorialBasics(p.markdown,snap?.markdown);
      markdown = preparePublishedAgentMarkdown(convertProjection(p),snap?.markdown,{publishAttribution});
      if (typeof validatePrepared === "function") {
        const validation = await validatePrepared({...p,markdown});
        if (validation === false || validation?.ok === false) {
          return await resolved(env,id,"conflict",null,"canonical_content_invalid");
        }
      }
      if (automatic) requireAutomaticEditorialBounds(p.markdown,snap?.markdown);
    } catch (error) {
      if (error instanceof AgentProposalError) {
        const status = automatic && sandboxReasons.has(error.code) ? "sandbox" : "conflict";
        return await resolved(env,id,status,null,error.code);
      }
      throw error;
    }
    // Must fail closed if the stored bytes changed since the snapshot. No automatic retry.
    const saved = await saveArticle({
      slug:p.slug, markdown, etag:snap?.etag ?? null, operation:p.operation,
      proposalId:id, previousMarkdown:snap?.markdown ?? null
    });
    if (saved?.invalid === true) return await resolved(env,id,"conflict",null,"canonical_content_invalid");
    if (saved?.conflict === true) return await resolved(env,id,"conflict",null,"current_revision_changed");
    if (saved?.ok === true) return await resolved(env,id,saved.syncNeeded ? "sync_needed":"approved",
      "/" + encodeURIComponent(p.slug),saved.syncNeeded ? "derived_sync_needed" : null);
    return await resolved(env,id,"needs_check",null,"canonical_save_unconfirmed");
  } catch (error) {
    // The precondition makes duplicates impossible, but a failed callback may have already written the Markdown.
    if (error instanceof AgentProposalError) return errorResponse(error);
    return await resolved(env,id,"needs_check",null,"canonical_save_unconfirmed");
  }
}

function summaryRow(row) {
  const {id,operation,slug,base_revision,summary,attribution,created_at,expires_at,status,url,error} = row;
  return {id,operation,slug,baseRevision:base_revision,summary,attribution:attribution ? JSON.parse(attribution):null,
    createdAt:created_at,expiresAt:expires_at,status,url,error};
}
function fullRow(row) {
  return { ...summaryRow(row), markdown:row.markdown };
}
function publicReceipt(row, duplicate = false) {
  return response({proposal:{id:row.id,status:row.status,expiresAt:row.expires_at,url:row.url ?? null,error:row.error ?? null},duplicate},202);
}

function automaticReceipt(row, duplicate) {
  const {id,status,expiresAt,error,url} = row;
  const published = status === "approved" && typeof url === "string" && url.startsWith("/") && !url.startsWith("//");
  const articleUrl = published ? new URL(url,ORIGIN).href : null;
  const editorialErrors = {
    edit_too_large:"This edit is too large for automatic publication. Reduce it to one focused change or use the manual editor.",
    protected_metadata:"Automatic edits must keep title, language, image, credit and visibility settings unchanged.",
    visibility_change:"Automatic proposals cannot hide an article from search.",
    source_required:"Add an in-text citation linked to an external public source before publishing this new or starter article.",
    history_changed:"Keep the existing article history and creation date unchanged.",
    no_change:"The proposal does not change the current article.",
    attribution_scope_unavailable:"Use revision attribution for an established article."
  };
  const messages = {
    conflict:"This proposal was not published. Read the latest article and check the conflict before trying again.",
    sync_needed:"The text was saved, but the live update could not be confirmed. Check the article before retrying.",
    needs_check:"Publication could not be confirmed. Check the article before retrying.",
    pending:"This is a previously queued proposal. No automatic publication was started.",
    processing:"This proposal is already being processed. No second write was started.",
    rejected:"This proposal was previously rejected and was not published."
  };
  const sandboxMessages = {
    edit_too_large:"This wider edit was saved in the approval sandbox. It is not published.",
    protected_metadata:"This edit changes protected article details and was saved in the approval sandbox. It is not published."
  };
  const message = status === "sandbox" ? (sandboxMessages[error] || "Saved in the approval sandbox. It is not published.") : (editorialErrors[error] || messages[status]);
  return response({
    proposal:{id,status,expiresAt:expiresAt ?? null,...(articleUrl ? {url:articleUrl} : {})},duplicate,published,
    ...(error ? {error} : {}),...(message ? {message} : {})
  }, published ? 200 : ["conflict","rejected"].includes(status) ? 409 : 202);
}

export class AgentProposals {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS proposals(
      id TEXT PRIMARY KEY NOT NULL, operation TEXT NOT NULL, slug TEXT NOT NULL, base_revision TEXT,
      markdown TEXT NOT NULL, summary TEXT NOT NULL, attribution TEXT, digest TEXT NOT NULL,
      created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, status TEXT NOT NULL, url TEXT, error TEXT
    ) WITHOUT ROWID`);
    this.lastPruned = 0;
  }
  first(query,...args) { return this.sql.exec(query,...args).toArray()[0]; }
  count(query,...args) { return this.first(query,...args).count; }
  async fetch(req) {
    const path = new URL(req.url).pathname;
    const now = Date.now();
    // Bound storage without exposing proposal content or identifiers to external request logs.
    if (now - this.lastPruned > 60000) {
      this.sql.exec("DELETE FROM proposals WHERE expires_at <= ?",now);
      this.lastPruned = now;
    }
    if (path === "/homepage-review" && req.method === "GET") {
      const rows = this.sql.exec(`SELECT slug FROM proposals
        WHERE operation='edit' AND status IN ('pending','sandbox') AND expires_at > ?
        GROUP BY slug ORDER BY MAX(created_at) DESC, slug LIMIT ?`,now,PROPOSAL_LIMITS.pending).toArray();
      return response({slugs:rows.map(row => row.slug)});
    }
    if (path === "/list" && req.method === "GET") {
      const rows = this.sql.exec(`SELECT id,operation,slug,base_revision,summary,attribution,created_at,expires_at,status,url,error
        FROM proposals WHERE expires_at > ? ORDER BY CASE status WHEN 'sandbox' THEN 0 WHEN 'pending' THEN 1 WHEN 'processing' THEN 2 ELSE 3 END, created_at DESC LIMIT 200`,now).toArray();
      return response({proposals:rows.map(summaryRow)});
    }
    if (path === "/submit" && req.method === "POST") {
      const {operation,slug,baseRevision,markdown,summary,attribution,digest,autoPublish} = await req.json();
      const existing = this.first("SELECT id,status,expires_at,url,error FROM proposals WHERE slug=? AND digest=? AND expires_at>? LIMIT 1",slug,digest,now);
      if (existing) return publicReceipt(existing,true);
      if (this.count("SELECT count(*) AS count FROM proposals WHERE created_at>?",now-DAY) >= PROPOSAL_LIMITS.perDay ||
          (autoPublish && this.count("SELECT count(*) AS count FROM proposals WHERE slug=? AND created_at>?",slug,now-DAY) >= PROPOSAL_LIMITS.autoPerSlugDay) ||
          this.count("SELECT count(*) AS count FROM proposals WHERE status IN ('pending','sandbox','processing') AND expires_at>?",now) >= PROPOSAL_LIMITS.pending ||
          this.count("SELECT count(*) AS count FROM proposals WHERE slug=? AND status IN ('pending','sandbox','processing') AND expires_at>?",slug,now) >= PROPOSAL_LIMITS.perSlug) {
        return errorResponse(new AgentProposalError(429,"queue_limit","The proposal queue limit was reached. Please try later."));
      }
      const id = crypto.randomUUID(), expires = now + DAY * PROPOSAL_LIMITS.pendingDays;
      const status = autoPublish ? "processing" : "pending";
      this.sql.exec("INSERT INTO proposals VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)",
        id,operation,slug,baseRevision,markdown,summary,attribution ? JSON.stringify(attribution):null,digest,now,expires,status);
      return publicReceipt({id,status,expires_at:expires});
    }
    const match = path.match(/^\/(detail|claim|reject|resolve)\/([^/]+)$/);
    if (!match || !uuidPattern.test(match[2]) || (match[1] === "detail" ? req.method !== "GET" : req.method !== "POST")) {
      return response({error:"proposal_not_found"},404);
    }
    const [,action,id] = match;
    // The only await precedes the SELECT and all expected-state transitions.
    const change = action === "resolve" ? await req.json() : null;
    const row = this.first("SELECT * FROM proposals WHERE id=? AND expires_at>?",id,now);
    if (!row) return response({error:"proposal_not_found"},404);
    if (action === "detail") return response({proposal:fullRow(row)});
    if (action === "resolve" ? row.status !== "processing" : !reviewable(row.status)) {
      return response({error:"proposal_not_pending",proposal:summaryRow(row)},409);
    }
    if (action === "claim") {
      this.sql.exec("UPDATE proposals SET status='processing' WHERE id=? AND status IN ('pending','sandbox')",id);
      return response({proposal:fullRow({...row,status:"processing"}),fromSandbox:row.status==="sandbox"});
    }
    const status = action === "reject" ? "rejected" : change?.status;
    if (action === "resolve" && (!statuses.has(status) || (status === "sandbox" && !sandboxReasons.has(change?.error)))) {
      return response({error:"invalid_resolution"},400);
    }
    const expires = status === "sandbox" ? row.expires_at : now + DAY * PROPOSAL_LIMITS.resolvedDays;
    const articleUrl = ["approved","sync_needed"].includes(status) ? "/" + encodeURIComponent(row.slug) : null;
    const reason = typeof change?.error === "string" ? change.error.slice(0,100) : null;
    this.sql.exec("UPDATE proposals SET status=?,expires_at=?,url=?,error=? WHERE id=?",status,expires,articleUrl,reason,id);
    return response({proposal:summaryRow({...row,status,expires_at:expires,url:articleUrl,error:reason})});
  }
}
