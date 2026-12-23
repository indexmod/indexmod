import { isPublicPage } from "./url-policy.js";

const DAY = 86_400_000;
const MOSCOW = 3 * 3_600_000;
const SERVICE = new Set(["2026", "legal", "free-subdomain", "document-your-work", "api", "mcp", "editor"]);
const TOPICS = [
  ["fashion-weeks", /fashion weeks?|недел[яиюье]\s+мод/iu],
  ["fashion-design", /designers?|couture|tailoring|textiles?|дизайнер|кутюр|текстил/iu],
  ["galleries", /galler(?:y|ies)|галере/iu],
  ["museums", /museums?|музе[йяеию]/iu],
  ["art-fairs", /art fairs?|art basel|cosmoscow|арт[- ]ярмарк/iu],
  ["biennials", /biennial|biennale|биеннале|триеннале|triennial/iu],
  ["photography", /photograph|фотограф/iu],
  ["film", /filmmaker|film festival|film director|cinema|кинематограф|кинофестивал|кинорежисс/iu],
  ["performance", /performance art|choreograph|dance compan|перформанс|хореограф/iu],
  ["digital-art", /digital art|generative art|new media art|цифровое искусство|генеративное искусство/iu],
  ["africa", /africa|lagos|ghana|kenya|nigeria|senegal|botswana|african|африка|лагос|нигерия/iu],
  ["east-asia", /east asia|china|chinese|japan|tokyo|korea|seoul|shanghai|китай|япон|токио|коре[яий]/iu],
  ["latin-america", /latin america|chile|santiago|brazil|mexico|colombia|латиноамерик|чили|сантьяго|бразил/iu],
  ["eurasia", /post-soviet|central asia|kazakhstan|uzbekistan|caucasus|tbilisi|постсовет|казахстан|кавказ|тбилиси/iu],
  ["middle-east", /middle east|abu dhabi|dubai|sharjah|qatar|saudi|абу[- ]даби|дубай|шардж|катар/iu],
];
const TOPIC_IDS = new Set(TOPICS.map(([id]) => id));
const REGIONS = new Set(["africa", "east-asia", "latin-america", "eurasia", "middle-east"]);
const BACK_MATTER = /^(?:see also|citations?|references?|footnotes?|sources?|external links|further reading|updates review|revision notes|bibliography|links|ссылки|см\. также|примечания|источники|литература|обзор обновлений)(?:\s*[:：])?$/iu;
const SOURCE_HEADING = /^(?:citations?|references?|footnotes?|sources?|bibliography|примечания|источники|литература)(?:\s*[:：])?$/iu;

function topicIds(text) {
  return TOPICS.filter(([, pattern]) => pattern.test(text)).map(([id]) => id);
}

function words(text) {
  return text.match(/\p{L}[\p{L}\p{M}'’-]*/gu)?.length || 0;
}

// Compact editorial signals. This runs when storage already has the Markdown,
// never while the homepage is downloading or opening individual articles.
export function readingSignals(markdown = "", title = "") {
  const clean = String(markdown)
    .replace(/^\s*---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n?/, "")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/^\s*(?:```|~~~)[^\n]*\n[\s\S]*?^\s*(?:```|~~~)[^\n]*$/gm, "");
  const domains = new Set();
  const body = [];
  let section = "body";
  for (const line of clean.split(/\r?\n/)) {
    const heading = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)?.[1];
    if (heading) {
      section = SOURCE_HEADING.test(heading) ? "sources" : BACK_MATTER.test(heading) ? "skip" : "body";
      if (section === "body") body.push(heading);
      continue;
    }
    const withoutMedia = line.replace(/!\[[^\]]*\]\([^\n]*?\)/g, "").replace(/\{\{[^}]+\}\}/g, "");
    if (section !== "skip" && !/^\s*(?:\*{0,2})(?:image|photo|portrait|фото|портрет|источник фото)\s*[:：]/iu.test(withoutMedia)) {
      for (const match of withoutMedia.matchAll(/\]\((https?:\/\/[^\s<>()]+)\)/gi)) {
        try {
          const host = new URL(match[1]).hostname.toLowerCase().replace(/^www\./, "");
          if (!/(^|\.)(indexmod\.press|creativecommons\.org|wikimedia\.org|wikipedia\.org|facebook\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com|pinterest\.com|youtube\.com|youtu\.be)$/.test(host)) domains.add(host);
        } catch { /* malformed URL is not a source */ }
      }
    }
    if (section === "body" && !/^\s*<\/?(?:a|img)\b/i.test(withoutMedia)) {
      body.push(withoutMedia.replace(/\[([^\]]+)\]\([^\n]*?\)/g, "$1").replace(/https?:\/\/[^\s]+/gi, ""));
    }
  }
  const narrative = body.join("\n");
  const count = words(narrative);
  const blocks = body.filter(line => words(line) >= 18).length;
  return {
    words: Math.min(count, 1000),
    blocks: Math.min(blocks, 8),
    sources: Math.min(domains.size, 5),
    topics: topicIds(title + "\n" + narrative.slice(0, 900)),
  };
}

function date(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return NaN;
  const t = Date.parse(value);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value ? t : NaN;
}

function dailyNoise(day, slug) {
  let n = 2166136261;
  for (const ch of day + "|" + slug) n = Math.imul(n ^ ch.codePointAt(0), 16777619);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function quality(signal) {
  return Math.min(signal.words, 240) / 240 * 22
    + Math.min(signal.blocks, 5) * 4 + Math.min(signal.sources, 4) * 13;
}

const subject = slug => slug.replace(/-(?:en|ru|fr|de|es|it|pt|ar|zh|ja|ko|uk)(?:-[a-z]{2})?$/i, "");

// A single Moscow calendar day shares the same ranks for an unchanged catalogue.
export function selectReading(pages, now = Date.now()) {
  const day = new Date(Number(now) + MOSCOW).toISOString().slice(0, 10);
  const today = Date.parse(day);
  const age = value => Number.isFinite(value) && value <= today ? (today - value) / DAY : Infinity;
  const candidates = pages.flatMap(page => {
    const s = page.reading;
    if (page.readiness !== "ready" || !isPublicPage(page) || SERVICE.has(page.slug)
      || !(s?.sources >= 1 && s?.words >= 75 && s?.blocks >= 2)) return [];
    const created = age(date(page.created));
    const updated = age(date(page.updated));
    const topics = [...new Set(Array.isArray(s.topics) ? s.topics.filter(x => TOPIC_IDS.has(x)) : [])];
    return [{page, created, recent: Math.min(created, updated), topics, rank: quality(s) + 32 * dailyNoise(day, page.slug)}];
  });

  // Recent editorial activity must cover at least two distinct subjects to
  // count as a theme; one translation or one isolated edit cannot create one.
  const signals = new Map();
  const active = new Set();
  for (const article of [...candidates].sort((a, b) => a.recent - b.recent || a.page.slug.localeCompare(b.page.slug))) {
    const key = subject(article.page.slug);
    if (article.recent > 14 || active.has(key)) continue;
    active.add(key);
    for (const topic of article.topics) {
      const current = signals.get(topic) || { count: 0, weight: 0 };
      current.count++;
      current.weight += 15 - article.recent;
      signals.set(topic, current);
    }
  }
  const themes = [...signals].filter(([, m]) => m.count >= 2)
    .map(([topic, m]) => ({ topic, score: m.weight * (REGIONS.has(topic) ? 1.15 : 1) + dailyNoise(day, topic) * 8 }))
    .sort((a, b) => b.score - a.score || a.topic.localeCompare(b.topic));

  const chosen = [];
  const used = new Set();
  function take(pool, n, bonus = () => 0) {
    let count = 0;
    for (const item of [...pool].sort((a, b) => b.rank + bonus(b) - a.rank - bonus(a) || a.page.slug.localeCompare(b.page.slug))) {
      if (count === n) break;
      const key = subject(item.page.slug);
      if (used.has(key)) continue;
      used.add(key);
      chosen.push(item.page);
      count++;
    }
    return count;
  }

  const fresh = candidates.filter(x => x.created <= 21);
  const archive = candidates.filter(x => x.created > 60 && Number.isFinite(x.created));
  take(fresh, 3, x => 21 - x.created);
  take(archive, 4, x => (x.recent <= 14 ? 8 : 0));
  const top = themes[0]?.topic;
  if (top) {
    const related = candidates.filter(x => x.topics.includes(top));
    const old = related.filter(x => x.created > 60 && Number.isFinite(x.created));
    const oldCount = take(old, 1);
    take(related, 3 - oldCount, x => Math.max(0, 14 - x.recent));
  }

  take(candidates, 10 - chosen.length, x => Math.max(0, 14 - x.recent));
  return { pages: chosen, theme: top || null, day };
}

export function featuredReading(pages, fallbackSlugs, mode, now = Date.now()) {
  if (mode === "daily") {
    try {
      const selection = selectReading(pages, now).pages;
      if (selection.length === 10) return selection;
    } catch { /* The existing static selection remains available. */ }
  }
  const ready = new Map(pages.filter(p => p.readiness === "ready" && isPublicPage(p)).map(p => [p.slug, p]));
  return fallbackSlugs.map(slug => ready.get(slug)).filter(Boolean);
}
