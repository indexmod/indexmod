import { TRAFFIC_GROUPS } from "../traffic.js";

const labels = {
  owner:"Owner",
  human:"Likely human",
  ai_agent:"AI assistant",
  crawler:"Crawler / other bot",
  unknown:"Unknown"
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
  const history = dates.map((d,i) => "<tr><th scope=\"row\">" + d + "</th>" +
    "<td>" + columns.reduce((n,k) => n + number(byGroup?.[k]?.[i]), 0) + "</td>" +
    columns.map(k => "<td>" + number(byGroup?.[k]?.[i]) + "</td>").join("") +
    "</tr>").join("");
  return `<section class="traffic-report">
<h2>${title}</h2><p>${description}</p>
<div class="traffic-scroll"><table aria-label="${title} totals"><thead><tr><th scope="col">Traffic group</th><th scope="col">1 day</th><th scope="col">7 days</th><th scope="col">30 days</th></tr></thead>
<tbody>${fn("Total", columns)}${keys.map(k => fn(labels[k],[k])).join("")}</tbody></table></div>
<details><summary>Daily breakdown (UTC)</summary><div class="traffic-scroll"><table aria-label="${title} daily breakdown"><thead><tr><th scope="col">Date</th><th scope="col">Total</th>${columns.map(k=>"<th scope=\"col\">"+labels[k]+"</th>").join("")}</tr></thead><tbody>${history}</tbody></table></div></details>
</section>`;
}

export default function adminTrafficTemplate(report, marked) {
  return `<style>
.traffic-report{margin:2rem 0}.traffic-report p{max-width:82ch}.traffic-report table{border-collapse:collapse;min-width:30rem;text-align:right}
.traffic-report :is(th,td){padding:.55rem .8rem;border-bottom:1px solid #ccc}
.traffic-report th:first-child{text-align:left}.traffic-scroll{overflow:auto}
.traffic-report details{margin-top:1rem}.traffic-report summary{cursor:pointer}
</style>
<h1>Traffic segmentation</h1>
<p>Today (partial), last 7 and last 30 UTC calendar days. Collection starts at rollout; earlier data was not backfilled.</p>
<form action="/admin/traffic/device?enabled=${marked ? 0 : 1}" method="post">
<p>This browser: <strong>${marked ? "marked as owner" : "not marked"}</strong>.
<button type="submit">${marked ? "Unmark this browser" : "Mark this browser as owner"}</button></p>
</form>
<p>The owner mark stays in this browser for up to one year, independent of IP or VPN. It cannot grant access to the admin panel.</p>
${report ? table("Cloudflare: HTML requests", "Successful public HTML GET requests served by the site Worker, including verified bots with available metadata. Not all zone traffic: excludes assets, redirects, failures, and requests that never reached this Worker. No browser interaction is available here, so unclassified requests remain unknown.", report.sections?.edge, report.days ?? [], true)
+ table("Cloudflare: consented browser observations", "An overlapping sample, not additional traffic. One observation per instrumented page with analytics consent and script execution. A browser interaction is evidence of likely human activity, not identity verification. Short visits, blocked scripts and bots that do not execute JavaScript may be absent.", report.sections?.browser, report.days ?? [])
: '<p>Traffic counters are currently unavailable. Existing Google Analytics reports are unaffected.</p>'}
<p>Neither table represents unique users. Do not add these totals together. GA4 separately receives the browser event <code>indexmod_traffic_observed</code> and may exclude known bots.</p>`;
}
