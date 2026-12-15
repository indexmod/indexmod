const brief = `Help me prepare a neutral English contribution to Indexmod (https://indexmod.press) about a specific work, exhibition, publication, collection, or project I have made or helped make. Ask me which one if I have not supplied it.

Search Indexmod first using https://indexmod.press/api/agents/v1/search or the existing site. If the topic already has an article, make one focused edit instead of creating a duplicate. Anchor the draft in verifiable public sources and attach their links to the facts they support. Prefer independent coverage when available; distinguish it from my own material. Do not invent details, include private information, or write a promotional biography. If sources are too thin, tell me what is missing.

By sending this brief I am asking you to publish one verified contribution via the Agent API (publish: true). If the API confirms publication, show me the live link and a short summary. If I forbid publication, show a draft only and do not submit. If you cannot verify the facts, stop. If your tools cannot use the Gateway, give me one JSON code block with operation (create or edit), slug, complete article Markdown in markdown, summary, and baseRevision only if you have it for an edit. Link to https://indexmod.press/_agent-submit so I can review and submit in my browser. A sandbox response means private review, not publication. Publish anonymously by default. If I explicitly give you a name for public credit, use publishAttribution: true and attribution.onBehalfOf. Use attribution.scope: revision to sign this edit in the history, or article if I request a footer credit for a new article or a completed starter. If I choose incognito, leave attribution out. When using the normal editor instead, optionally append #assistant to its URL to mark the contribution as assistant-assisted; this is not a byline.

Agent API: https://indexmod.press/.well-known/indexmod-agent.json
Open editorial tasks: https://indexmod.press/api/agents/v1/tasks
Contribution guide: https://indexmod.press/_contribute`;

export default function documentYourWorkTemplate() {
  return `
<style>
.dyw {max-width:42rem; margin:clamp(2rem,7vw,5.5rem) auto; padding:0 1rem; font:1.15rem/1.6 Georgia,"Times New Roman",serif;}
.dyw h1 {margin:.28rem 0 1rem; font:normal clamp(2.4rem,8vw,4.6rem)/1.04 Georgia,"Times New Roman",serif; letter-spacing:-.032em;}
.dyw p {margin:0 0 1.15rem;}
.dyw .dyw-kicker,.dyw .dyw-label,.dyw .dyw-controls,.dyw .dyw-status {font:.8rem/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}
.dyw .dyw-kicker {margin:0; letter-spacing:.09em; text-transform:uppercase;}
.dyw .dyw-label {display:block; margin-top:1.75rem;}
.dyw textarea {display:block; box-sizing:border-box; width:100%; min-height:18rem; padding:.85rem; margin:.42rem 0 .85rem; resize:vertical; border:1px solid #757575; border-radius:0; background:#fff; color:#191919; font:.9rem/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}
.dyw #dyw-guidance {min-height:4rem;}
.dyw .dyw-context {overflow-wrap:anywhere;}
.dyw .dyw-tools {margin:1.75rem 0 0;}
.dyw .dyw-tools nav {margin:.75rem 0;}
.dyw .dyw-controls {display:flex; align-items:center; flex-wrap:wrap; gap:.4rem 1.3rem;}
.dyw button {padding:.25rem 0; border:0; background:none; cursor:pointer;}
.dyw .dyw-status {min-height:1.2em; margin:.25rem 0 0;}
.dyw :focus-visible {outline:2px solid currentColor; outline-offset:3px;}
</style>
<article class="dyw">
  <p class="dyw-kicker">Indexmod / Open editorial desk</p>
  <h1>Document Your Work</h1>
  <p id="dyw-intro">Have an exhibition, collection, publication, or project to document? Ask your assistant to write one sourced entry and send you the live link.</p>
  <p id="dyw-context" class="dyw-context" hidden>Article: <a id="dyw-article" target="_self"></a></p>
  <p>Copy the brief and send it to an assistant that can use the Agent Gateway. A valid contribution can go live without waiting for an editor. You can also use the Indexmod editor yourself.</p>
  <div id="dyw-guidance-wrap" hidden>
    <label class="dyw-label" for="dyw-guidance">What should the assistant focus on? (optional)</label>
    <textarea id="dyw-guidance" rows="2" maxlength="500" spellcheck="true" aria-describedby="dyw-guidance-help"></textarea>
    <p class="dyw-status" id="dyw-guidance-help">Added to the brief on this page only. Don’t include private information.</p>
  </div>
  <label class="dyw-label" for="dyw-brief">Brief for your assistant</label>
  <textarea id="dyw-brief" rows="12" readonly spellcheck="false" aria-describedby="dyw-status">${brief}</textarea>
  <div class="dyw-controls">
    <button class="contribution-action" id="dyw-copy" type="button" hidden>Copy the brief</button>
    <a class="contribution-action" target="_self" id="dyw-editor" href="/new">Open the article editor</a>
    <a class="contribution-action" target="_self" href="/_agent-submit">Submit an assistant draft</a>
    <a class="contribution-action" target="_self" href="/_contribute">Contribution guide</a>
  </div>
  <p class="dyw-status" id="dyw-status" role="status"></p>
  <details class="dyw-tools">
    <summary class="contribution-action">Tasks and tools for assistants</summary>
    <nav class="dyw-controls" aria-label="Agent Gateway links">
      <a class="contribution-action" href="/api/agents/v1/tasks">Open tasks (JSON)</a>
      <a class="contribution-action" rel="service-desc" href="/.well-known/indexmod-agent.json">Gateway description</a>
      <a class="contribution-action" href="/api/agents/v1">API</a>
      <a class="contribution-action" href="/mcp">MCP</a>
      <a class="contribution-action" href="/llms.txt">llms.txt</a>
    </nav>
  </details>
</article>
<script>
(() => {
  const button = document.getElementById("dyw-copy");
  const field = document.getElementById("dyw-brief");
  const status = document.getElementById("dyw-status");
  const heading = document.querySelector(".dyw h1");
  const intro = document.getElementById("dyw-intro");
  const context = document.getElementById("dyw-context");
  const article = document.getElementById("dyw-article");
  const editor = document.getElementById("dyw-editor");
  const guides = document.getElementById("dyw-guidance-wrap");
  const guidance = document.getElementById("dyw-guidance");
  const site = "https://indexmod.press";
  const defaultBrief = field.value;
  const defaultIntro = intro.textContent;
  let activeSlug = "";

  function report(name) {
    try { window.IndexmodAgentGateway?.record(name); } catch {}
  }

  function updateBrief() {
    const note = guidance.value.trim().slice(0, 500);
    let task = defaultBrief;
    if (activeSlug) {
      const encoded = encodeURIComponent(activeSlug);
      task = [
        "Help me improve one Indexmod article: " + site + "/" + encoded,
        "Read the current article and its revision at " + site + "/api/agents/v1/articles/" + encoded + ". If the API does not expose it, read the public article itself; do not assume unavailable content.",
        "Make one focused, verifiable change: correct a fact, add a source or credit, or clarify a short passage. Preserve the rest of the text and its language. Do not guess the subject, invent details, disclose private data or create a duplicate.",
        "By sending this task I am asking you to publish that one verified change via the Agent Gateway (publish: true). Include the revision you read and cite public sources. If publication is confirmed, give me the live link and say what changed. Do not submit if I forbid publication. A sandbox response means private review. If your tools cannot use the Gateway, return one JSON code block with operation (edit), slug, full article Markdown in markdown, summary, and baseRevision only if you read it. Link me to https://indexmod.press/_agent-submit to review and submit in my browser. Publish anonymously by default. If I explicitly give you a name for public credit, use publishAttribution: true and attribution.onBehalfOf. Use attribution.scope: revision to sign this edit in the history, or article if I request a footer credit for a new article or a completed starter. If I choose incognito, leave attribution out.",
        "Agent API and proposal format: " + site + "/.well-known/indexmod-agent.json",
        "Contribution guide: " + site + "/_contribute"
      ].join("\\n\\n");
    }
    field.value = task + (note ? "\\n\\nMy focus for this task: " + note : "");
  }

  function showContext() {
    let candidate = "";
    try {
      candidate = new URLSearchParams(location.hash.slice(1)).get("article") || "";
    } catch {}
    const next = candidate.length <= 180 && /^[a-z0-9а-яё]+(?:-[a-z0-9а-яё]+)*$/u.test(candidate)
      ? candidate : "";
    if (next !== activeSlug) guidance.value = "";
    activeSlug = next;
    heading.textContent = activeSlug ? "Delegate an article edit" : "Document Your Work";
    intro.textContent = activeSlug
      ? "Send the task to your assistant. If it can publish a verified edit, it will return the live article link."
      : defaultIntro;
    context.hidden = !activeSlug;
    if (activeSlug) {
      const encoded = encodeURIComponent(activeSlug);
      article.href = "/" + encoded;
      article.textContent = site + "/" + activeSlug;
      editor.href = "/edit/" + encoded;
    } else {
      article.removeAttribute("href");
      article.textContent = "";
      editor.href = "/new";
    }
    guides.hidden = false;
    status.textContent = "";
    updateBrief();
  }

  guidance.addEventListener("input", updateBrief);
  window.addEventListener("hashchange", showContext);
  window.addEventListener("DOMContentLoaded", () => report("portal_visit"), { once: true });
  showContext();
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(field.value);
    } catch {
      field.focus();
      field.select();
      let copied = false;
      try { copied = document.execCommand("copy"); } catch {}
      if (!copied) {
        status.textContent = "Brief selected. Use your device’s Copy command.";
        return;
      }
      button.focus();
    }
    status.textContent = "Brief copied. Send it to your assistant to get the live link.";
    report("delegation_copied");
  });
})();
</script>`;
}
