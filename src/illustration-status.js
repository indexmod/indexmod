const pending = /(?:rights?|permission|licen[cs]e)[^.\n]{0,75}(?:pending|not (?:yet )?(?:confirmed|verified)|being (?:confirmed|verified))|(?:photo(?:graph)?|portrait|image) will (?:only )?appear[^.\n]{0,100}(?:permission|approv)|(?:права|разрешение|лицензия)[^.\n]{0,75}(?:не подтверж|уточня|на рассмотр)|(?:фото|изображение|портрет) появится[^.\n]{0,75}(?:после|одоб)/i;
const commons = /https?:\/\/(?:www\.)?creativecommons\.org\/(?:licenses\/(?:by(?:-nc)?(?:-sa|-nd)?)|publicdomain\/zero)\/\d|\bCC[ -]+BY(?:[ -]+(?:NC|SA|ND))*\b|\bCC[ -]?0\b|\bCreative Commons\b/i;

function imageUrl(raw) {
  const value = (raw || "").trim().replace(/^!?\[[^\]]*\]\(([^)]+)\)$/, "$1").replace(/^<|>$/g, "");
  return /^(?:https?:\/\/|\/(?!\/))[^\s<>"']+$/i.test(value) ? value : "";
}

export function illustrationStatus({ image = "", credit = "", content = "" } = {}) {
  const body = content.replace(/<!--[^]*?(?:-->|$)/g, "").replace(/^`{3,}[^\n]*\n[^]*?^`{3,}[^\n]*$/gm, "");
  const inline = [...body.matchAll(/!\[[^\]\n]*\]\(\s*(<[^>]+>|[^\s)]+)|<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)]
    .map(match => imageUrl(match[1] || match[2])).filter(Boolean);
  const images = new Set([imageUrl(image), ...inline].filter(Boolean));
  const inlineCredits = body.split(/\r?\n/).filter(line => /^\s*(?:[*_>]+\s*)?(?:image credit|photo(?:graph)?(?: credit)?|фото(?:графия)?|иллюстрация|лицензия|license|licence)\s*[:：]/iu.test(line));
  const credits = [credit, ...inlineCredits];
  if ([...images].some(url => /^https?:\/\/(?:www\.)?placehold\.co\//i.test(url)) || credits.some(value => pending.test(value))) return "pending";
  if (!images.size) return "none";
  return images.size === 1 && credits.some(value => commons.test(value)) ? "cc" : "no-cc";
}
