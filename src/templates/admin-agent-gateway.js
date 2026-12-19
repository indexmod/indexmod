const labels = {
  requests:"Запросы к шлюзу",
  ai_requests:"Из них распознаны Cloudflare как ИИ-ассистенты",
  opt_in_first:"Первые визиты с включённым учётом",
  opt_in_return:"Повторные визиты с включённым учётом",
  proposed:"Правки отправлены",
  published:"Правки опубликованы"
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
.agent-archive{margin-top:1rem}
</style>
<h1>Шлюз ассистентов</h1>
<p>Правки, прошедшие проверки, публикуются сразу. Решение нужно только для предложений в разделе «На проверке». Удалять и переименовывать статьи ассистенты не могут.</p>
<h2>Журнал правок ассистентов</h2>
<p id="agent-review-status" role="status">Загружаем журнал…</p>
<section aria-labelledby="agent-sandbox-title"><h3 id="agent-sandbox-title">На проверке</h3><div id="agent-review-sandbox"></div></section>
<section aria-labelledby="agent-published-title"><h3 id="agent-published-title">Опубликовано</h3><div id="agent-review-published"></div></section>
<section id="agent-publication-checks" aria-labelledby="agent-check-title" hidden><h3 id="agent-check-title">Проверить публикацию</h3><p>Сначала откройте статью и проверьте, сохранилась ли правка. Не отправляйте её повторно, пока не проверите.</p><div id="agent-review-check"></div></section>
<details class="agent-archive" id="agent-archive" hidden><summary id="agent-archive-label">Архив предложений</summary><p>Действий не требуется. Здесь хранятся отклонённые предложения и правки, которые нельзя применить к текущей версии.</p><div id="agent-review-archive"></div></details>
<h2>Активность шлюза</h2>
<p>Запросы к API и MCP, а не уникальные пользователи. Повторный визит виден только если клиент включил учёт и вернул отметку визита. Дни по UTC, сегодня ещё не закрыт.</p>
<div class="agent-overflow">${metricsTable(records)}</div>
<script>
(() => {
  const boxes = {
    sandbox:document.getElementById("agent-review-sandbox"),
    published:document.getElementById("agent-review-published"),
    check:document.getElementById("agent-review-check"),
    archive:document.getElementById("agent-review-archive")
  };
  const status = document.getElementById("agent-review-status");
  const checks = document.getElementById("agent-publication-checks");
  const archive = document.getElementById("agent-archive");
  const archiveLabel = document.getElementById("agent-archive-label");
  const state = {sandbox:"На проверке",pending:"Ожидает решения",processing:"Обрабатывается",approved:"Опубликовано",rejected:"Отклонено",conflict:"Не применено",sync_needed:"Текст сохранён; требуется обновить индекс",needs_check:"Проверьте статью перед повторной попыткой"};
  const reason = {
    edit_too_large:"Правка затрагивает слишком много текста для автоматической публикации.",
    protected_metadata:"Правка меняет заголовок, изображение, язык или другие защищённые поля.",
    current_revision_changed:"Статья изменилась после подготовки предложения. Эта правка не применена; опубликованная версия сохранена.",
    derived_sync_needed:"Текст сохранён, но обновление сайта не подтверждено.",
    source_required:"Не хватает ссылки на источник.",
    history_changed:"Предложение не сохраняет предыдущую историю."
  };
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
      for(const box of Object.values(boxes)) box.replaceChildren();
      const items=Array.isArray(data.proposals)?data.proposals:[];
      status.textContent=items.length?"Всего записей: "+items.length:"Записей пока нет.";
      for(const row of items){
        const id=typeof row?.id==="string"?row.id:"";
        if(!/^[a-zA-Z0-9_-]{10,100}$/.test(id))continue;
        const awaiting = ["sandbox","pending"].includes(row.status);
        const archived = ["rejected","conflict"].includes(row.status);
        const box = awaiting ? boxes.sandbox : row.status==="approved" ? boxes.published : archived ? boxes.archive : boxes.check;
        const el=add("details","",box); el.className="agent-entry";
        add("summary",(row.operation==="create"?"Новая статья: ":"Правка: ")+row.slug+" · "+(state[row.status]||"Неизвестный статус"),el);
        const area=add("div","",el);
        el.addEventListener("toggle",async()=>{
          if(!el.open||area.childElementCount)return;
          try{
            const {proposal:p}=await get(route+"/"+encodeURIComponent(id));
            if(!p)throw new Error("Предложение не найдено.");
            if(p.error) add("p",reason[p.error]||"Код причины: "+p.error,area);
            if(p.status==="conflict") add("p","Ничего делать не нужно. Если правка всё ещё нужна, подготовьте новое предложение по текущей версии статьи.",area);
            add("p",p.summary||"Описание не указано.",area);
            if(p.operation==="edit"||["approved","sync_needed","needs_check"].includes(p.status)) {
              const article=add("a",p.status==="approved"?"Открыть опубликованную статью":"Открыть текущую статью",area);
              article.href="/"+encodeURIComponent(p.slug);
            }
            add("pre",p.markdown||"",area);
            if(!["sandbox","pending"].includes(p.status))return;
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
      for(const box of [boxes.sandbox,boxes.published]) if(!box.childElementCount) add("p","Пока пусто.",box);
      checks.hidden=!boxes.check.childElementCount;
      archive.hidden=!boxes.archive.childElementCount;
      archiveLabel.textContent="Архив предложений ("+boxes.archive.childElementCount+")";
    }catch(e){status.textContent=e.message;}
  }
  show();
})();
</script>`;
}
