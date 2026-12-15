import { TRAFFIC_GROUPS } from "../traffic.js";

const labels = {
  owner:"Мои заходы",
  human:"Вероятно, люди",
  ai_agent:"ИИ-ассистенты",
  crawler:"Поисковые и другие роботы",
  unknown:"Не определено"
};

function number(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function totals(byGroup, keys, days) {
  return keys.reduce((total, key) => total + Array.from({length:days}, (_, i) => number(byGroup?.[key]?.[i])).reduce((a,b) => a+b, 0), 0);
}

function table(title, description, byGroup, allDays, edge = false) {
  const keys = TRAFFIC_GROUPS;
  const fn = (label, groups) => "<tr><th scope=\"row\">" + label + "</th>" + [1, 7, 30].map(n => "<td>" +
    (edge && groups[0] === "human" ? "—" : totals(byGroup, groups, n)) + "</td>").join("") + "</tr>";
  const columns = keys.filter(k => !edge || k !== "human");
  const dates = allDays.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const history = dates.map((d,i) => "<tr><th scope=\"row\">" + d.split("-").reverse().join(".") + "</th>" +
    "<td>" + columns.reduce((n,k) => n + number(byGroup?.[k]?.[i]), 0) + "</td>" +
    columns.map(k => "<td>" + number(byGroup?.[k]?.[i]) + "</td>").join("") +
    "</tr>").join("");
  return `<section class="traffic-report">
<h2>${title}</h2><p>${description}</p>
<div class="traffic-scroll"><table aria-label="${title}: итоги"><thead><tr><th scope="col">Группа</th><th scope="col">Сегодня</th><th scope="col">7 дней</th><th scope="col">30 дней</th></tr></thead>
<tbody>${fn("Всего", columns)}${keys.map(k => fn(labels[k],[k])).join("")}</tbody></table></div>
<details><summary>Показать по дням (UTC)</summary><div class="traffic-scroll"><table aria-label="${title}: по дням"><thead><tr><th scope="col">Дата</th><th scope="col">Всего</th>${columns.map(k=>"<th scope=\"col\">"+labels[k]+"</th>").join("")}</tr></thead><tbody>${history}</tbody></table></div></details>
</section>`;
}

export default function adminTrafficTemplate(report, marked) {
  return `<style>
.traffic-report{margin:2rem 0}.traffic-report p{max-width:82ch}.traffic-report table{border-collapse:collapse;min-width:30rem;text-align:right}
.traffic-report :is(th,td){padding:.55rem .8rem;border-bottom:1px solid #ccc}
.traffic-report th:first-child{text-align:left}.traffic-scroll{overflow:auto}
.traffic-report details{margin-top:1rem}.traffic-report summary{cursor:pointer}
</style>
<h1>Статистика посещений</h1>
<p>Сегодня, последние 7 и 30 дней по UTC. Сегодняшний день ещё не закончился. Эти счётчики работают с момента запуска; более ранних данных в них нет.</p>
<form action="/admin/traffic/device?enabled=${marked ? 0 : 1}" method="post">
<h2>Этот браузер</h2>
<p><strong>${marked ? "Уже отмечен как ваш. Ничего нажимать не нужно." : "Не отмечен как ваш."}</strong></p>
<p>${marked ? "Заходы отсюда попадают в строку «Мои заходы». Снимайте отметку, только если больше не хотите относить их к своим." : "Если это ваш браузер, отметьте его, чтобы заходы отсюда попадали в строку «Мои заходы»."}</p>
<p><button type="submit">${marked ? "Снять отметку" : "Отметить как мой браузер"}</button></p>
</form>
<p>Отметка действует до года только в этом браузере, даже если меняется IP или включён VPN. На другом устройстве её нужно поставить отдельно. Отметка не даёт доступа к админке.</p>
${report ? table("Запросы страниц (Cloudflare)", "Сколько раз сервер успешно отдал публичную страницу. Сюда входят распознанные роботы и ИИ-ассистенты, но не картинки, перенаправления и ошибки. По одному запросу нельзя понять, человек это или нет: без других признаков запрос остаётся в строке «Не определено».", report.sections?.edge, report.days ?? [], true)
+ table("Просмотры с согласием на аналитику", "Это часть тех же посещений: считаются страницы, на которых браузер разрешил и запустил аналитику. Нажатие или клавиша помогают отнести просмотр к строке «Вероятно, люди», но не доказывают, что это человек. Быстрые уходы и заблокированные скрипты могут не попасть в отчёт.", report.sections?.browser, report.days ?? [])
: '<p>Счётчики временно недоступны. Это не влияет на существующие отчёты Google Analytics.</p>'}
<p>Таблицы пересекаются: не складывайте их итоги. Обе считают запросы или просмотры, а не уникальных посетителей. Google Analytics считает пользователей отдельно и автоматически исключает известных ему роботов.</p>`;
}
