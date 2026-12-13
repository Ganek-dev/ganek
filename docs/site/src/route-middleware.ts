// Runs after the other route middleware (starlight-openapi fills in the API
// reference group in its own middleware), then splits the sidebar into the
// guides and the API reference topics. The logic is in src/lib/sidebar-topics.mjs.
// The API overview is titled "API reference" and each tag page "<tag> API"
// instead of the plugin's "Overview"; Previous/Next on tag and operation
// pages stay inside the tag (src/lib/api-overview.mjs).
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import {
  API_OVERVIEW_TITLE,
  isApiOverview,
  isApiTagPage,
  paginationInTag,
  retitleRoute,
  tagForPage,
  tagPageTitle,
  tocWithoutOverview,
} from "./lib/api-overview.mjs";
import { sidebarForPage } from "./lib/sidebar-topics.mjs";

export const onRequest = defineRouteMiddleware(async (context, next) => {
  await next();
  const route = context.locals.starlightRoute;
  const { pathname } = context.url;
  route.sidebar = sidebarForPage(pathname, route.sidebar);
  if (isApiOverview(pathname)) {
    retitleRoute(route, API_OVERVIEW_TITLE);
    route.toc = tocWithoutOverview(route.toc);
  }
  if (isApiTagPage(pathname)) {
    const tag = tagForPage(pathname, route.sidebar);
    if (tag) retitleRoute(route, tagPageTitle(tag.name));
    route.toc = tocWithoutOverview(route.toc);
  }
  const pagination = paginationInTag(pathname, route.sidebar);
  if (pagination) route.pagination = pagination;
});
