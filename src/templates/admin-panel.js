export const adminCss = `<style>
body.admin-page { --logo-size:38px; --page-x-padding:clamp(16px,5vw,48px); padding:40px var(--page-x-padding); font:15px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
.admin-page *, .admin-page input, .admin-page button, .admin-page textarea { font-family:inherit; }
.admin-page .site-header { margin-bottom:30px; gap:12px; }
.admin-page .actions { min-height:0; font-size:inherit; flex-wrap:wrap; gap:.3rem 1rem; }
.admin-page .actions a, .admin-page .actions button { padding:5px 0; min-width:0; }
.admin-page .logo img { animation:none; }
.admin-page h1 { margin:0 0 .45rem; font-size:clamp(1.55rem,4vw,2.4rem); font-weight:600; }
.admin-page h2 { font-size:1rem; margin:0 0 .65rem; font-weight:600; }
.admin-page a, .admin-page button { color:#1a68d1; font-weight:600; text-decoration:none; }
.admin-page button:disabled { opacity:.5; cursor:default; }
.admin-page a:focus-visible, .admin-page button:focus-visible, .admin-page input:focus-visible { outline:2px solid #1a68d1; outline-offset:3px; }
.admin-page label { display:block; font-size:.86rem; }
.admin-page input { width:100%; min-width:0; border:1px solid #aaa; border-radius:0; padding:.45rem .55rem; background:#fff; color:#111; font-size:16px; }
.admin-page textarea { width:100%; min-height:68vh; padding:.7rem; font-size:16px; }
.admin-search { max-width:42rem; margin:1.55rem 0 1.1rem; }
.admin-search label { margin-bottom:.3rem; }
.admin-search-line { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:.7rem; }
.admin-columns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:clamp(16px,4vw,42px); }
.admin-list { margin:0; padding:0; list-style:none; }
.admin-row { padding:.62rem 0; border-top:1px solid #ddd; overflow-wrap:anywhere; }
.admin-row p { margin:0; }
.admin-row .admin-controls { margin-top:.32rem; display:flex; flex-wrap:wrap; align-items:center; gap:.2rem .85rem; }
.admin-row .admin-controls button { min-height:1.8rem; }
.admin-row .admin-controls [data-delete] { color:#8c3434; }
.admin-row form { margin-top:.4rem; }
.admin-row form:not([hidden]) { display:grid; grid-template-columns:minmax(0,1fr) auto auto; align-items:center; gap:.45rem; }
.admin-muted { color:#555; font-size:.8rem; }
.admin-page #admin-status:not(:empty) { margin:.6rem 0; color:#8c3434; overflow-wrap:anywhere; }
.admin-page [hidden] { display:none !important; }
@media (max-width:680px) { .admin-columns { grid-template-columns:minmax(0,1fr); } .admin-page { padding-top:34px; } }
</style>`;

export default function adminPanelTemplate(view) {
  if (!view) return '<h1>Article admin</h1><p>The catalogue is temporarily unavailable. Try again shortly.</p>';
  const { query, rows, total } = view;
  return `
<section class="admin-panel">
  <h1>Article admin</h1>
  <p class="admin-muted">Find any article by title, slug or link.</p>
  <form class="admin-search" action="/admin/panel" method="get" role="search">
    <label for="article-query">Search articles</label>
    <div class="admin-search-line">
      <input id="article-query" type="search" name="q" value="${escapeHtml(query)}" maxlength="160" placeholder="Title, slug or link" spellcheck="false">
      <button type="submit">Search</button>
    </div>
  </form>
  <p id="admin-status" role="status"></p>
  ${query ? `<h2>Search results</h2>
  <p class="admin-muted">${total ? `Showing ${rows.length} of ${total} matches.` : "No articles found."} <a href="/admin/panel" target="_self">Clear search</a></p>
  ${list(rows)}` : `
  <p class="admin-muted">Latest ${rows.length} articles across both lists. Dates are in UTC.</p>
  <div class="admin-columns">
    ${column("Recently edited", rows.filter(page => !page.added))}
    ${column("Recently added", rows.filter(page => page.added))}
  </div>`}
</section>
<script>
(() => {
  const panel = document.querySelector(".admin-panel");
  const status = document.getElementById("admin-status");
  let pending = false;
  function showForm(row, show) {
    const form = row.querySelector("[data-rename-form]");
    const trigger = row.querySelector("[data-rename]");
    form.hidden = !show;
    trigger.setAttribute("aria-expanded", String(show));
    if (show) form.querySelector("input").select();
    else {
      form.reset();
      trigger.focus();
    }
  }
  async function mutate(url, body, notify) {
    if (pending) return;
    pending = true;
    const buttons = panel.querySelectorAll("button");
    buttons.forEach(button => { button.disabled = true; });
    status.textContent = "";
    try {
      const response = await fetch(url, {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
      });
      if (!response.ok) throw new Error(await response.text() || "The change was not saved.");
      const result = await response.json();
      if (!result.ok) throw new Error("The server did not confirm the change.");
      notify(result);
    } catch (error) {
      status.textContent = error.message || "The change could not be confirmed.";
    } finally {
      pending = false;
      buttons.forEach(button => { button.disabled = false; });
    }
  }
  panel.addEventListener("click", event => {
    const button = event.target.closest("button");
    const row = button?.closest(".admin-row");
    if (!row || pending) return;
    if (button.hasAttribute("data-rename")) showForm(row, row.querySelector("form").hidden);
    if (button.hasAttribute("data-cancel")) showForm(row, false);
    if (button.hasAttribute("data-delete") && window.confirm("Permanently delete “" + row.dataset.title + "” (/" + row.dataset.slug + ")?")) {
      mutate("/_admin/delete", {storageSlug:row.dataset.storage}, () => location.reload());
    }
  });
  panel.addEventListener("submit", event => {
    if (!event.target.hasAttribute("data-rename-form")) return;
    event.preventDefault();
    if (pending) return;
    const row = event.target.closest(".admin-row");
    const permalink = event.target.elements.permalink.value.trim();
    if (permalink === row.dataset.slug) { showForm(row, false); return; }
    if (!window.confirm("Change /" + row.dataset.slug + " to /" + permalink + "? The old link will not redirect automatically.")) return;
    mutate("/_admin/permalink", {storageSlug:row.dataset.storage, permalink}, result => {
      if (!new URLSearchParams(location.search).has("q")) location.reload();
      else location.assign("/admin/panel?q=" + encodeURIComponent("/" + result.permalink));
    });
  });
})();
</script>`;
}

function column(title, rows) {
  return `<section><h2>${title}</h2>${rows.length ? list(rows) : '<p class="admin-muted">No entries in the latest activity.</p>'}</section>`;
}
function list(rows) {
  return `<ul class="admin-list">${rows.map((page, index) => {
    const slug = encodeURIComponent(page.slug);
    const date = page.at ? new Date(page.at).toISOString().slice(0,10) : "";
    const id = "rename-" + slug + "-" + index;
    return `<li class="admin-row" data-storage="${escapeHtml(page.storageSlug)}" data-slug="${escapeHtml(page.slug)}" data-title="${escapeHtml(page.title)}">
    <p><a href="/${slug}">${escapeHtml(page.title)}</a></p>
    <p class="admin-muted">/${escapeHtml(page.slug)}${date ? ` · <time datetime="${date}">${date}</time>` : ""}</p>
    <div class="admin-controls">
      <a href="/edit/${slug}">Edit</a>
      <button type="button" aria-expanded="false" aria-controls="${id}" data-rename>Change slug</button>
      <button type="button" data-delete>Delete</button>
    </div>
    <form data-rename-form id="${id}" hidden>
      <input name="permalink" aria-label="New slug for ${escapeHtml(page.title)}" value="${escapeHtml(page.slug)}" maxlength="160" required spellcheck="false">
      <button type="submit">Save</button>
      <button type="button" data-cancel>Cancel</button>
    </form>
  </li>`;
  }).join("")}</ul>`;
}
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
