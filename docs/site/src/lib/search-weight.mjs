// Pagefind weights and ranking for the docs search (used by the
// MarkdownContent and PageTitle overrides and by astro.config.mjs; checked
// against the built index by scripts/search-rank.check.mjs).
//
// The guide that owns a topic should rank first. Two things got in the way:
// a generated API operation page is a short title plus a path, so its few
// words scored as a near-perfect match; and a long guide that mentions a word
// once scored like the section about it. So guide headings carry the weight
// (a section titled "Webhooks" is where webhooks are explained), guide bodies
// keep Pagefind's plain weight, and operation pages count for little unless
// the query names the operation ("list webhooks").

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

/**
 * data-pagefind-weight for a page's body. Undefined keeps Pagefind's default
 * (1) so the heading weights below stand out; an operation page's body is
 * a method, a path and a sentence of description.
 */
export function bodyWeight(pathname) {
  return isOperationPage(pathname) ? "0.05" : undefined;
}

/** Guide section headings, by level. Pagefind's own are h2 6, h3 5, h4 4. */
export const HEADING_WEIGHTS = { 2: "10", 3: "9", 4: "8" };

/**
 * Adds data-pagefind-weight to the h2-h4 headings of a guide's rendered
 * body. Operation pages are left alone.
 */
export function weightHeadings(html, pathname) {
  if (isOperationPage(pathname)) return html;
  return html.replace(/<h([234])(?=[\s>])/g, (tag, level) => `${tag} data-pagefind-weight="${HEADING_WEIGHTS[level]}"`);
}

/**
 * Pagefind ranking (Starlight's defaults except pageLength, which Starlight
 * sets to 0.1). A higher pageLength stops a long page that mentions a word
 * once from outranking the shorter section that is about it.
 */
export const SEARCH_RANKING = {
  pageLength: 0.75,
  termFrequency: 0.1,
  termSaturation: 2,
  termSimilarity: 9,
  diacriticSimilarity: 0.8,
  // Pagefind also searches each page's title field. On a guide the title is
  // the h1 inside the body and keeps its heading weight there, so the field
  // adds little; on an operation page it was most of the score.
  metaWeights: { title: 0.2 },
};
