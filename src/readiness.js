// Recognize the site's legacy boilerplate, not the length of an article.
// An editorial override never bypasses explicit robots directives or drafts.
export function classifyReadiness(content = "", editorialStatus = "") {
  const clean = String(content)
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/!\[[^\]]*\]\([^\n]*?\)/g, "")
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(/^\s*\*{0,3}(?:Updated|Last updated)\b[^\n]*$/gim, "")
    .trim();
  if (editorialStatus === "template") return "editorial-template";
  if (/^\s*This is a starter template for the Indexmod article\b/i.test(clean)
    && /not yet been completed|Minimal Markdown Guide|copied together with the Indexmod article prompt/i.test(clean))
    return "starter-template";
  if (/^(?:no (?:article|text|content)(?: yet)?|article coming soon|нет статьи|нет текста|текст готовится)[.!…\s]*$/i.test(clean))
    return "empty-record";
  if (editorialStatus === "ready") return "ready";
  if (/^See article\s+\[[^\]\n]+\]\([^\n]+\)[.!\s]*$/i.test(clean)) return "duplicate-pointer";
  const corpusMarker = /relevant to Indexmod.s coverage|reference corpus|helps connect individual entries in Indexmod|archive-related subject documented in relation to fashion|in the Indexmod 2026 list/i;
  const researchMarker = /retained as a reference point for future documentation|further identification is needed before a reliable biography can be written|this (?:article|entry) (?:is|remains) (?:a )?(?:draft|placeholder|work in progress)|(?:article|entry) (?:to be completed|coming soon)|(?:статья|текст) (?:в разработке|будет дополнен[ао]?)/i;
  const strip = (value) => value
    .replace(/https?:\/\/[^\s)>]+/gi, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\[([^\]]+)\]\([^\n]*?\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .trim();
  const ancillary = /^(?:see also|citations?|references?|footnotes?|sources?|external links|further reading|updates review|revision notes|bibliography|links|ссылки|см\. также|примечания|источники|литература)(?:\s*[:：])?$/i;
  const genericHeading = /^(?:category|context|significance|chronology)$/i;
  const relevantLines = [];
  let inAncillary = false;
  let inGeneric = false;
  const marked = corpusMarker.test(clean) || researchMarker.test(clean);
  for (const line of clean.split(/\r?\n/)) {
    const visible = strip(line);
    if (!visible) continue;
    const heading = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(visible);
    if (heading || ancillary.test(visible)) {
      const title = heading?.[1] || visible;
      inAncillary = ancillary.test(title);
      inGeneric = marked && genericHeading.test(title);
      continue;
    }
    if (inAncillary || inGeneric || /^(?:image credit|image source|photo credit|источник фото)\s*:/i.test(visible)) continue;
    const parts = visible.split(/(?<=[.!?])\s+/);
    relevantLines.push(...parts.filter(part => !corpusMarker.test(part) && !researchMarker.test(part)
      && !/^Publicly verifiable information is limited|^Because the published source record is narrow/i.test(part)));
  }
  const meaningful = relevantLines.join(" ").match(/\p{L}[\p{L}\p{M}'’-]*/gu) || [];
  if (corpusMarker.test(clean) && meaningful.length < 125) return "legacy-template";
  if (researchMarker.test(clean) && meaningful.length < 65) return "research-stub";
  if (!meaningful.length && clean) return "no-article-body";
  return "ready";
}
