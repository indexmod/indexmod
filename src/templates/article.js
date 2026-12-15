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

Read the current article and suggest one small, verifiable correction or addition. Show me the exact proposed wording, where it belongs, and links to reliable public sources in this chat. If you cannot verify a useful change, say so. Do not publish or submit anything without my approval. If I ask you to submit it for review, the Indexmod Agent Gateway is documented at https://indexmod.press/.well-known/indexmod-agent.json.</textarea>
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
    status.textContent = "Task copied. Paste it into your assistant’s chat to see a suggested edit.";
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
