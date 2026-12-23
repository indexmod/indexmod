import { publicLinks } from "../url-policy.js";
import { og, structuredData } from "../meta.js";
import { adminCss } from "./admin-panel.js";

const assetVersion = "20261001-map-dot";

export default function layout(
  c,
  rightUI = "",
  meta = {},
  logoUI = "",
  { admin = false, home = false } = {}
) {
  const title = meta.title || "Indexmod";
  const description = meta.description || "Indexmod — independent fashion and art encyclopedia";
  const url = meta.url || (meta.slug
    ? `https://indexmod.press/${meta.slug}`
    : "https://indexmod.press/"
  );
  const language = meta.language || "en";
  const documentTitle = title === "Indexmod"
    ? "Indexmod — Fashion and Art Encyclopedia"
    : `${title} — Indexmod`;

  const document = `
<!doctype html>
<html lang="${escapeHtml(language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="strict-origin-when-cross-origin">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="help" href="/_contribute" title="Indexmod contribution guide">
<link rel="service-desc" href="/.well-known/indexmod-agent.json" type="application/json">
<title>${escapeHtml(documentTitle)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="robots" content="${escapeHtml(meta.robots || "index,follow,max-image-preview:large")}">
<link rel="canonical" href="${escapeHtml(url)}">
${og({ ...meta, title, description, url })}
${structuredData({ ...meta, title, description, url })}
<link rel="stylesheet" href="${styleHref("/styles/base.css")}">
${admin ? "" : `<link rel="stylesheet" href="${styleHref("/styles/view.css")}">`}
${admin ? "" : `<link rel="stylesheet" href="${styleHref("/styles/editor.css")}">`}
${admin ? "" : `<link rel="stylesheet" href="${styleHref("/styles/index.css")}">`}
<style>
.alphabet, .footer-nav, .contribution-action,
[data-contribution-editor] {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.contribution-note, .contribution-action {
  font-size: .875rem;
  line-height: 1.5;
}
.contribution-note {color:#505050;}
.footer-nav a.footer-open-call {color:#d00000;}
.footer-nav a.footer-open-call:hover {text-decoration:underline;}
.index-home {
  --home-deck: clamp(1.375rem, 3.2vw, 1.75rem);
  --home-status: clamp(1.25rem, 2.85vw, 1.5rem);
  --home-selected: clamp(1.1875rem, 2.6vw, 1.375rem);
  --home-topics: clamp(1.125rem, 2.35vw, 1.25rem);
  --home-directory: clamp(1.0625rem, 2.1vw, 1.125rem);
}
.index-masthead {
  color: #111;
  container-type: inline-size;
  max-width: none;
  margin-bottom: clamp(2.5rem, 6vw, 4.5rem);
}
.index-masthead h1 {
  font-size: clamp(2rem, 7.6vw, 5.125rem);
  font-size: clamp(2rem, 8.15cqi, 5.125rem);
  line-height: 1.05;
  text-wrap: balance;
  margin-bottom: 1rem;
}
.index-masthead .index-deck {
  max-width: 100%;
  font-size: var(--home-deck);
  line-height: 1.35;
  margin-bottom: .75rem;
}
.index-masthead .index-status {
  color: #505050;
  font-size: var(--home-status);
  line-height: 1.4;
  margin-bottom: 1.5rem;
}
.selected-reading {font-size:var(--home-selected);}
.index-home .index-topics {font-size:var(--home-topics);}
.index-home .index-topics .contribution-note {font-size:inherit;}
.selected-reading h2, .index-topic-heading {
  color: #111;
  font-size: inherit;
  font-weight: 700;
  line-height: 1.35;
  margin: 0 0 .45rem;
}
.index-topic-heading:not(:first-child) {margin-top:1rem;}
.index-topics section[aria-labelledby="under-review"] {margin-top:1rem;}
.selected-reading-list {
  display:flex;
  flex-wrap:wrap;
  align-items:baseline;
  gap:.25rem 1.25rem;
  list-style:none;
  padding:0;
  margin:0;
  max-width:54rem;
  line-height:1.55;
}
.selected-reading-list li {min-width:0; max-width:100%; overflow-wrap:anywhere;}
.index-home .alphabet, .index-home .index-group {font-size:var(--home-directory);}
.index-home .letter {
  font-size:inherit;
  font-weight:700;
  line-height:1.3;
}
.index-home .index-group + .index-group {margin-top:1.5rem;}
.index-home .footer-nav {font-size:1rem;}
.contribution-topic {display:flex;align-items:baseline;gap:.6rem;}
.contribution-topic > a:last-child {white-space:nowrap;}
.contribution-action, .contribution-note a {
  color: #1a73e8;
  font-weight: 600;
  text-decoration: none;
}
.contribution-action:focus-visible, .contribution-note a:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 3px;
}
.article-actions {display:flex;flex-wrap:wrap;align-items:baseline;gap:.45rem 1rem;margin:.5rem 0 1rem;}
.article-task-copy {border:0;background:none;padding:0;cursor:pointer;text-align:left;}
.article-task-status:empty {display:none;}
.article-task-fallback[hidden] {display:none;}
.article-task-fallback textarea {display:block;width:100%;max-width:38rem;box-sizing:border-box;font:inherit;margin:.5rem 0 1rem;}
</style>
${admin ? adminCss : ""}
</head>
<body${admin ? ' class="admin-page"' : home ? ' class="index-home"' : ""}>
${statusHeader()}
<header class="site-header">
<div class="site-brand">
<a href="/" class="logo" aria-label="Indexmod home">
<img src="/logo.svg" alt="Indexmod" width="48" height="48">
</a>
${logoUI}
</div>
<div class="actions">
${rightUI}
</div>
</header>
<main>
${c}
</main>
${admin ? "" : `<footer class="site-footer">
<nav class="footer-nav" aria-label="Footer links">
  <a class="footer-mini-logo" href="/" aria-label="Indexmod home">
    <img src="/logo.svg" alt="" width="24" height="24">
  </a>
  <a class="footer-open-call" href="/free-subdomain">Open Call Free subdomain 2027</a>
  <a href="/editor">Editor’s Column</a>
  <a href="https://indexmod.substack.com/">Indexmod Field Notes ↗</a>
  <a href="https://onair.indexmod.press/">Listen on Air</a>
  <a href="/legal">Legal</a>
  <a href="/legal#privacy">Privacy</a>
  <a href="/legal#cookies">Cookies</a>
  <a href="/legal#copyright">Copyright</a>
  <a href="/legal#contact">Contact</a>
  <a href="https://mod.indexmod.press/">Mod Chat</a>
</nav>
</footer>
${consentBanner()}`}
${statusScript()}
${admin ? "" : analyticsConsentScript()}
</body>
</html>
`;
  return openLinksInNewTabs(meta.robots?.includes("noindex") ? document : publicLinks(document));
}

export function attachStatusHeader(documentHtml = "") {
  let html = String(documentHtml);

  if (!html) {
    return html;
  }

  html = versionStyleLinks(html);
  html = openLinksInNewTabs(html);

  if (html.includes("id=\"operation-status\"")) {
    return html;
  }

  html = html.replace(/<body([^>]*)>/i, (match) => `${match}\n${statusHeader()}`);

  if (html.includes("</body>")) {
    return html.replace(/<\/body>/i, `${statusScript()}\n</body>`);
  }

  return `${html}\n${statusScript()}`;
}

function styleHref(path) {
  return `${path}?v=${assetVersion}`;
}

function versionStyleLinks(html) {
  return html.replace(
    /href="(\/styles\/(?:base|view|editor|index)\.css)(?:\?[^"]*)?"/g,
    (match, path) => `href="${styleHref(path)}"`
  );
}

function openLinksInNewTabs(html = "") {
  return String(html).replace(/<a\b([^>]*)>/gi, (match, attributes) => {
    if (/\sdata-contribution-edit(?:\s|$)/i.test(attributes) || /\shref\s*=\s*["']\/(?:edit(?:\/|["'?])|new["'?])/i.test(attributes)) {
      return match;
    }

    let nextAttributes = attributes;

    if (!/\starget\s*=/i.test(nextAttributes)) {
      nextAttributes += ` target="_blank"`;
    }

    if (!/\srel\s*=/i.test(nextAttributes)) {
      nextAttributes += ` rel="noopener noreferrer"`;
    }

    return `<a${nextAttributes}>`;
  });
}

function statusHeader() {
  return `<header id="operation-status" class="operation-status" aria-live="polite" aria-atomic="true"></header>`;
}

function consentBanner() {
  return `<section id="cookie-consent" class="cookie-consent" aria-label="Analytics consent" hidden>
  <p>
    Indexmod uses optional analytics to understand site visits.
  </p>
  <div class="cookie-consent-actions">
    <a href="/legal#privacy">Privacy</a>
    <button type="button" data-consent-reject>Reject</button>
    <button type="button" data-consent-accept>Accept analytics</button>
  </div>
</section>`;
}

function analyticsConsentScript() {
  return `<script>
(function(){
  const key = "indexmod.analyticsConsent";
  const banner = document.getElementById("cookie-consent");
  let analyticsStarted = false;
  const hash = window.location.hash;
  const source = hash === "#from-map" ? "map" : hash === "#map-pick" ? "map_pick" :
    hash === "#attention" ? "attention" : "site";
  const editor = document.querySelector("[data-contribution-editor]");
  const mode = editor?.dataset.contributionEditor;
  const editRoute = window.location.pathname.startsWith("/edit/");
  const editorMode = window.location.pathname === "/new" ? "new" : editRoute ? mode : "";
  if (source === "map" || source === "map_pick" || source === "attention") {
    const edit = document.querySelector("[data-contribution-edit]");
    if (edit) edit.setAttribute("href", edit.getAttribute("href") + hash);
  }

  function trackContribution(stage, path) {
    if (!analyticsStarted || !["new", "edit"].includes(editorMode)) return;
    try {
      const target = new URL(path, window.location.origin);
      if (target.origin !== window.location.origin) return;
      const params = { contribution_source: source, contribution_type: editorMode };
      if (hash === "#assistant") params.contribution_actor = "assistant_declared";
      if (target.pathname !== "/new") params.article_url = window.location.origin + target.pathname;
      window.gtag("event", "indexmod_contribution_" + stage, params);
    } catch {}
  }

  window.IndexmodContribution = { saved: path => trackContribution("saved", path) };

  const gatewaySignals = new Set();
  window.IndexmodAgentGateway = { record: stage => {
    if (!["portal_visit", "delegation_copied"].includes(stage)) return;
    if (!analyticsStarted) { gatewaySignals.add(stage); return; }
    window.gtag("event", "indexmod_agent_" + stage);
  } };


  function storedConsent(){
    try {
      return window.localStorage.getItem(key);
    }
    catch(error){
      return null;
    }
  }

  function saveConsent(value){
    try {
      window.localStorage.setItem(key, value);
    }
    catch(error){}
  }

  function hideBanner(){
    if(banner) banner.hidden = true;
  }

  function showBanner(){
    if(banner) banner.hidden = false;
  }

  function loadScript(src){
    const script = document.createElement("script");
    script.async = true;
    script.src = src;
    document.head.appendChild(script);
  }

  function startGoogleTagManager(){
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      "gtm.start": new Date().getTime(),
      event: "gtm.js"
    });
    loadScript("https://www.googletagmanager.com/gtm.js?id=GTM-W447XBTZ");
  }

  function startGoogleAnalytics(){
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function(){
      window.dataLayer.push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("config", "G-RERFC3F88M");
    loadScript("https://www.googletagmanager.com/gtag/js?id=G-RERFC3F88M");
  }

  function observeTraffic() {
    if (typeof fetch !== "function" || typeof window.setTimeout !== "function") return;
    let sent = false;
    const allowed = ["owner", "human", "ai_agent", "crawler", "unknown"];
    const timer = window.setTimeout(() => record(false), 8000);
    const interaction = event => {
      if (event.isTrusted && document.visibilityState === "visible" && !navigator.webdriver &&
          !["Shift", "Control", "Alt", "Meta"].includes(event.key)) record(true);
    };
    function record(active) {
      if (sent) return;
      sent = true;
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", interaction, true);
      document.removeEventListener("keydown", interaction, true);
      window.removeEventListener("pagehide", leaving);
      fetch("/_traffic_observe", {
        method:"POST", credentials:"same-origin", cache:"no-store", keepalive:true,
        headers:{"X-Indexmod-Interaction":active ? "1" : "0"}
      }).then(response => response.ok ? response.json() : null).then(result => {
        if (allowed.includes(result?.group)) {
          window.gtag("event", "indexmod_traffic_observed", { indexmod_traffic_group:result.group });
        }
      }).catch(() => {});
    }
    function leaving() { record(false); }
    document.addEventListener("pointerdown", interaction, true);
    document.addEventListener("keydown", interaction, true);
    window.addEventListener("pagehide", leaving);
  }

  function startAnalytics(){
    if(analyticsStarted) return;
    analyticsStarted = true;
    startGoogleTagManager();
    startGoogleAnalytics();
    const path = editRoute ? window.location.pathname.slice("/edit".length) : window.location.pathname;
    trackContribution("opened", path);
    observeTraffic();
    for (const stage of gatewaySignals) window.IndexmodAgentGateway.record(stage);
    gatewaySignals.clear();
  }

  if(storedConsent() === "accepted"){
    startAnalytics();
    hideBanner();
  }
  else if(storedConsent() === "rejected"){
    hideBanner();
  }
  else {
    showBanner();
  }

  if(banner){
    const accept = banner.querySelector("[data-consent-accept]");
    const reject = banner.querySelector("[data-consent-reject]");

    if(accept){
      accept.addEventListener("click", function(){
        saveConsent("accepted");
        hideBanner();
        startAnalytics();
      });
    }

    if(reject){
      reject.addEventListener("click", function(){
        saveConsent("rejected");
        hideBanner();
      });
    }
  }
})();
</script>`;
}

function statusScript() {
  return `<script>
(function(){
  const status = document.getElementById("operation-status");
  if(!status) return;

  const slowDelay = 300;
  const doneDelay = 900;
  const frames = ["●", "● ●", "● ● ●", "● ● ● ●", "● ● ● ● ●", "● ● ● ● ● ●"];
  let active = null;

  function clearActive(task){
    if(task && task.timer) clearTimeout(task.timer);
    if(task && task.interval) clearInterval(task.interval);
    if(active === task) active = null;
  }

  function show(text){
    status.textContent = text;
    status.classList.add("is-visible");
  }

  function hide(){
    status.classList.remove("is-visible");
    status.textContent = "";
  }

  function start(label){
    const task = {
      label,
      startedAt: Date.now(),
      shown: false,
      frame: 0,
      timer: 0,
      interval: 0
    };

    task.timer = setTimeout(function(){
      task.shown = true;
      show(label + " " + frames[task.frame]);
      task.interval = setInterval(function(){
        task.frame = (task.frame + 1) % frames.length;
        show(label + " " + frames[task.frame]);
      }, 180);
    }, slowDelay);

    active = task;
    return task;
  }

  function done(task, label){
    if(!task) return;
    const wasShown = task.shown;
    clearActive(task);

    if(wasShown){
      show(label || (task.label + " done"));
      setTimeout(hide, doneDelay);
    }
  }

  function fail(task, label){
    if(!task) return;
    const wasShown = task.shown;
    clearActive(task);

    if(wasShown){
      show(label || (task.label + " failed"));
      setTimeout(hide, doneDelay * 2);
    }
  }

  function labelForUrl(input){
    const value = typeof input === "string" ? input : (input && input.url) || "";
    let pathname = value;

    try {
      pathname = new URL(value, location.href).pathname;
    }
    catch(error){}

    if(pathname === "/_save") return "Saving";
    if(pathname === "/_prompt") return "Saving prompt";
    if(pathname === "/_admin/permalink") return "Saving permalink";
    if(pathname === "/_admin/delete") return "Deleting";
    if(pathname === "/_admin/delete-many") return "Deleting";
    if(pathname === "/_list") return "Loading list";
    if(pathname.startsWith("/_get/")) return "Opening page";
    return "Working";
  }

  window.IndexmodStatus = {
    start,
    done,
    fail,
    show,
    hide,
    run: async function(label, promise){
      const task = start(label);
      try {
        const result = await promise;
        done(task, label + " done");
        return result;
      }
      catch(error){
        fail(task, label + " failed");
        throw error;
      }
    }
  };

  const originalFetch = window.fetch;
  if(originalFetch){
    window.fetch = async function(input, init){
      if (input === "/_traffic_observe") return originalFetch.apply(this, arguments);
      const task = start(labelForUrl(input));
      try {
        const response = await originalFetch.apply(this, arguments);
        if(response.ok) done(task);
        else fail(task);
        return response;
      }
      catch(error){
        fail(task);
        throw error;
      }
    };
  }

  document.addEventListener("click", function(event){
    const link = event.target.closest && event.target.closest("a[href]");
    if(!link || link.target || link.hasAttribute("download")) return;

    let url;
    try {
      url = new URL(link.href, location.href);
    }
    catch(error){
      return;
    }

    if(url.origin !== location.origin) return;
    start("Opening page");
  }, true);

  window.addEventListener("beforeunload", function(){
    if(!active) start("Opening page");
  });

  window.addEventListener("load", function(){
    const nav = performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    if(!nav) return;

    const duration = Math.round(nav.responseEnd - nav.startTime);
    if(duration > 700){
      show("Page opened " + duration + "ms");
      setTimeout(hide, doneDelay);
    }
  });
})();
</script>`;
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
