// The API reference overview (/api/) and tag pages (/api/operations/tags/*/).
// starlight-openapi lists each operation there as METHOD /path only; these
// helpers give every row the operation's summary as readable text and title
// the overview page "API reference" instead of the plugin's "Overview".
//
// Used by src/components/MarkdownContent.astro (summaries) and
// src/route-middleware.ts (title).

/** The H1 and <title> of /api/. */
export const API_OVERVIEW_TITLE = "API reference";

/** True for the API reference overview page. */
export function isApiOverview(pathname) {
  return pathname === "/api" || pathname === "/api/";
}

/** True for a page that lists operations: the overview or a tag page. */
export function isApiListPage(pathname) {
  return isApiOverview(pathname) || pathname.startsWith("/api/operations/tags/");
}

/**
 * href -> operation summary, read from the API reference sidebar, where
 * starlight-openapi labels each operation link with its summary.
 */
export function summariesFromSidebar(sidebar) {
  const summaries = new Map();
  const walk = (entries) => {
    for (const entry of entries) {
      if (entry.type === "group") walk(entry.entries);
      else if (entry.href.startsWith("/api/operations/") && !entry.href.startsWith("/api/operations/tags/")) {
        summaries.set(entry.href, entry.label);
      }
    }
  };
  walk(sidebar);
  return summaries;
}

function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const ROW_LINK =
  /(<span class="sl-openapi-overview-navigation-link-content"[^>]*>\s*<a href="([^"]+)"[^>]*>)/g;

/**
 * Puts the operation summary at the start of each overview row's link, so
 * the row reads "List jobs" over "/api/v1/jobs" and the link's accessible
 * name carries both. Rows without a known summary are left as they are.
 */
export function addOperationSummaries(html, summaries) {
  return html.replace(ROW_LINK, (open, _whole, href) => {
    const summary = summaries.get(href);
    if (!summary) return open;
    return `${open}<span class="ganek-api-summary">${escapeHtml(summary)}</span> `;
  });
}

/**
 * Retitles a Starlight route (entry title, <title> and og:title) in place.
 * The head is built before route middleware runs, so it is updated too.
 */
export function retitleRoute(route, title) {
  const old = route.entry.data.title;
  route.entry.data.title = title;
  for (const entry of route.head) {
    if (entry.tag === "title" && typeof entry.content === "string" && entry.content.startsWith(old)) {
      entry.content = title + entry.content.slice(old.length);
    }
    if (entry.tag === "meta" && entry.attrs?.property === "og:title" && entry.attrs.content === old) {
      entry.attrs.content = title;
    }
  }
}
