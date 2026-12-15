const labels = {
  requests:"Запросы к шлюзу",
  ai_requests:"Из них распознаны Cloudflare как ИИ-ассистенты",
  opt_in_first:"Первые визиты с включённым учётом",
  opt_in_return:"Повторные визиты с включённым учётом",
  proposed:"Предложения отправлены",
  published:"Предложения опубликованы"
};
const safeNum = v => Number.isSafeInteger(v) && v >= 0 ? v : 0;
const date = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
function metricsTable(records) {
  if (!Array.isArray(records)) return "<p>Счётчики пока недоступны.</p>";
  const now = new Date();
  const windows = [1,7,30].map(n=>new Date(+now-(n-1)*86400000).toISOString().slice(0,10));
  const rows = Object.entries(labels).map(([k,label])=>{
    const totals = windows.map(start=>records.filter(r=>r?.metric===k && date(r.day) && r.day>=start).reduce((s,r)=>s+safeNum(r.count),0));
    return "<tr><th scope=\"row\">"+label+"</th>"+totals.map(n=>"<td>"+n+"</td>").join("")+"</tr>";
  });
  return '<table class="agent-metrics"><thead><tr><th scope="col">Показатель</th><th scope="col">Сегодня</th><th scope="col">7 дней</th><th scope="col">30 дней</th></tr></thead><tbody>'+rows.join("")+"</tbody></table>";
}
export default function adminAgentGateway(records) {
  return `<style>
.agent-metrics th,.agent-metrics td{padding:.35rem .7rem;border-bottom:1px solid #ccc;text-align:left}
.agent-overflow{overflow:auto}.agent-entry{margin:1rem 0}.agent-entry pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:24em;overflow:auto;background:#f4f4f4;padding:1rem}
.agent-entry button{margin-right:.5rem}.agent-entry label{display:block;margin:.5rem 0}
</style>
<h1>Шлюз ассистентов</h1>
<p>Ассистенты могут читать статьи и присылать предложения по одной статье. Они не могут публиковать, удалять или переименовывать статьи. Перед публикацией проверьте весь предложенный текст.</p>
<h2>Предложения на проверку</h2>
<p id="agent-review-status" role="status">Загружаем предложения…</p>
<div id="agent-review-list"></div>
<h2>Активность шлюза</h2>
<p>Запросы к API и MCP, а не уникальные пользователи. Повторный визит виден только если клиент включил учёт и вернул отметку визита. Дни по UTC, сегодня ещё не закрыт.</p>
<div class="agent-overflow">${metricsTable(records)}</div>
<script>
(() => {
  const box = document.getElementById("agent-review-list");
  const status = document.getElementById("agent-review-status");
  const state = {pending:"На проверке",processing:"Обрабатывается",approved:"Опубликовано",rejected:"Отклонено",conflict:"Статья изменилась: нужно новое предложение",sync_needed:"Текст сохранён; требуется обновить индекс",needs_check:"Проверьте статью перед повторной попыткой"};
  const route = "/_admin/agent-proposals";
  function add(tag, txt, parent) {
    const n=document.createElement(tag); n.textContent=txt; parent.appendChild(n); return n;
  }
  async function get(url,opts){
    const r=await fetch(url,opts); let d;
    try{d=await r.json();}catch{d={};}
    if(!r.ok&&!d.proposal) throw new Error("Запрос завершился ошибкой ("+r.status+").");
    return d;
  }
  async function show(){
    try{
      const data=await get(route);
      box.replaceChildren();
      const items=Array.isArray(data.proposals)?data.proposals:[];
      status.textContent=items.length?"Всего предложений: "+items.length:"Предложений пока нет.";
      for(const row of items){
        const id=typeof row?.id==="string"?row.id:"";
        if(!/^[a-zA-Z0-9_-]{10,100}$/.test(id))continue;
        const el=add("details","",box); el.className="agent-entry";
        add("summary",(row.operation==="create"?"Новая статья: ":"Правка: ")+row.slug+" · "+(state[row.status]||"Неизвестный статус"),el);
        const area=add("div","",el);
        el.addEventListener("toggle",async()=>{
          if(!el.open||area.childElementCount)return;
          try{
            const {proposal:p}=await get(route+"/"+encodeURIComponent(id));
            if(!p)throw new Error("Предложение не найдено.");
            add("p",p.summary||"Описание не указано.",area);
            const article=add("a","Открыть текущую статью",area);
            if(p.operation==="edit")article.href="/"+encodeURIComponent(p.slug);else article.remove();
            add("pre",p.markdown||"",area);
            if(p.status!=="pending")return;
            let credit;
            if(p.attribution&&(p.attribution.assistant||p.attribution.onBehalfOf)){
              const label=add("label","",area);
              credit=add("input","",label);credit.type="checkbox";
              label.append(" Опубликовать предложенную подпись: "+[p.attribution.assistant,p.attribution.onBehalfOf].filter(Boolean).join(" / "));
            }
            const publish=add("button","Одобрить и опубликовать",area);
            const reject=add("button","Отклонить",area);
            async function decide(action){
              publish.disabled=reject.disabled=true;
              try{
                const query=action==="approve"&&credit?.checked?"?publishAttribution=1":"";
                const updated=await get(route+"/"+encodeURIComponent(id)+"/"+action+query,{method:"POST",headers:{"X-Indexmod-Review":"1"}});
                await show();
                status.textContent=updated.proposal ? (state[updated.proposal.status]||"Решение сохранено.") : "Результат не подтверждён. Сначала проверьте статью и очередь, не отправляйте решение повторно.";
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
