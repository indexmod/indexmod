const featuredTopics = [
  ["Fashion", ["adire", "ade-bakare", "nicklas-skovgaard"]],
  ["Artists", ["ai-weiwei", "alex-da-corte", "yalda-afsah"]],
  ["Institutions", ["j-randle-centre", "robert-blackburn-printmaking-workshop", "emmelines"]]
];

export default function indexTemplate(pages = []) {
  const latestPage = pages.reduce((latest, page) => {
    if (!latest || (page.updatedAt || 0) > (latest.updatedAt || 0)) {
      return page;
    }

    return latest;
  }, null);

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
<section class="index-intro">
<h1>Indexmod Fashion and Art</h1>
<p>Independent encyclopedia of fashion, art and design</p>
<p><a href="/free-subdomain">Open Call Free subdomain 2027</a></p>
<p><strong>${pages.length}</strong> published entries${latestPage ? ` · Latest: <a href="/${encodeURI(latestPage.slug)}">${escapeHtml(latestPage.title)}</a>` : ""}</p>
<p class="contribution-note">Anyone can add or edit an article. No account needed.</p>
</section>

${renderFeaturedTopics(pages)}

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

function renderFeaturedTopics(pages) {
  // The alphabet remains a complete directory; only search-ready articles
  // are promoted here. No new links are emitted for missing or stale picks.
  const readyPages = new Map(
    pages.filter(page => page.readiness === "ready").map(page => [page.slug, page])
  );
  const topics = featuredTopics.map(([title, slugs]) => [
    title,
    slugs.map(slug => readyPages.get(slug)).filter(Boolean)
  ]).filter(([, picks]) => picks.length);
  if (!topics.length) return "";

  return `
<nav class="index-intro" aria-label="Featured articles">
  <div class="grid">
  ${topics.map(([title, picks]) => `<section class="col">
    <h3 aria-level="2">${escapeHtml(title)}</h3>
    ${picks.map(page => `<a href="/${encodeURIComponent(page.slug)}">${escapeHtml(page.title || page.slug)}</a>`).join("\n    ")}
  </section>`).join("\n  ")}
  </div>
</nav>`;
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
