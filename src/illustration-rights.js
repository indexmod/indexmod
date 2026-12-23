import audit from "./illustration-audit.json" with { type: "json" };
import { renderPage } from "./render.js";
import { ORIGIN } from "./url-policy.js";

export const RIGHTS_ROUTE = "/admin/illustrations";
const PREFIX = "__indexmod_admin/illustration-rights/v1/";
const PAGE_SIZE = 25;
const MAX_BODY_BYTES = 16_384;
const MAX_NOTE = 1_500;
const ID = /^[A-Za-z0-9_-]{8,80}$/;
const statusLabels = new Map([
  ["new", "Проверить права"],
  ["draft", "Запрос подготовлен"],
  ["sent", "Запрос отправлен"],
  ["granted", "Разрешение получено"],
  ["denied", "В разрешении отказано"],
  ["licensed", "Лицензия подтверждена"],
  ["replaced", "Заменено или снято"]
]);
const kindLabels = new Map([
  ["visible", "Изображение в тексте"],
  ["placeholder", "Серая заглушка"],
  ["preview", "Только превью ссылки"]
]);
const keyFor = id => PREFIX + id + ".json";
const text = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const html = (value = "") => String(value).replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const privateHeaders = {
  "Cache-Control":"private, no-store",
  "X-Robots-Tag":"noindex, nofollow",
  "X-Frame-Options":"DENY",
  "Content-Security-Policy":"frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  "Referrer-Policy":"same-origin"
};
const plain = (value, status, headers = {}) => new Response(value, {
  status, headers: { ...privateHeaders, "Content-Type":"text/plain; charset=utf-8", ...headers }
});

function safeUrl(value, article = false) {
  if (typeof value !== "string" || value.length > 4096) return "";
  try {
    const url = new URL(value, article ? ORIGIN : undefined);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return "";
    if (article && (url.origin !== ORIGIN || !/^\/[^/_][^/]*\/?$/.test(url.pathname))) return "";
    return url.href;
  } catch {
    return "";
  }
}

function normalizeAudit(raw) {
  const items = new Map();
  for (const row of Array.isArray(raw?.items) ? raw.items : []) {
    if (!row || typeof row.id !== "string" || !ID.test(row.id) || items.has(row.id)) continue;
    const article = safeUrl(row.article, true);
    if (!article || !kindLabels.has(row.kind)) continue;
    const related = Array.isArray(row.related) ? row.related.slice(0, 25) : [];
    items.set(row.id, {
      id: row.id, article,
      title: text(row.title, 240) || new URL(article).pathname,
      source: safeUrl(row.source),
      image: safeUrl(row.image),
      credit: text(row.credit, 800),
      finding: text(row.finding, 300),
      related: [...new Set(related.map(link => safeUrl(link, true)).filter(link => link && link !== article))],
      kind: row.kind,
      status: statusLabels.has(row.initialStatus) ? row.initialStatus : "new"
    });
  }
  return { items, scannedAt: text(raw?.scannedAt, 40), coverage: text(raw?.coverage, 400) };
}

const liveAudit = normalizeAudit(audit);

function filters(query) {
  return {
    q: text(query.get("q"), 160),
    kind: kindLabels.has(query.get("kind")) ? query.get("kind") : "",
    status: statusLabels.has(query.get("status")) ? query.get("status") : "",
    page: /^[1-9]\d{0,6}$/.test(query.get("page") || "") ? Number(query.get("page")) : 1
  };
}

function href(filter, page = filter.page) {
  const params = new URLSearchParams();
  for (const key of ["q","kind","status"]) if (filter[key]) params.set(key, filter[key]);
  if (page > 1) params.set("page", String(page));
  return RIGHTS_ROUTE + (params.size ? "?" + params : "");
}

async function listTracked(bucket, items) {
  const saved = new Map();
  let cursor;
  do {
    const page = await bucket.list({ prefix:PREFIX, include:["customMetadata"], limit:1000, ...(cursor ? {cursor} : {}) });
    for (const row of page.objects) {
      if (!row.key.startsWith(PREFIX) || !row.key.endsWith(".json")) continue;
      const id = row.key.slice(PREFIX.length, -5);
      if (items.has(id)) saved.set(id, row.customMetadata || {});
    }
    const next = page.truncated ? page.cursor : undefined;
    if (page.truncated && (!next || next === cursor)) throw new Error("Missing rights pagination cursor");
    cursor = next;
  } while (cursor);
  return saved;
}

function viewAudit(current, saved, filter) {
  const counts = { visible:0, placeholder:0, preview:0 };
  const statusCounts = new Map([...statusLabels.keys()].map(status => [status,0]));
  const q = filter.q.toLocaleLowerCase("ru");
  const matches = [];
  for (const item of current.items.values()) {
    const savedStatus = saved.get(item.id)?.status;
    const status = statusLabels.has(savedStatus) ? savedStatus : item.status;
    counts[item.kind]++;
    statusCounts.set(status, statusCounts.get(status) + 1);
    if ((filter.kind && item.kind !== filter.kind) || (filter.status && status !== filter.status)) continue;
    if (q && ![item.title,item.article,item.credit,item.source,item.image,item.finding,...item.related]
      .join("\n").toLocaleLowerCase("ru").includes(q)) continue;
    matches.push({ ...item, status, saved: saved.has(item.id) });
  }
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  filter.page = Math.min(filter.page, pages);
  const rows = matches.slice((filter.page - 1) * PAGE_SIZE, filter.page * PAGE_SIZE);
  return { counts, statusCounts, rows, pages, total: matches.length, filter };
}

function option(map, selected, all = "") {
  return (all ? '<option value="">' + html(all) + '</option>' : "") +
    [...map].map(([value,label]) =>
      `<option value="${value}"${value === selected ? " selected" : ""}>${html(label)}</option>`).join("");
}

function extLink(url, label) {
  return `<a href="${html(url)}" target="_blank" rel="noopener noreferrer">${html(label)}</a>`;
}

function row(item, filter) {
  const returnTo = [
    ["q", filter.q], ["kind", filter.kind], ["filterStatus", filter.status], ["page", String(filter.page)]
  ].map(([key,value]) => `<input type="hidden" name="${key}" value="${html(value)}">`).join("");
  const updated = item.updated ? ` · обновлено <time datetime="${html(item.updated)}">${html(item.updated.slice(0,10))}</time>` : "";
  return `<li class="rights-row" id="rights-${item.id}">
    <h2>${extLink(item.article, item.title)}</h2>
    <p class="rights-kind ${item.kind}">${html(kindLabels.get(item.kind))}${updated}</p>
    ${item.finding ? `<p>${html(item.finding)}</p>` : ""}
    ${item.credit ? `<p><b>Кредит:</b> ${html(item.credit)}</p>` : '<p class="admin-muted">Кредит не найден.</p>'}
    <p class="rights-links">${item.source ? extLink(item.source, "Источник") : ""}
      ${item.image && item.image !== item.source ? extLink(item.image, "Открыть файл изображения") : ""}
      ${!item.source && !item.image ? '<span class="admin-muted">Ссылка на источник не найдена.</span>' : ""}
    </p>
    ${item.related.length ? `<details class="rights-related"><summary>Ещё в статьях (${item.related.length})</summary>
      <ul>${item.related.map(url => `<li>${extLink(url, new URL(url).pathname)}</li>`).join("")}</ul></details>` : ""}
    <form method="post" action="${RIGHTS_ROUTE}" class="rights-update">
      <input type="hidden" name="id" value="${item.id}">${returnTo}
      <label>Статус <select name="status">${option(statusLabels, item.status)}</select></label>
      <label>Заметка редакции <textarea name="note" rows="2" maxlength="${MAX_NOTE}" placeholder="Контакт, дата письма, ответ или подтверждение лицензии">${html(item.note)}</textarea></label>
      <button type="submit">Сохранить</button>
    </form>
  </li>`;
}

function pageHtml(current, view, flash) {
  const { counts, statusCounts, rows, pages, total, filter } = view;
  const sum = counts.visible + counts.placeholder + counts.preview;
  return `<style>
  .rights-panel {max-width:72rem}
  .rights-summary {display:flex;flex-wrap:wrap;gap:.45rem 1rem;margin:1.2rem 0}
  .rights-summary a,.rights-nav a {border:1px solid #bbb;padding:.4rem .7rem;display:inline-block}
  .rights-filter,.rights-update {display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr) auto;gap:.6rem;align-items:end}
  .rights-update {grid-template-columns:minmax(0,1fr) minmax(0,2fr) auto}
  .rights-panel select,.rights-panel textarea,.rights-panel input[type=search] {display:block;width:100%;margin-top:.2rem;color:#111;background:#fff;border:1px solid #999;padding:.45rem;font-size:16px}
  .rights-panel textarea {min-height:0;resize:vertical}
  .rights-panel button {border:1px solid #bbb;background:#fff;cursor:pointer;padding:.48rem .65rem;min-height:2.35rem}
  .rights-list {padding:0;list-style:none}
  .rights-row {border-top:1px solid #ccc;padding:1rem 0;overflow-wrap:anywhere;scroll-margin-top:1rem}
  .rights-row h2,.rights-row p {margin:0 0 .4rem}
  .rights-kind {font-size:.85em;color:#555}
  .rights-kind.visible {color:#89342b}
  .rights-links {display:flex;gap:.4rem 1.1rem;flex-wrap:wrap}
  .rights-related {margin:0 0 .6rem;color:#444}
  .rights-related summary {cursor:pointer}
  .rights-nav {display:flex;align-items:center;gap:.7rem;flex-wrap:wrap}
  #rights-feedback {color:#225d31}
  @media(max-width:700px){.rights-filter,.rights-update{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media(max-width:430px){.rights-filter,.rights-update{grid-template-columns:minmax(0,1fr)}}
</style>
<section class="rights-panel">
  <h1>Права на иллюстрации</h1>
  <p>Очередь проверки лицензий и переписки. Статусы и заметки видны только в админке. Эта страница не отправляет письма и не открывает изображения в статьях.</p>
  ${current.scannedAt ? `<p class="admin-muted">Срез: ${html(current.scannedAt.slice(0,10))}. ${html(current.coverage)}</p>` : ""}
  <nav class="rights-summary" aria-label="Группы проверки">
    <a target="_self" href="${RIGHTS_ROUTE}">Все: ${sum}</a>
    <a target="_self" href="${RIGHTS_ROUTE}?kind=visible">В тексте: ${counts.visible}</a>
    <a target="_self" href="${RIGHTS_ROUTE}?kind=placeholder">Серые заглушки: ${counts.placeholder}</a>
    <a target="_self" href="${RIGHTS_ROUTE}?kind=preview">Только превью ссылки: ${counts.preview}</a>
    <a target="_self" href="${RIGHTS_ROUTE}?status=sent">Запросы отправлены: ${statusCounts.get("sent")}</a>
  </nav>
  <form method="get" action="${RIGHTS_ROUTE}" class="rights-filter" role="search">
    <label>Поиск <input type="search" name="q" maxlength="160" placeholder="Статья, источник или автор" value="${html(filter.q)}"></label>
    <label>Отображение <select name="kind">${option(kindLabels,filter.kind,"Все")}</select></label>
    <label>Статус <select name="status">${option(statusLabels,filter.status,"Все")}</select></label>
    <button type="submit">Найти</button>
  </form>
  ${flash ? '<p id="rights-feedback" role="status">Изменения сохранены.</p>' : ""}
  <p class="admin-muted">${total ? `Найдено: ${total}. Страница ${filter.page} из ${pages}.` : "По выбранным условиям ничего нет."}</p>
  ${rows.length ? '<ul class="rights-list">' + rows.map(item => row(item, filter)).join("") + '</ul>' : ""}
  ${pages > 1 ? `<nav class="rights-nav" aria-label="Страницы списка">
    ${filter.page > 1 ? `<a target="_self" href="${html(href(filter, filter.page - 1))}">Назад</a>` : ""}
    <span>${filter.page} / ${pages}</span>
    ${filter.page < pages ? `<a target="_self" href="${html(href(filter, filter.page + 1))}">Далее</a>` : ""}
  </nav>` : ""}
</section>`;
}

async function boundedForm(req) {
  const declared = req.headers.get("Content-Length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_BODY_BYTES)) return null;
  if (!req.body) return new URLSearchParams();
  const reader = req.body.getReader();
  const decoder = new TextDecoder("utf-8", {fatal:true});
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, {stream:true});
    }
    return new URLSearchParams(body + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

async function update(req, env, url, current) {
  const context = req.headers.get("Sec-Fetch-Site");
  if (url.origin !== ORIGIN || req.headers.get("Origin") !== ORIGIN || (context && context !== "same-origin")) {
    return plain("Запрос отклонён: неверный источник.", 403);
  }
  if (req.headers.get("Content-Type")?.split(";",1)[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    return plain("Ожидается HTML-форма.", 415);
  }
  let form;
  try { form = await boundedForm(req); } catch { return plain("Не удалось прочитать форму.", 400); }
  if (!form) return plain("Форма слишком большая.", 413);
  for (const key of ["id","status","note"]) if (form.getAll(key).length !== 1) return plain("Неверные поля формы.", 400);
  const id = form.get("id"), status = form.get("status"), note = form.get("note").trim();
  if (!ID.test(id) || !statusLabels.has(status) || note.length > MAX_NOTE) return plain("Неверные статус или заметка.", 400);
  if (!current.items.has(id)) return plain("Иллюстрация не найдена в текущем списке.", 404);
  const updated = new Date().toISOString();
  await env.PAGES.put(keyFor(id), JSON.stringify({status,note,updated}), {
    httpMetadata:{contentType:"application/json"},
    customMetadata:{status}
  });
  const resultFilter = filters(new URLSearchParams({
    q:form.get("q") || "", kind:form.get("kind") || "",
    status:form.get("filterStatus") || "", page:form.get("page") || ""
  }));
  const next = new URL(href(resultFilter), ORIGIN);
  next.searchParams.set("saved", "1");
  next.hash = "rights-" + id;
  return new Response(null, {status:303,headers:{ ...privateHeaders, Location:next.pathname + next.search + next.hash }});
}

// Only called after the worker's existing /admin/* authentication gate.
export async function illustrationRights(req, env, url, importedAudit) {
  const current = importedAudit === undefined ? liveAudit : normalizeAudit(importedAudit);
  if (!["GET","HEAD","POST"].includes(req.method)) return plain("Метод не поддерживается.", 405, {Allow:"GET, HEAD, POST"});
  try {
    if (req.method === "POST") return await update(req, env, url, current);
    const saved = current.items.size ? await listTracked(env.PAGES, current.items) : new Map();
    const view = viewAudit(current, saved, filters(url.searchParams));
    await Promise.all(view.rows.filter(item => item.saved).map(async item => {
      const entry = await env.PAGES.get(keyFor(item.id));
      if (!entry) return;
      const data = await entry.json();
      item.note = text(data.note, MAX_NOTE);
      item.updated = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(data.updated || "") ? data.updated : "";
      if (statusLabels.has(data.status)) item.status = data.status;
    }));
    const response = renderPage(pageHtml(current,view,url.searchParams.get("saved") === "1"),
      '<a href="/admin/panel" target="_self">К списку статей</a>',
      { title:"Права на иллюстрации", language:"ru", robots:"noindex,nofollow", slug:"admin/illustrations" },
      {admin:true});
    const headers = new Headers(response.headers);
    for (const [name,value] of Object.entries(privateHeaders)) headers.set(name,value);
    return new Response(req.method === "HEAD" ? null : response.body,{status:response.status,headers});
  } catch (error) {
    console.error("Illustration rights storage:", error?.name || "Error");
    return plain("Не удалось открыть журнал или сохранить изменения. Попробуйте ещё раз.", 503);
  }
}
