const labels = {
  requests:"Gateway requests",
  ai_requests:"Requests identified by Cloudflare as AI assistants",
  opt_in_first:"First visits (opt-in)",
  opt_in_return:"Return visits (opt-in)",
  proposed:"Proposals submitted",
  published:"Proposals published"
};
const safeNum = v => Number.isSafeInteger(v) && v >= 0 ? v : 0;
const date = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
function metricsTable(records) {
  if (!Array.isArray(records)) return "<p>Metrics are currently unavailable.</p>";
  const now = new Date();
  const windows = [1,7,30].map(n=>new Date(+now-(n-1)*86400000).toISOString().slice(0,10));
  const rows = Object.entries(labels).map(([k,label])=>{
    const totals = windows.map(start=>records.filter(r=>r?.metric===k && date(r.day) && r.day>=start).reduce((s,r)=>s+safeNum(r.count),0));
    return "<tr><th scope=\"row\">"+label+"</th>"+totals.map(n=>"<td>"+n+"</td>").join("")+"</tr>";
  });
  return '<table class="agent-metrics"><thead><tr><th scope="col">Metric</th><th scope="col">Today</th><th scope="col">7 days</th><th scope="col">30 days</th></tr></thead><tbody>'+rows.join("")+"</tbody></table>";
}
export default function adminAgentGateway(records) {
  return `<style>
.agent-metrics th,.agent-metrics td{padding:.35rem .7rem;border-bottom:1px solid #ccc;text-align:left}
.agent-overflow{overflow:auto}.agent-entry{margin:1rem 0}.agent-entry pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:24em;overflow:auto;background:#f4f4f4;padding:1rem}
.agent-entry button{margin-right:.5rem}.agent-entry label{display:block;margin:.5rem 0}
</style>
<h1>Agent Gateway</h1>
<p>Assistants can read articles and submit proposals for one article at a time. They cannot publish, delete or rename articles. Review the full proposed text before publishing.</p>
<h2>Proposal review</h2>
<p id="agent-review-status" role="status">Loading proposals…</p>
<div id="agent-review-list"></div>
<h2>Gateway activity</h2>
<p>These figures count API and MCP requests, not unique visitors. Return visits are counted only when a client opts in and sends its visit token back. Dates use UTC. Today's totals are partial.</p>
<div class="agent-overflow">${metricsTable(records)}</div>
<script>
(() => {
  const box = document.getElementById("agent-review-list");
  const status = document.getElementById("agent-review-status");
  const state = {pending:"Pending review",processing:"Processing",approved:"Published",rejected:"Rejected",conflict:"The article has changed. A new proposal is needed.",sync_needed:"Text saved. The index needs to be refreshed.",needs_check:"Check the article before trying again."};
  const route = "/_admin/agent-proposals";
  function add(tag, txt, parent) {
    const n=document.createElement(tag); n.textContent=txt; parent.appendChild(n); return n;
  }
  async function get(url,opts){
    const r=await fetch(url,opts); let d;
    try{d=await r.json();}catch{d={};}
    if(!r.ok&&!d.proposal) throw new Error("Request failed ("+r.status+").");
    return d;
  }
  async function show(){
    try{
      const data=await get(route);
      box.replaceChildren();
      const items=Array.isArray(data.proposals)?data.proposals:[];
      status.textContent=items.length?"Total proposals: "+items.length:"No proposals yet.";
      for(const row of items){
        const id=typeof row?.id==="string"?row.id:"";
        if(!/^[a-zA-Z0-9_-]{10,100}$/.test(id))continue;
        const el=add("details","",box); el.className="agent-entry";
        add("summary",(row.operation==="create"?"New article: ":"Edit: ")+row.slug+" · "+(state[row.status]||"Unknown status"),el);
        const area=add("div","",el);
        el.addEventListener("toggle",async()=>{
          if(!el.open||area.childElementCount)return;
          try{
            const {proposal:p}=await get(route+"/"+encodeURIComponent(id));
            if(!p)throw new Error("Proposal not found.");
            add("p",p.summary||"No summary provided.",area);
            const article=add("a","Open current article",area);
            if(p.operation==="edit")article.href="/"+encodeURIComponent(p.slug);else article.remove();
            add("pre",p.markdown||"",area);
            if(p.status!=="pending")return;
            let credit;
            if(p.attribution&&(p.attribution.assistant||p.attribution.onBehalfOf)){
              const label=add("label","",area);
              credit=add("input","",label);credit.type="checkbox";
              label.append(" Publish the proposed credit: "+[p.attribution.assistant,p.attribution.onBehalfOf].filter(Boolean).join(" / "));
            }
            const publish=add("button","Approve and publish",area);
            const reject=add("button","Reject",area);
            async function decide(action){
              publish.disabled=reject.disabled=true;
              try{
                const query=action==="approve"&&credit?.checked?"?publishAttribution=1":"";
                const updated=await get(route+"/"+encodeURIComponent(id)+"/"+action+query,{method:"POST",headers:{"X-Indexmod-Review":"1"}});
                await show();
                status.textContent=updated.proposal ? (state[updated.proposal.status]||"Decision saved.") : "The outcome could not be confirmed. Check the article and the queue before submitting your decision again.";
              }catch(e){status.textContent=e.message;publish.disabled=reject.disabled=false;}
            }
            publish.addEventListener("click",()=>decide("approve"));
            reject.addEventListener("click",()=>decide("reject"));
          }catch(e){status.textContent=e.message;}
        });
      }
    }catch(e){status.textContent=e.message;}
  }
  show();
})();
</script>`;
}
