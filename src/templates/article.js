import { normalizeSlug } from "../slug.js";

export default function articleTemplate(page) {

const slug = String(page.slug || "");
const handoff = slug && slug !== "free-subdomain" && slug.length <= 180 && normalizeSlug(slug) === slug
  ? '<p class="contribution-note agent-handoff"><a href="/document-your-work#article=' + encodeURIComponent(slug) + '">Delegate to my assistant</a> · <a rel="service-desc" href="/.well-known/indexmod-agent.json">Agent API</a></p>'
  : "";

return `

<article>

<h1>
${page.title || page.slug || ""}
</h1>


<p class="contribution-note" data-map-contribution hidden>Something to add? <a data-map-edit href="/edit/${encodeURIComponent(page.slug || "")}">Edit this article</a>. No account needed.</p>

${handoff}

<div class="content">

${page.html || ""}

</div>


</article>

`;

}
