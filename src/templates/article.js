import { normalizeSlug } from "../slug.js";

export default function articleTemplate(page) {

const slug = String(page.slug || "");
const isArticle = slug && slug !== "free-subdomain" && slug.length <= 180 && normalizeSlug(slug) === slug;
const encoded = isArticle ? encodeURIComponent(slug) : "";
const actions = isArticle ? `
<div class="article-actions contribution-note" aria-label="Contribute">
  <a class="contribution-action" data-contribution-edit href="/edit/${encoded}">Edit it yourself</a>
  <button type="button" class="contribution-action article-task-copy" id="article-task-copy">Copy a task for your assistant</button>
</div>
<p class="article-task-status contribution-note" id="article-task-status" role="status"></p>
<details class="contribution-note article-task-fallback" id="article-task-fallback" hidden>
  <summary>Show the task text</summary>
  <textarea id="article-task" aria-label="Task for your assistant" rows="8" readonly>Help me improve this Indexmod encyclopedia article:
https://indexmod.press/${encoded}

Read the current article and its revision. Make one small correction or addition backed by reliable public sources, and preserve the rest. By sending this task I am asking you to publish that one change via the Indexmod Agent Gateway (publish: true): https://indexmod.press/.well-known/indexmod-agent.json. Publish anonymously by default. If I explicitly give you a name for public credit, use publishAttribution: true and attribution.onBehalfOf. Use attribution.scope: revision to sign this edit in the history, or article if I request a footer credit for a new article or a completed starter. If I choose incognito, leave attribution out. If the gateway confirms publication, reply with Published, the live article link, and one sentence on what changed. If I forbid publication, do not submit or ask anyone else to publish; show me a draft only. If the Gateway returns sandbox, say it is awaiting editorial review, not published. If you cannot identify the subject or verify the facts, stop and tell me what is missing. If your tools only read pages, return one JSON code block with operation (edit), slug, complete article Markdown, and summary, plus baseRevision only if you could read it. Put the complete text in the markdown field. Give me https://indexmod.press/_agent-submit so I can review and submit it in my browser. Do not claim publication unless confirmed.</textarea>
</details>
<noscript><style>.article-task-copy{display:none}</style><p class="contribution-note"><a href="/document-your-work#article=${encoded}">Get a task for your assistant</a></p></noscript>
<script>
(function(){
  const button = document.getElementById("article-task-copy");
  const task = document.getElementById("article-task");
  const status = document.getElementById("article-task-status");
  const fallback = document.getElementById("article-task-fallback");
  button.addEventListener("click", async function(){
    try {
      await navigator.clipboard.writeText(task.value);
    } catch {
      fallback.hidden = false;
      fallback.open = true;
      status.textContent = "Copy the task below, then paste it into your assistant’s chat.";
      task.focus();
      task.select();
      return;
    }
    fallback.hidden = true;
    status.textContent = "Task copied. Send it to your assistant to publish one verified edit and get the live link.";
    window.IndexmodAgentGateway?.record("delegation_copied");
  });
})();
</script>` : "";

return `

<article>

<h1>
${page.title || page.slug || ""}
</h1>

${actions}

<div class="content">

${page.html || ""}

</div>

</article>

`;

}
