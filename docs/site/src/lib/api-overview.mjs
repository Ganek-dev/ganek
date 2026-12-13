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

// ---------------------------------------------------------------------------
// Tag index, tag page titles and pagination inside a tag.
//
// /api/ used to list all 200+ operations as stacked cards (300 KB of HTML).
// It now lists the tags (name, one line, operation count) and the sidebar
// keeps every operation. A tag page is titled "<tag> API" instead of the
// plugin's "Overview", and Previous/Next on tag and operation pages never
// leave the tag.

/** True for a tag page (/api/operations/tags/<tag>/). */
export function isApiTagPage(pathname) {
  return pathname.startsWith("/api/operations/tags/");
}

/** True for a generated operation page. */
export function isApiOperationPage(pathname) {
  return pathname.startsWith("/api/operations/") && !isApiTagPage(pathname);
}

function withSlash(pathname) {
  return pathname.endsWith("/") ? pathname : `${pathname}/`;
}

function links(entries) {
  return entries.flatMap((entry) => (entry.type === "group" ? links(entry.entries) : [entry]));
}

/**
 * The API reference tags as the sidebar lists them: every group whose first
 * link is a tag page. `links` is the tag page followed by its operations.
 */
export function tagGroupsFromSidebar(sidebar) {
  const tags = [];
  const walk = (entries) => {
    for (const entry of entries) {
      if (entry.type !== "group") continue;
      const all = links(entry.entries);
      if (all.length > 0 && isApiTagPage(all[0].href)) {
        tags.push({ name: entry.label, href: all[0].href, links: all });
      } else {
        walk(entry.entries);
      }
    }
  };
  walk(sidebar);
  return tags;
}

/** The tag a page belongs to: its own tag page or the tag listing it. */
export function tagForPage(pathname, sidebar) {
  const href = withSlash(pathname);
  return tagGroupsFromSidebar(sidebar).find((tag) => tag.links.some((link) => link.href === href));
}

/** The H1 and <title> of a tag page: "Webhooks API". */
export function tagPageTitle(tagName) {
  return `${tagName} API`;
}

const asPaginationLink = (link) => (link ? { ...link, isCurrent: false, attrs: {} } : undefined);

/**
 * Previous/Next inside one tag: the tag page first, then its operations in
 * sidebar order. The tag page has no Previous and the last operation no
 * Next, so the links never cross into another tag. Undefined when the page
 * is not in a tag.
 */
export function paginationInTag(pathname, sidebar) {
  const tag = tagForPage(pathname, sidebar);
  if (!tag) return undefined;
  const href = withSlash(pathname);
  const index = tag.links.findIndex((link) => link.href === href);
  return {
    prev: asPaginationLink(tag.links[index - 1]),
    next: asPaginationLink(tag.links[index + 1]),
  };
}

/** One line of the /api/ tag index per tag: name, description, count. */
export function tagIndexHtml(tags, descriptions) {
  const rows = tags.map((tag) => {
    const count = tag.links.length - 1;
    const description = descriptions.get(tag.name);
    return (
      `<li><a href="${escapeHtml(tag.href)}"><span class="ganek-api-tag-name">${escapeHtml(tag.name)}</span>` +
      `<span class="ganek-api-tag-count">${count} ${count === 1 ? "operation" : "operations"}</span></a>` +
      (description ? `<p>${escapeHtml(description)}</p>` : "") +
      `</li>`
    );
  });
  return `<ul class="ganek-api-tags not-content">${rows.join("")}</ul>`;
}

/** Tag name -> description, from the OpenAPI document's `tags`. */
export function tagDescriptions(document) {
  return new Map((document.tags ?? []).map((tag) => [tag.name, tag.description ?? ""]));
}

/**
 * The end of the element that starts at `start` (an opening `<div` tag),
 * counting nested divs; -1 when it does not close.
 */
function divEnd(html, start) {
  const tag = /<\/?div\b[^>]*>/g;
  tag.lastIndex = start;
  let depth = 0;
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    depth += match[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return tag.lastIndex;
  }
  return -1;
}

/** Removes the div that starts at `start`, with everything inside it. */
function removeDivAt(html, start) {
  const end = divEnd(html, start);
  return end === -1 ? html : html.slice(0, start) + html.slice(end);
}

/**
 * Replaces the overview's operation list (the plugin's "Operations" block)
 * with its own "Operations" heading followed by `replacement`. Unchanged
 * when the block is not there.
 */
export function replaceOperationList(html, replacement) {
  const start = html.indexOf('<div class="sl-openapi-overview-navigation"');
  if (start === -1) return html;
  const end = divEnd(html, start);
  if (end === -1) return html;
  const block = html.slice(start, end);
  const headingStart = block.indexOf('<div class="sl-heading-wrapper');
  const headingEnd = headingStart === -1 ? -1 : divEnd(block, headingStart);
  const heading = headingEnd === -1 ? "" : block.slice(headingStart, headingEnd);
  return html.slice(0, start) + heading + replacement + html.slice(end);
}

/**
 * Removes the plugin's H2 that repeats the page title (id="overview": the
 * API title with its version badge on /api/, the tag name on a tag page)
 * together with its anchor link.
 */
export function removeOverviewHeading(html) {
  const heading = html.search(/<h2\b[^>]*\bid="overview"/);
  if (heading === -1) return html;
  const wrapper = html.lastIndexOf('<div class="sl-heading-wrapper', heading);
  return wrapper === -1 ? html : removeDivAt(html, wrapper);
}

/** The overview's Information box (only the OpenAPI version, hidden). */
export function removeOverviewMeta(html) {
  const start = html.indexOf('<div class="sl-openapi-overview-meta"');
  return start === -1 ? html : removeDivAt(html, start);
}

/** The table of contents without the removed "overview" heading. */
export function tocWithoutOverview(toc) {
  if (!toc) return toc;
  return { ...toc, items: toc.items.filter((item) => item.slug !== "overview") };
}
