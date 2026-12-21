// Response headers of the voting pages (/v/<token> and /v), shared by the
// Route Handler and next.config.mjs. Client-safe.

export const VOTING_PAGE_HEADERS = {
  // The token must not leak to another site through the Referer header, and
  // the page must not end up in a search index or a shared cache.
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Cache-Control": "private, no-store, max-age=0",
} as const;
