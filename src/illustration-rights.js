import { renderPage } from "./render.js";
import { getIndexPages } from "./storage.js";
import { isPublicPage } from "./url-policy.js";

export const RIGHTS_ROUTE = "/admin/illustrations";
const groups = [
  ["pending", "На рассмотрении"],
  ["cc", "С кредитом Creative Commons"],
  ["no-cc", "Без кредита Creative Commons"]
];
const known = new Set(["none", ...groups.map(([key]) => key)]);
const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
const headers = {
  "Cache-Control":"private, no-store",
  "X-Robots-Tag":"noindex, nofollow",
  "X-Frame-Options":"DENY",
  "Content-Security-Policy":"frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  "Referrer-Policy":"same-origin"
};

function report(catalogue) {
  const pages = (catalogue || []).filter(isPublicPage).sort((a,b) =>
    (a.title || a.slug).localeCompare(b.title || b.slug, "ru") || a.slug.localeCompare(b.slug));
  const ready = Array.isArray(catalogue) && pages.every(page => known.has(page.illustrationStatus));
  if (!ready) return '<h1>Права на иллюстрации</h1><p>Сводка пока недоступна: обновляется каталог статей.</p>';
  return `<style>
.illustration-report{max-width:52rem}
.illustration-report section{border-top:1px solid #ccc;margin-top:1.15rem;padding-top:.55rem}
.illustration-report h2{margin:.3rem 0}
.illustration-report ul{margin:.4rem 0 .75rem;padding-left:1.45rem}
.illustration-report a{overflow-wrap:anywhere}
</style>
<div class="illustration-report">
<h1>Права на иллюстрации</h1>
<p>Считаются опубликованные страницы с изображениями, превью или заглушками. В каждом блоке до пяти ссылок по алфавиту. Данные обновляются при изменении статей.</p>
${groups.map(([key,label]) => {
    const matches = pages.filter(page => page.illustrationStatus === key);
    return `<section data-illustration-group="${key}"><h2>${label}: ${matches.length}</h2>${matches.length ? `<ul>${matches.slice(0,5).map(page => `<li><a href="/${encodeURIComponent(page.slug)}">${escape(page.title || page.slug)}</a></li>`).join("")}</ul>` : ""}</section>`;
  }).join("")}
<p class="admin-muted">«Без кредита Creative Commons» включает изображения с отдельным разрешением и изображения без указанной лицензии. Сводка отражает подписи в статьях, а не юридическую проверку.</p>
</div>`;
}

// Only called after the worker's existing /admin/* authentication gate.
export async function illustrationRights(req, env) {
  if (!["GET","HEAD"].includes(req.method)) return new Response("Метод не поддерживается.",{status:405,headers:{...headers, Allow:"GET, HEAD"}});
  try {
    const response = renderPage(report(await getIndexPages(env)),
      '<a href="/admin/panel" target="_self">К списку статей</a>',
      { title:"Права на иллюстрации", language:"ru", robots:"noindex,nofollow", slug:"admin/illustrations" },
      {admin:true});
    const out = new Headers(response.headers);
    for (const [name,value] of Object.entries(headers)) out.set(name,value);
    return new Response(req.method === "HEAD" ? null : response.body,{status:response.status,headers:out});
  } catch (error) {
    console.error("Illustration report:", error?.name || "Error");
    return new Response(req.method === "HEAD" ? null : "Не удалось открыть отчёт.",{status:503,headers});
  }
}
