import { getIndexPages } from "./storage.js";
import { ORIGIN } from "./url-policy.js";

// Historical URL spellings verified against both the subject and the live destination.
export const legacyArticleAliases = new Map([
  ["sachkov-mikhail","sachkov-mic"],
  ["mic-sachkov","sachkov-mic"],
  ["mercedes-benz-fashion-week-russia","russian-fashion-week"],
  ["russian-fashion-week-mercedes-benz","russian-fashion-week"],
  ["design-zavod","dizajn-zavod"],
  ["abram-rebrov","rebrov-abram"],
  ["zotov","zotov-center"],
  ["haik-simonyan","simonyan-haik"],
  ["ksenia-sobchak","sobchak-ksenia"],
  ["marina-loshak","loshak-marina"],
  ["ernst-neizvestny","neizvestny-ernst"],
  ["blazar-moscow","blazar"],
  ["alexei-molchanov","molchanov-alexei"],
  ["aint-peter-burg-art","saint-petersburg-art"],
  ["lastik-studio","lastik"],
  ["anzor-kankulov","kankulov-anzor"],
  ["zaloopin-aleksander","zaloopin-alexander"],
  ["oh-my-ready-to-wear","oh-my-brand"],
  ["new-zealand-fashion-week","nz-fashion-week"],
  ["akiranaka","akira-naka"],
  ["afrikanskaya-moda","africi-moda"],
  ["grigoriev-appolonov-sergey","sergey-grigorev-appolonov"],
  ["the-blueprint","blueprint-the"],
  ["rustam-solntsev","solntsev-rustam"],
  ["elena-perminova","perminova-elena"],
  ["jurate-gurauskaite","gurauskaite-jurate"]
]);

const knownRoutes = new Set(["legal","free-subdomain","home","index","new"]);
const cache = new WeakMap();

// Only read the catalogue for pages with a related-links heading, and reuse one snapshot per isolate.
async function usableSlugs(env) {
  const b = env.PAGES;
  const previous = cache.get(b);
  if (previous && previous.expiry > Date.now()) return previous.slugs;
  const slugs = getIndexPages(env).then(catalogue => {
    if (!catalogue?.some(page => page.readiness)) return null;
    return new Set([...knownRoutes,...catalogue.flatMap(page => [page.slug,page.storageSlug]).filter(Boolean)]);
  }).catch(() => null);
  cache.set(b,{slugs,expiry:Date.now()+45_000});
  return slugs;
}

export async function repairRelatedLinks(html, env, slug) {
  const heading = /(<h[1-6]\b[^>]*>\s*(?:see also|related articles|related entries|см\.?\s*также)\s*[:.]?\s*<\/h[1-6]>)([\s\S]*?)(?=<h[1-6]\b|$)/gi;
  if (!heading.test(html)) return html;
  const slugs = await usableSlugs(env);
  if (!slugs) return html;
  return html.replace(heading, (match,title,block) => title+block.replace(
    /<a\b([^>]*?)\bhref\s*=\s*(["'])(.*?)\2([^>]*)>([\s\S]*?)<\/a>/gi,
    (anchor,before,quote,href,after,label) => {
      if (href.startsWith("#")) return anchor;
      let url, path;
      try {
        url = new URL(href.replace(/&amp;/g,"&"), `${ORIGIN}/${encodeURIComponent(slug)}`);
        path = decodeURIComponent(url.pathname);
      } catch { return anchor; }
      if (!["http:","https:"].includes(url.protocol) || !["indexmod.press","www.indexmod.press"].includes(url.hostname)
          || !/^\/[a-z0-9а-яё]+(?:-[a-z0-9а-яё]+)*\/?$/i.test(path)) return anchor;
      const target = path.slice(1).replace(/\/$/,"");
      if (slugs.has(target)) return anchor;
      const alias = legacyArticleAliases.get(target);
      if (!alias || !slugs.has(alias)) return label;
      const hrefAttr = `/${alias}${url.search}${url.hash}`.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
      return `<a${before}href=${quote}${hrefAttr}${quote}${after}>${label}</a>`;
    }
  ));
}
