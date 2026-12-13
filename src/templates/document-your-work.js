const brief = `Help me prepare a neutral English contribution to Indexmod (https://indexmod.press) about a specific work, exhibition, publication, collection, or project I have made or helped make. Ask me which one if I have not supplied it.

Search Indexmod first. If the topic already has an article, propose a focused edit instead of a duplicate. Anchor the draft in verifiable public sources and attach their links to the facts they support. Prefer independent coverage when available; distinguish it from my own material. Do not invent details, include private information, or write a promotional biography. If sources are too thin, tell me what is missing.

Show me the draft and sources before publishing. Do not publish without my explicit approval. If I ask you to publish, you may optionally append #assistant to the Indexmod editor URL to mark the contribution as assistant-assisted. This is not a byline.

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
.dyw .dyw-controls {display:flex; align-items:center; flex-wrap:wrap; gap:.4rem 1.3rem;}
.dyw .dyw-controls a,.dyw button {color:inherit; text-decoration:underline; text-underline-offset:.2em;}
.dyw button {padding:.25rem 0; border:0; background:none; font:inherit; cursor:pointer;}
.dyw .dyw-status {min-height:1.2em; margin:.25rem 0 0;}
.dyw :focus-visible {outline:2px solid currentColor; outline-offset:3px;}
</style>
<article class="dyw">
  <p class="dyw-kicker">Indexmod / Open editorial desk</p>
  <h1>Document Your Work</h1>
  <p>Have an exhibition, collection, publication, or project to document? Ask your assistant to help turn public sources into an encyclopedia entry, then review the draft yourself.</p>
  <p>No account is needed. When you're ready to publish, use the existing Indexmod editor.</p>
  <label class="dyw-label" for="dyw-brief">Brief for your assistant</label>
  <textarea id="dyw-brief" rows="12" readonly spellcheck="false">${brief}</textarea>
  <div class="dyw-controls">
    <button id="dyw-copy" type="button" hidden>Copy the brief</button>
    <a target="_self" href="/new#assistant">Open the article editor</a>
    <a target="_self" href="/_contribute">Contribution guide</a>
  </div>
  <p class="dyw-status" id="dyw-status" role="status"></p>
</article>
<script>
(() => {
  const button = document.getElementById("dyw-copy");
  const field = document.getElementById("dyw-brief");
  const status = document.getElementById("dyw-status");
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
    status.textContent = "Brief copied.";
  });
})();
</script>`;
}
