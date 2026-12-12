// The docs sidebar in two topics: the hand-written guides and the generated
// API reference (starlight-openapi, 200+ operation pages). Used by the route
// middleware in src/route-middleware.ts after starlight-openapi has filled in
// its sidebar group.
//
// - On a guide page the API reference group becomes one link to its overview,
//   so a guide does not carry every operation link (page weight, phone menu
//   length, keyboard tabs before the content).
// - On an /api/ page the guide groups stay but start collapsed, and the API
//   reference keeps its full list.

/** The top-level sidebar group label of the API reference (astro.config.mjs). */
export const API_GROUP_LABEL = "API reference";

/** True for a page of the generated API reference. */
export function isApiPage(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function firstLink(entries) {
  for (const entry of entries) {
    if (entry.type === "link") return entry;
    const nested = firstLink(entry.entries);
    if (nested) return nested;
  }
  return undefined;
}

/**
 * The sidebar for one page. `sidebar` is Starlight's route sidebar (groups
 * and links); the result is a new array, the input is not changed.
 */
export function sidebarForPage(pathname, sidebar) {
  const api = isApiPage(pathname);
  return sidebar.map((entry) => {
    if (entry.type !== "group") return entry;
    if (entry.label === API_GROUP_LABEL) {
      if (api) return entry;
      const overview = firstLink(entry.entries);
      if (!overview) return entry;
      return { ...overview, label: API_GROUP_LABEL, isCurrent: false };
    }
    return api ? { ...entry, collapsed: true } : entry;
  });
}
