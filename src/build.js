import { illustrationStatus } from "./illustration-status.js";
import { readingSignals } from "./selected-reading.js";
import { listReviewArticleSlugs } from "./agent-proposals.js";
import indexTemplate from "./templates/index.js";
import { getIndexPages, getLegacyIndexPages, list, putIndex, putIndexPages, rebuildIndexPagesBatch } from "./storage.js";
import layout from "./templates/layout.js";
import { isPublicPage } from "./url-policy.js";
import { buildMeta } from "./meta.js";

export async function renderIndex(env) {
  const pages = await getIndexPages(env);
  if (pages) return indexDocument(ensureBuiltInPages(pages), await listReviewArticleSlugs(env), env.SELECTED_READING_MODE);
  const legacyPages = await getLegacyIndexPages(env);
  return legacyPages
    ? indexDocument(ensureBuiltInPages(legacyPages), await listReviewArticleSlugs(env), env.SELECTED_READING_MODE)
    : rebuildIndex(env);
}

export async function rebuildIndex(env) {
  const pages = ensureBuiltInPages(
    await list(env)
  );
  await putIndexPages(env, pages);
  return writeIndex(env, pages, await listReviewArticleSlugs(env));
}

export async function rebuildIndexBatch(env, cursor = null) {
  const result = await rebuildIndexPagesBatch(env, cursor);
  if (result.done) {
    const pages = await getIndexPages(env);
    await writeIndex(env, ensureBuiltInPages(pages || []), await listReviewArticleSlugs(env));
  }
  return result;
}

function ensureBuiltInPages(pages = []) {
  const nextPages = pages.filter(
    page => page && page.slug !== "legal"
  );

  nextPages.push({
    slug: "legal",
    title: "Legal",
    updatedAt: Date.parse("2026-09-04T00:00:00.000Z")
  });

  nextPages.sort((a, b) => a.title.localeCompare(b.title));

  return nextPages;
}

export async function updateIndexPage(env, page, previousSlug = "", content) {
  let pages = await getIndexPages(env) || await getLegacyIndexPages(env);

  if (!pages) {
    pages = await list(env);
  }

  const oldSlug = previousSlug || page.slug;
  const existed = pages.some(item => item.slug === oldSlug || item.slug === page.slug);
  pages = pages.filter((item) => item.slug !== oldSlug);
  const storedPage = await env.PAGES.head(`${page.slug}.md`);
  const {image, credit, ...catalogPage} = page;
  pages.push({
    ...catalogPage,
    illustrationStatus: illustrationStatus({image, credit, content}),
    ...(page.readiness === "ready" && typeof content === "string" ? {reading: readingSignals(content, page.title)} : {}),
    adminActivity: page.adminActivity || (existed ? "edited" : "added"),
    storageSlug: page.slug,
    updatedAt: storedPage?.uploaded
      ? new Date(storedPage.uploaded).getTime()
      : Date.now()
  });
  pages.sort((a, b) => a.title.localeCompare(b.title));

  await putIndexPages(env, pages);
  return writeIndex(env, pages);
}

export async function removeIndexPage(env, slug) {
  return removeIndexPages(env, [slug]);
}

export async function removeIndexPages(env, slugs) {
  let pages = await getIndexPages(env) || await getLegacyIndexPages(env);

  if (!pages) {
    pages = await list(env);
  }

  const removedSlugs = new Set(slugs);
  pages = pages.filter((page) => !removedSlugs.has(page.slug));
  await putIndexPages(env, pages);
  return writeIndex(env, pages);
}

async function writeIndex(env, pages, reviewSlugs) {
  const html = indexDocument(pages, reviewSlugs, env.SELECTED_READING_MODE);
  await putIndex(env, html);
  return html;
}

function indexDocument(pages, reviewSlugs, readingMode) {
  const content = indexTemplate(pages.filter(isPublicPage), reviewSlugs, readingMode);
  const html = layout(
    content,
    `<a class="contribution-action" href="/new">New article</a>`,
    buildMeta({
      title: "Indexmod",
      description: "Indexmod — fashion and art encyclopedia"
    }),
    "",
    { home: true }
  );

  // Render current templates rather than serving legacy HTML from R2.
  return html;
}
