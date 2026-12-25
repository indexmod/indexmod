import { isIndexableArticle } from "../url-policy.js";
import { attentionEntries } from "../agent-catalogue.js";
import { featuredReading as readingForHome } from "../selected-reading.js";

const featuredReadingSlugs = [
  "contemporary-art",
  "russian-avant-garde",
  "chthonism",
  "neo-paganism",
  "lagos-fashion-week",
  "cosmoscow",
  "new-york",
  "boateng-osvald",
  "parfenova-tatiana",
  "chile-fashion-week"
];

export default function indexTemplate(catalogue = [], reviewSlugs = [], readingMode) {
  // Keep the full catalogue available to editors and the rotating task panel.
  const pages = catalogue.filter(p => isIndexableArticle(p) && p.slug !== "legal" && p.slug !== "free-subdomain");
  const latestPage = pages.reduce((latest, page) => {
    if (!latest || (page.updatedAt || 0) > (latest.updatedAt || 0)) {
      return page;
    }

    return latest;
  }, null);

  const featuredReading = readingForHome(pages, featuredReadingSlugs, readingMode);
  const groups = {};

  pages.forEach(page => {
    const title = String(page.title || page.slug || "Untitled");
    const letter = (title[0] || "#").toUpperCase();

    if (!groups[letter]) {
      groups[letter] = [];
    }

    groups[letter].push({
      ...page,
      title
    });
  });

  const letters = Object.keys(groups).sort();
  const cols = [[], [], []];

  letters.forEach((letter, index) => {
    cols[index % 3].push(letter);
  });

  let html = `
<section class="index-intro index-masthead">
<h1>Indexmod Fashion and Art</h1>
<p class="index-deck">An independent encyclopedia anyone can edit. No account needed.</p>
<p class="index-status"><strong>${pages.length}</strong> published entries${latestPage ? ` · Latest: <a href="/${encodeURI(latestPage.slug)}">${escapeHtml(latestPage.title)}</a>` : ""}</p>
${featuredReading.length ? `<section class="selected-reading" aria-labelledby="selected-reading-heading">
<h2 id="selected-reading-heading">Selected reading</h2>
<ul class="selected-reading-list" role="list">${featuredReading.map(page => `<li><a href="/${encodeURIComponent(page.slug)}">${escapeHtml(page.title || page.slug)}</a></li>`).join("")}</ul>
</section>` : ""}
</section>

${renderContributionTopics(catalogue, reviewSlugs)}

<nav class="alphabet" aria-label="Alphabetical index">
${letters.map(letter => `<a href="#letter-${encodeURIComponent(letter)}">${escapeHtml(letter)}</a>`).join("\n")}
</nav>

<div class="grid">
`;

  cols.forEach(col => {
    html += `<div class="col">`;

    col.forEach(letter => {
      html += `
<section class="index-group" id="letter-${encodeURIComponent(letter)}">
<h2 class="letter">${escapeHtml(letter)}</h2>
`;

      groups[letter].forEach(page => {
        html += `
<a href="/${encodeURI(page.slug)}">${escapeHtml(page.title)}</a>
`;
      });

      html += `</section>`;
    });

    html += `</div>`;
  });

  html += `</div>`;
  return html;
}

function renderContributionTopics(pages, reviewSlugs) {
  const ordinary = pages.filter(p => p.slug !== "legal" && p.slug !== "free-subdomain");
  const createdTime = p => /^\d{4}-\d{2}-\d{2}$/.test(p.created || "") ? Date.parse(p.created) : NaN;
  const recent = ordinary.filter(p => p.readiness === "ready" && p.adminActivity !== "edited" && Number.isFinite(createdTime(p)))
    .sort((a,b) => createdTime(b) - createdTime(a) || (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0,3);
  const recentEdits = ordinary.filter(p => p.readiness === "ready" && p.adminActivity === "edited")
    .sort((a,b) => (b.updatedAt || 0) - (a.updatedAt || 0) || a.slug.localeCompare(b.slug)).slice(0,3);
  const attention = attentionEntries(ordinary);
  const publicArticles = new Map(ordinary.map(page => [page.slug, page]));
  const underReview = (reviewSlugs || []).map(slug => publicArticles.get(slug)).filter(page => page?.readiness === "ready");
  const article = p => `<a href="/${encodeURIComponent(p.slug)}">${escapeHtml(p.title || p.slug)}</a>`;
  const editable = p => `<div class="contribution-topic">${article(p)}<a class="contribution-action" aria-label="Edit ${escapeHtml(p.title || p.slug)}" href="/edit/${encodeURIComponent(p.slug)}#attention">Edit</a></div>`;
  return `
<section class="index-intro index-topics" aria-label="Read and contribute">
  <div class="grid">
    <section class="col" aria-labelledby="latest-created">
      <h2 class="index-topic-heading" id="latest-created">Recently added</h2>
      ${recent.length ? recent.map(article).join("\n      ") : '<p class="contribution-note">Find an article in the index below.</p>'}
      ${recentEdits.length ? '<h2 class="index-topic-heading" id="latest-edited">Recently edited</h2>\n      ' + recentEdits.map(article).join("\n      ") : ''}
    </section>
    <section class="col" aria-labelledby="on-the-map">
      <h2 class="index-topic-heading" id="on-the-map">On the Map</h2>
      <div id="map-reading-picks"></div>
      <a class="contribution-action" href="https://map.indexmod.press/">Open Map</a>
    </section>
    <section class="col" aria-labelledby="needs-attention">
      <h2 class="index-topic-heading" id="needs-attention">Needs attention</h2>
      ${attention.length ? attention.map(editable).join("\n      ") : '<p class="contribution-note">Spotted a missing detail? Open any article to edit it.</p>'}
      <section aria-labelledby="under-review">
        <h2 class="index-topic-heading" id="under-review">Under review</h2>
        ${underReview.length ? underReview.map(article).join("\n        ") : reviewSlugs === null ? '<p class="contribution-note">Review status is temporarily unavailable.</p>' : '<p class="contribution-note">No articles under review right now.</p>'}
      </section>
    </section>
  </div>
</section>
<script>
(() => {
  const showPicks = () => {
  const picks = document.getElementById("map-reading-picks");
  if (!picks) return;
  const directory = new Map(Array.from(document.querySelectorAll(".index-group a"), link => [link.pathname, link.textContent]));
  fetch("https://map.indexmod.press/api/reading-picks", {credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(3500)})
    .then(res => res.ok ? res.json() : [])
    .then(urls => {
      if (!Array.isArray(urls)) return;
      for (const value of urls) {
        try {
          const url = new URL(value);
          const title = directory.get(url.pathname);
          if (!title || url.origin !== window.location.origin) continue;
          const link = document.createElement("a");
          link.href = url.pathname + "#map-pick";
          link.textContent = title;
          picks.appendChild(link);
          if (picks.childElementCount >= 3) break;
        } catch {}
      }
    }).catch(() => {});
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showPicks, {once:true});
  else showPicks();
})();
</script>`;
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
