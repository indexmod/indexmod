# Selected reading (Select3D)

The homepage's existing block reads the same public catalogue as the alphabetical
index. It adds no requests per article, client JavaScript, cron jobs, analytics
or third-party services. The daily ranking changes at midnight Moscow time and
is deterministic for the same catalogue and date.

- Select three complete, sourced articles created in the last 21 days, four
  complete archive articles older than 60 days, and three related to the strongest
  theme across distinct articles published or substantively updated in the
  previous 14 days. The theme can include an older contextual article. Fill sparse
  groups from other qualified articles; when there are fewer than ten in total,
  restore the manual selection.
- Completeness is estimated from readable text, substantive blocks and distinct
  external citation sites, with caps so sheer length cannot dominate. Links to
  social networks and image credits do not qualify as citations. Topic labels are
  a small bilingual vocabulary, not traffic or Google rankings. Freshness uses
  editorial dates, not the R2 upload time. Versions with common language suffixes
  share one slot.
- Signal fields are derived when the existing catalogue is rebuilt or an article
  is saved. The article Markdown and sitemap rules do not change.

**Rollback:** set `SELECTED_READING_MODE = "manual"` in `wrangler.toml` and deploy.
If the variable is missing the manual list is used as well. The original ordered
slugs remain in `src/templates/index.js`. No content migration or rebuild is
required for the switch itself; cached HTML may take seconds to expire.
