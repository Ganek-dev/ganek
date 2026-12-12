// Runs after the other route middleware (starlight-openapi fills in the API
// reference group in its own middleware), then splits the sidebar into the
// guides and the API reference topics. The logic is in src/lib/sidebar-topics.mjs.
// The API overview is titled "API reference" instead of the plugin's
// "Overview" (src/lib/api-overview.mjs).
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { API_OVERVIEW_TITLE, isApiOverview, retitleRoute } from "./lib/api-overview.mjs";
import { sidebarForPage } from "./lib/sidebar-topics.mjs";

export const onRequest = defineRouteMiddleware(async (context, next) => {
  await next();
  const route = context.locals.starlightRoute;
  route.sidebar = sidebarForPage(context.url.pathname, route.sidebar);
  if (isApiOverview(context.url.pathname)) retitleRoute(route, API_OVERVIEW_TITLE);
});
