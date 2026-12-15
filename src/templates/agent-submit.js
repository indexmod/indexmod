export default function agentSubmitTemplate() {
  return String.raw`
<style>
.agent-submit{max-width:55rem;margin:2.5rem auto;padding:0 1rem}
.agent-submit details{margin:1rem 0}.agent-submit label{display:block;font:600 .85rem ui-monospace,monospace}
.agent-submit textarea{box-sizing:border-box;width:100%;margin:.5rem 0 1rem;padding:.65rem;font:.93rem/1.5 ui-monospace,monospace}
.agent-submit button{background:none;border:0;padding:0;cursor:pointer}.agent-submit button:disabled{opacity:.55;cursor:default}
.agent-submit-status{margin:1rem 0}.agent-submit [hidden]{display:none}
</style>
<section class="agent-submit">
  <h1>Submit an assistant draft</h1>
  <p>If your assistant cannot use the Gateway, paste the draft it gave you. Nothing is sent until you review the draft and choose to publish it.</p>
  <noscript><p>This form needs JavaScript. You can apply the change yourself in the article editor.</p></noscript>
  <label for="agent-draft">Draft from your assistant (JSON)</label>
  <textarea id="agent-draft" rows="8" maxlength="65000" spellcheck="false" autocomplete="off"></textarea>
  <button type="button" class="contribution-action" id="agent-preview" disabled>Review draft</button>
  <div id="agent-review" hidden>
    <p><a id="agent-target" href="/" target="_blank" rel="noopener noreferrer"></a></p>
    <details id="agent-current-panel"><summary>Current article text</summary><textarea id="agent-current" aria-label="Current article text" rows="9" readonly></textarea></details>
    <label for="agent-proposed">Proposed Markdown</label>
    <textarea id="agent-proposed" rows="10" readonly></textarea>
    <label id="agent-credit" hidden><input type="checkbox" id="agent-credit-optin"> <span id="agent-credit-name"></span></label>
    <button type="button" class="contribution-action" id="agent-publish">Publish this draft</button>
    <p class="contribution-note">If the checks flag a sourced draft for editorial review, it stays private and does not change the article.</p>
  </div>
  <p class="agent-submit-status" id="agent-submit-status" role="status"></p>
  <a id="agent-result" hidden target="_blank" rel="noopener noreferrer">Open published article</a>
</section>
<script>
(() => {
  const el=id=>document.getElementById(id);
  const input=el("agent-draft"), preview=el("agent-preview"), review=el("agent-review"), status=el("agent-submit-status"),
    publish=el("agent-publish"), currentPanel=el("agent-current-panel"), current=el("agent-current"),
    proposed=el("agent-proposed"), target=el("agent-target"), result=el("agent-result"), creditNote=el("agent-credit"), creditSwitch=el("agent-credit-optin"), creditName=el("agent-credit-name");
  const articlePath=slug=>"/"+encodeURIComponent(slug);
  const articleApi=slug=>"/api/agents/v1/articles/"+encodeURIComponent(slug);
  let draft=null, generation=0, posting=false;
  const slugOK=/^[a-z0-9а-яё]+(?:-[a-z0-9а-яё]+)*$/u;
  const revOK=/^sha256:[0-9a-f]{64}$/;
  function reset(){
    generation++;
    draft=null;
    review.hidden=true;
    result.hidden=true;
    status.textContent="";
    preview.disabled=posting||!input.value.trim();
  }
  input.addEventListener("input",reset);
  async function load(req){
    const r=await req; let data={};
    try { data=await r.json(); } catch {}
    return {r,data};
  }
  preview.addEventListener("click",async()=>{
    reset();
    const version=generation;
    preview.disabled=true;
    try{
      const brief=input.value.trim().replace(/^\x60{3}(?:json)?\s*/i,"").replace(/\s*\x60{3}$/,"");
      const p=JSON.parse(brief);
      if(!p||Array.isArray(p)||typeof p!=="object"||!["edit","create"].includes(p.operation)||typeof p.slug!=="string"||
          p.slug.length>120||!slugOK.test(p.slug)||typeof p.markdown!=="string"||!p.markdown.trim()||
          typeof p.summary!=="string"||!p.summary.trim()) throw Error("Paste one draft with its operation, slug, Markdown and summary.");
      if(p.publish===false) throw Error("This draft was marked not for publication. Ask your assistant for a publishable draft if you change your mind.");
      if(p.baseRevision!=null&&(typeof p.baseRevision!=="string"||!revOK.test(p.baseRevision))) throw Error("The draft includes an invalid revision.");
      const {r,data}=await load(fetch(articleApi(p.slug),{cache:"no-store"}));
      if(generation!==version) return;
      if(p.operation==="create" && r.status!==404) throw Error(r.ok?"This article already exists. Ask for an edit instead.":"The article could not be checked. Try again later.");
      if(p.operation==="edit" && (!r.ok||!data.canProposeEdit||!revOK.test(data.revision)||typeof data.markdown!=="string"))
        throw Error("The current article cannot be loaded for editing here. No draft was sent.");
      const revision=p.operation==="edit"?(p.baseRevision||data.revision):null;
      const out={operation:p.operation,slug:p.slug,markdown:p.markdown,summary:p.summary,publish:true};
      if(revision) out.baseRevision=revision;
      const a=p.attribution;
      if(p.publishAttribution===true&&a&&typeof a==="object"&&!Array.isArray(a)&&typeof a.onBehalfOf==="string"&&a.onBehalfOf.trim()){
        out.publishAttribution=true;
        out.attribution={onBehalfOf:a.onBehalfOf,...(["revision","article"].includes(a.scope)?{scope:a.scope}:{})};
        creditName.textContent="Publish this name: "+a.onBehalfOf;
        creditSwitch.checked=false;
        creditNote.hidden=false;
      } else {
        creditName.textContent="";
        creditSwitch.checked=false;
        creditNote.hidden=true;
      }
      draft=out;
      current.value=p.operation==="edit"?data.markdown:"";
      currentPanel.hidden=p.operation!=="edit";
      currentPanel.open=p.operation==="edit";
      proposed.value=p.markdown;
      target.href=articlePath(p.slug);
      target.textContent=p.operation==="edit"?"Open current article: "+p.slug:"Article address: "+p.slug;
      const stale=p.operation==="edit"&&p.baseRevision&&p.baseRevision!==data.revision;
      review.hidden=false;
      publish.disabled=Boolean(stale);
      status.textContent=stale?"This draft was written against an older version. Ask your assistant to update it using the current text above. It was not sent."
         :"Review the text above. Publishing applies exactly the version shown, if the article has not changed.";
    }catch(e){if(generation===version) status.textContent=e instanceof SyntaxError?"Paste the JSON draft your assistant provided.":e.message;}
    finally{if(generation===version)preview.disabled=!input.value.trim();}
  });
  publish.addEventListener("click",async()=>{
    if(!draft||publish.disabled||posting)return;
    const candidate={...draft};
    if (!creditSwitch.checked) {
      delete candidate.publishAttribution;
      delete candidate.attribution;
    }
    posting=true; publish.disabled=true; preview.disabled=true; input.disabled=true;
    status.textContent="Sending draft…";
    try{
      const {data,r}=await load(fetch("/api/agents/v1/proposals",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(candidate)}));
      const canonical=location.origin+articlePath(candidate.slug);
      if(r.ok&&data.published===true&&data.proposal?.url===canonical){
        result.href=articlePath(candidate.slug);
        result.hidden=false;
        status.textContent="Published.";
      } else if(data.proposal?.status==="sandbox"){
        status.textContent="Sent for editorial review. The article has not changed."+
          (data.proposal.id?" Reference: "+data.proposal.id:"");
      } else {
        status.textContent=data.message||"Publication was not confirmed. Check the article before trying again.";
      }
    }catch{status.textContent="Publication was not confirmed. Check the article before trying again.";}
    finally{posting=false;draft=null;input.disabled=false;preview.disabled=!input.value.trim();}
  });
  reset();
})();
</script>`;
}
