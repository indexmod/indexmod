import { test } from "node:test";
import assert from "node:assert/strict";
import { featuredReading, readingSignals, selectReading } from "../src/selected-reading.js";
import indexTemplate from "../src/templates/index.js";

const when = Date.parse("2026-12-19T13:00:00Z");
const base = {
  title:"Editorial article", readiness:"ready", created:"2024-01-03", updated:"2026-09-11",
  reading:{words:280, blocks:4, sources:3, topics:[]}
};
const page = (slug, props = {}, topics = []) => ({...base, slug, ...props, reading:{...base.reading, topics, ...props.reading}});
const fresh = Array.from({length:7}, (_, i) => page("new-"+i, {created:"2026-12-15",updated:"2026-12-15"},["fashion-weeks"]));
const archive = Array.from({length:14}, (_, i) => page("archive-"+i));
const context = Array.from({length:8}, (_, i) => page("thematic-"+i, {created:i<4?"2024-01-03":"2026-11-11",updated:"2026-12-15"},["fashion-weeks","africa"]));
const corpus = [...fresh, ...archive, ...context];

test("reading evidence ignores templates, link repetition, media and bibliography words", () => {
  const block = "This is a paragraph about a gallery and the people who founded it and the works shown in its first exhibition. ".repeat(2);
  const md = "---\ntitle: A title\n---\n"
    + "<!-- [fake](https://a.org) content -->\n"
    + block + "\n\n" + block + "\n"
    + "![image](https://image.org/x.jpg)\n\n"
    + "## Citations\n" + "Extra material ".repeat(80) + "\n"
    + "[source](https://www.example.org/x)\n[repeat](https://example.org/y)\n"
    + "[second](https://museums.example.net/show)\n"
    + "[local](https://indexmod.press/elsewhere)\n[licence](https://creativecommons.org/licenses)\n"
    + "## Further reading\n[irrelevant](https://extra.org)";
  const signals = readingSignals(md, "Chilean gallery");
  assert.equal(signals.sources, 2);
  assert.equal(signals.blocks, 2);
  assert.ok(signals.words >= 75 && signals.words < 120);
  assert.ok(signals.topics.includes("galleries"));
  assert.ok(signals.topics.includes("latin-america"));
});

test("selects three new, four archive and three topical pages deterministically", () => {
  const { pages, theme, day } = selectReading(corpus, when);
  assert.equal(day, "2026-12-19");
  assert.equal(theme, "fashion-weeks");
  assert.equal(pages.length, 10);
  assert.equal(new Set(pages.map(p => p.slug)).size, 10);
  assert.ok(pages.slice(0,3).every(p => p.slug.startsWith("new-")));
  assert.ok(pages.slice(3,7).every(p => p.created === "2024-01-03"));
  assert.ok(pages.slice(7).every(p => p.reading.topics.includes("fashion-weeks")));
  assert.deepEqual(selectReading([...corpus].reverse(), when + 5000), {pages, theme, day});
  assert.equal(selectReading(corpus, Date.parse("2026-12-19T21:00:00Z")).day, "2026-12-20");
  assert.notDeepEqual(selectReading(corpus, when + 86_400_000).pages.map(p => p.slug), pages.map(p => p.slug));
});

test("no drafts, noindex, service pages, templates or unreferenced pieces; translations share a slot", () => {
  const bad = [
    page("blocked", {robots:"NOINDEX, follow"}),
    page("a-draft", {draft:true}),
    page("starter", {readiness:"starter-template"}),
    page("unsupported", {reading:{sources:0}}),
    page("too-short", {reading:{words:30}}),
    page("2026"), page("free-subdomain"), page("legal")
  ];
  const bilingual = [page("important", {created:"2026-12-18"}),page("important-ru", {created:"2026-12-18"})];
  const picks = selectReading([...bad, ...bilingual], when).pages;
  assert.equal(picks.length, 1);
  assert.ok(picks[0].slug.startsWith("important"));
});

const readingList = html => html.match(/<ul class="selected-reading-list" role="list">(.*?)<\/ul>/s)?.[1];

test("absent or insufficient data restores the unchanged manual list", () => {
  const fallback = ["archive-2","archive-0","missing"];
  assert.deepEqual(featuredReading(corpus, fallback, "manual", when).map(p=>p.slug), fallback.slice(0,2));
  assert.deepEqual(featuredReading(archive.slice(0,5), fallback, "daily", when).map(p=>p.slug), fallback.slice(0,2));
  const manual = indexTemplate([page("contemporary-art"),page("chthonism")]);
  assert.match(manual, /<h2 id="selected-reading-heading">Selected reading<\/h2>/);
  assert.match(readingList(manual), /^<li><a href="\/contemporary-art"/);
  const html = indexTemplate(corpus, [], "daily");
  assert.equal((readingList(html)?.match(/<a href=/g) || []).length, 10);
  assert.match(html, /Recently added/);
});

test("one updated subject in two languages is not a trend; storage mtime alone is not freshness", () => {
  const pair = [
    page("single", {updated:"2026-12-18"},["photography"]),
    page("single-en", {updated:"2026-12-18"},["photography"]),
    page("storage-only", {updatedAt:when},["photography"])
  ];
  assert.equal(selectReading(pair, when).theme, null);
});

test("worker rebuild populates signals, renders server links, and rollback leaves published content untouched", async () => {
  const {default:worker} = await import("../src/index.js");
  const {fixtureEnv} = await import("./fixtures.mjs");
  const paragraph = "The gallery exhibition brings together documentary photographs and new work by designers from the city, with contributions from the local museum and public archives.".repeat(3);
  const fields = "created: 2024-01-03\nupdated: 2024-01-03";
  const article = name => `---\ntitle: ${name}\n${fields}\n---\n\n${paragraph}\n\n${paragraph}\n\n## Citations\n\n[Institution](https://gallery.example.org/show)`;
  const files = Object.fromEntries([...Array(13)].map((_, i) => ["curated-"+i+".md", article("Curated "+i)]));
  files["contemporary-art.md"] = article("Contemporary art");
  const env = fixtureEnv(files);
  env.SELECTED_READING_MODE = "daily";
  const request = (path, method) => worker.fetch(new Request("https://indexmod.press"+path,{method}),env);
  assert.equal((await request("/_rebuild","POST")).status, 200);
  const homepage = async () => readingList(await (await request("/")).text());
  const daily = await homepage();
  assert.equal(daily.match(/<a href=/g).length, 10);
  assert.match(daily, /href="\/curated-/);
  const oldContents = env.PAGES.files.get("contemporary-art.md");
  env.SELECTED_READING_MODE = "manual";
  const manual = await homepage();
  assert.match(manual, /href="\/contemporary-art"/);
  assert.doesNotMatch(manual, /href="\/curated-/);
  assert.equal(env.PAGES.files.get("contemporary-art.md"), oldContents);
});
