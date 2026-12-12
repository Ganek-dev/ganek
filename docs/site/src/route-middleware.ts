// Runs after the other route middleware (starlight-openapi fills in the API
// reference group in its own middleware), then splits the sidebar into the
// guides and the API reference topics. The logic is in src/lib/sidebar-topics.mjs.
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { sidebarForPage } from "./lib/sidebar-topics.mjs";

export const onRequest = defineRouteMiddleware(async (context, next) => {
  await next();
  const route = context.locals.starlightRoute;
  route.sidebar = sidebarForPage(context.url.pathname, route.sidebar);
});
