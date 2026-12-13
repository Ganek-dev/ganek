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

import { isApiListPage } from "./api-overview.mjs";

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
 * a method, a path and a sentence of description. The overview and tag pages
 * list every operation summary under one heading, so any word an operation
 * names ("custom domain", "health") piled up there and beat the guide that
 * explains it; they count for less.
 */
export function bodyWeight(pathname) {
  if (isOperationPage(pathname)) return "0.05";
  if (isApiListPage(pathname)) return "0.2";
  return undefined;
}

/**
 * A guide table's column header names what every row is about (the "Scope"
 * column of the API keys table), so it counts above body text.
 */
export const TABLE_HEADER_WEIGHT = "3";

/** Guide section headings, by level. Pagefind's own are h2 6, h3 5, h4 4. */
export const HEADING_WEIGHTS = { 2: "10", 3: "9", 4: "8" };

/**
 * Adds data-pagefind-weight to the h2-h4 headings and the table header
 * cells of a guide's rendered body. Operation pages are left alone.
 */
export function weightHeadings(html, pathname) {
  if (isOperationPage(pathname)) return html;
  return html
    .replace(/<h([234])(?=[\s>])/g, (tag, level) => `${tag} data-pagefind-weight="${HEADING_WEIGHTS[level]}"`)
    .replace(/<th(?=[\s>])/g, `<th data-pagefind-weight="${TABLE_HEADER_WEIGHT}"`);
}

/**
 * A badge inside a heading (the API overview's release label, "main after
 * v0.6.0") is a label, not part of the section name: Pagefind leaves it out,
 * so no search result is titled with it.
 */
export function ignoreHeadingBadges(html) {
  return html.replace(/(<h[1-6][^>]*>(?:(?!<\/h[1-6]>)[\s\S])*?)<span class="sl-badge/g, '$1<span data-pagefind-ignore class="sl-badge');
}

/** data-pagefind-weight for a setting's name cell on the configuration page. */
export const SETTING_NAME_WEIGHT = "6";

/**
 * On the configuration page each table row is one setting and its first cell
 * is the setting's name (`GANEK_SECRET_KEY`): that cell is where the setting
 * is defined, so it weighs like a heading and "secret key" or "oidc" lands
 * here before a guide that mentions the word in passing.
 */
export function weightSettingNames(html, pathname) {
  if (pathname !== "/configuration/" && pathname !== "/configuration") return html;
  return html.replace(/<tr>(\s*)<td><code/g, `<tr>$1<td data-pagefind-weight="${SETTING_NAME_WEIGHT}"><code`);
}

/**
 * Search keywords for a guide whose words alone do not carry a topic it owns
 * (Pagefind's "keywords" meta field, weighted in SEARCH_RANKING). A generated
 * operation page is a few words long, so it wins any word it shares with a
 * long guide: "health" belongs to the quickstart's "Check it" section, which
 * says "healthy", not to the Health check operation. Use sparingly: a word
 * here must be what the page is about. No commas inside a value (Pagefind
 * splits meta on them).
 */
export const PAGE_KEYWORDS = {
  "/quickstart/": "health check",
};

/** The data-pagefind-meta value for a page's keywords, or undefined. */
export function keywordsMeta(pathname) {
  const path = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const keywords = PAGE_KEYWORDS[path];
  return keywords ? `keywords:${keywords}` : undefined;
}

/**
 * Pagefind ranking (Starlight's defaults except pageLength, which Starlight
 * sets to 0.1). A higher pageLength stops a long page that mentions a word
 * once from outranking the shorter section that is about it.
 */
/** metaWeights for PAGE_KEYWORDS: Pagefind's default field weight. */
export const KEYWORDS_WEIGHT = 1;

export const SEARCH_RANKING = {
  pageLength: 0.75,
  termFrequency: 0.1,
  termSaturation: 2,
  termSimilarity: 9,
  diacriticSimilarity: 0.8,
  // Pagefind also searches each page's title field. On a guide the title is
  // the h1 inside the body and keeps its heading weight there, so the field
  // adds little; on an operation page it was most of the score.
  metaWeights: { title: 0.2, keywords: KEYWORDS_WEIGHT },
};
