# Indexmod

**Indexmod** is an independent fashion and art encyclopedia published at [indexmod.press](https://indexmod.press).

The project collects and organizes articles about fashion weeks, designers, artists, brands, institutions, exhibitions, publications, cities, countries, and related cultural contexts. Articles are stored as Markdown with frontmatter and are rendered by a Cloudflare Worker using R2 object storage.

## Repository

- `src/` — Cloudflare Worker, routing, rendering, metadata, sitemap, and storage logic
- `styles/` — public site styles
- `scripts/` — maintenance and asset synchronization tools
- `wrangler.toml` — Cloudflare Worker and R2 configuration

## Continuity documents

This repository contains two long-term continuity documents:

- [`DOMAIN_CONTINUITY.md`](./DOMAIN_CONTINUITY.md) — instructions for preserving public access if `indexmod.press` expires or becomes unavailable, including a `workers.dev` fallback, a static GitHub Pages mirror, independent hosting, archival exports, canonical migration, and domain-takeover protection.
- [`TIME_CAPSULE.md`](./TIME_CAPSULE.md) — a dormant future-stewardship document describing how Indexmod may eventually become an open, self-extending knowledge system with anonymous contribution proposals, machine-assisted fact checking, transparent claim provenance, reversible moderation, and public content analytics.

Domain expiration alone does not activate the time capsule and must not be interpreted as proof that the owner has died, become incapacitated, or abandoned the project.

The continuity documents are not executable code. They contain no credentials and do not grant ownership or authority over accounts, infrastructure, or project assets.

### Search publishing catalogue

`/indexing-manifest.json` is the current list of articles eligible for
`/sitemap.xml` (which also includes the homepage). The worker derives both from
the same R2 catalogue. Its aggregate counts include stored templates and pages
explicitly excluded via robots or draft metadata, without publishing a list of
those excluded URLs. `unclassified` is transitional until a full catalogue
rebuild has finished.

The worker recognizes existing starter guides and legacy corpus boilerplate.
Confirmed templates stay readable and editable but receive `noindex,follow`
in the HTTP header and HTML and stay out of both search lists. Length by itself
does not determine eligibility.

- To hold a work in progress, use `editorial_status: template` in the Markdown
  frontmatter. This does not delete the page or change its URL.
- Replace the template with the finished article and save; regular articles
  become eligible automatically. If something still matches a legacy rule
  after editorial review, use `editorial_status: ready`. It does not override
  empty or explicit Indexmod starter pages, `draft: true`, or `robots: noindex`.
- Google gets the updated list from the same sitemap URL. Use Search Console
  URL Inspection for individual high-priority pages rather than requesting
  every article separately.

## Homepage topic selections

The homepage still uses the manual `featuredTopics` list in
`src/templates/index.js`. The editorial prompt now gives every new or
substantively revised article one primary `category` in its Markdown
frontmatter (`fashion`, `artists`, `institutions`, or `other`).
Existing articles can gain the field during an editorial revision; there
is no bulk backfill.

For a future automatic rollout, take up to five ready articles in each
configured homepage category, newest substantive update first (fall back to
`created` when `updated` is absent). Skip uncategorized articles rather
than inferring categories, and display `other` only if a section for it is
deliberately added. This future rule is not enabled.
