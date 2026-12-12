// Pagefind weights for the docs search (used by the MarkdownContent and
// PageTitle overrides; the index settings are in astro.config.mjs).
// Hand-written pages rank above the generated API operation pages: an
// operation page is a short title plus a path, so without this it beats the
// guide that explains the same thing in sentences.

/** True for a generated starlight-openapi operation page. */
export function isOperationPage(pathname) {
  return /^\/api\/operations\//.test(pathname);
}

/**
 * data-pagefind-weight for a page's title. Undefined keeps Pagefind's own
 * h1 weight; an operation page's title counts like a short body line.
 */
export function titleWeight(pathname) {
  return isOperationPage(pathname) ? "0.2" : undefined;
}

/** data-pagefind-weight for a page's body (Pagefind's default is 1). */
export function bodyWeight(pathname) {
  return isOperationPage(pathname) ? "0.2" : "6";
}
