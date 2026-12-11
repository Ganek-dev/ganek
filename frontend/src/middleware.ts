import { NextResponse, type NextRequest } from "next/server";

import { forwardedClientHeaders } from "@/lib/client-address";
import { publicBaseUrl } from "@/lib/site";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

/** Seconds a busy careers page asks crawlers and clients to wait. The
 * public limit is a one-minute window, so a minute covers it. */
export const BUSY_RETRY_AFTER_SECONDS = 60;

/** Headers for a middleware backend lookup: JSON, plus the visitor's
 * address so the backend's per-client limit sees the visitor, not this
 * container. */
function lookupHeaders(request: NextRequest): Record<string, string> {
  return {
    Accept: "application/json",
    ...forwardedClientHeaders(request.headers),
  };
}

/** Public candidate pages: the backend lookup that decides a real 404.
 * `/jobs/<job>` (single mode) and `/c/<company>/jobs/<job>` (multi mode)
 * ask for the job; `/c/<company>` and `/c/<company>/privacy` ask for the
 * company (an unknown company slug was a soft 404 before).
 * Returns null for any other path. */
export function statusLookupPath(pathname: string): string | null {
  const single = /^\/jobs\/([^/]+)\/?$/.exec(pathname);
  if (single) return `/api/v1/public/company/jobs/${single[1]}`;
  const multi = /^\/c\/([^/]+)\/jobs\/([^/]+)\/?$/.exec(pathname);
  if (multi) return `/api/v1/public/companies/${multi[1]}/jobs/${multi[2]}`;
  const company = /^\/c\/([^/]+)(?:\/privacy)?\/?$/.exec(pathname);
  if (company) return `/api/v1/public/companies/${company[1]}`;
  return null;
}

/** Unknown or closed job, or unknown company: the page still renders its
 * themed "job gone" or not-found screen, but with a real 404 status. The root loading.tsx
 * makes every page stream, and a streamed response is already a 200 by the
 * time the page could call notFound(), so the status has to be decided here,
 * before rendering (soft 404s are bad for crawlers and Google Jobs). Preview
 * links skip the check (the token lookup belongs to the page, and previews
 * are noindex anyway). A busy backend (429 or 5xx) answers 503 with
 * Retry-After, and the page renders its busy state; an unreachable backend
 * fails open: the page renders as before. The lookup never carries the view
 * headers, so it never counts a
 * view. `target` is the internal route a custom domain path was rewritten
 * to (null: the request path itself). */
async function jobStatus(
  request: NextRequest,
  lookup: string,
  target: URL | null = null,
): Promise<NextResponse> {
  const pass = () =>
    target ? NextResponse.rewrite(target) : NextResponse.next();
  if (request.nextUrl.searchParams.has("preview")) return pass();
  // client-side navigations and prefetches fetch the RSC payload: the status
  // only matters to document loads (crawlers), and a 404 there would turn a
  // soft navigation into a hard reload
  if (
    request.headers.has("rsc") ||
    request.headers.has("next-router-prefetch")
  ) {
    return pass();
  }
  try {
    const resp = await fetch(`${BACKEND_URL}${lookup}`, {
      cache: "no-store",
      headers: lookupHeaders(request),
    });
    if (resp.status === 404) {
      return NextResponse.rewrite(target ?? request.nextUrl, { status: 404 });
    }
    if (resp.status === 429 || resp.status >= 500) {
      return NextResponse.rewrite(target ?? request.nextUrl, {
        status: 503,
        headers: { "Retry-After": String(BUSY_RETRY_AFTER_SECONDS) },
      });
    }
  } catch {
    // fail open
  }
  return pass();
}

/** A Host header as the backend compares it: lowercase, no port, no
 * trailing dot. Empty for a missing header. */
export function normalizeHost(raw: string | null): string {
  if (!raw) return "";
  let host = raw.trim().toLowerCase();
  if (host.startsWith("[")) return host; // IPv6 literal, never a custom domain
  host = host.replace(/:\d+$/, "");
  return host.replace(/\.+$/, "");
}

/** Hosts that can never be a tenant's custom domain, so the middleware
 * never asks the backend about them: the instance's own host, localhost
 * and IP literals (health checks, internal calls). */
export function isInstanceHost(host: string): boolean {
  if (!host || host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  // a name without a dot is a container or LAN name, not a public domain
  if (!host.includes(".")) return true;
  let instance = "";
  try {
    instance = new URL(publicBaseUrl()).hostname
      .toLowerCase()
      .replace(/\.+$/, "");
  } catch {
    // a malformed base URL: treat no host as the instance's
  }
  return host === instance;
}

const RESOLVE_TTL_MS = 60_000;
const RESOLVE_CACHE_MAX = 1000;
/** A routed Host: the tenant it serves and that tenant's canonical careers
 * host (the verified custom domain, else the tenant subdomain). */
export type HostTenant = { slug: string; domain: string | null };

const resolveCache = new Map<
  string,
  { tenant: HostTenant | null; expires: number }
>();

const slugCache = new Map<string, { domain: string | null; expires: number }>();

/** Test hook: forget every cached Host and slug resolution. */
export function clearDomainCache(): void {
  resolveCache.clear();
  slugCache.clear();
}

/** The tenant a verified custom domain or a tenant subdomain belongs to,
 * or null. Answers (hit and miss) are cached per host for a minute so a
 * busy careers page costs one backend lookup a minute, not one per request;
 * a domain removed or downgraded stops routing within that minute. Backend
 * errors are not cached and fail open (the request is served as on the
 * instance host). */
async function hostTenant(
  request: NextRequest,
  host: string,
): Promise<HostTenant | null> {
  const now = Date.now();
  const hit = resolveCache.get(host);
  if (hit && hit.expires > now) return hit.tenant;
  let tenant: HostTenant | null;
  try {
    const resp = await fetch(
      `${BACKEND_URL}/api/v1/public/domains/resolve?host=${encodeURIComponent(host)}`,
      { cache: "no-store", headers: lookupHeaders(request) },
    );
    if (resp.status === 404) {
      tenant = null;
    } else if (resp.ok) {
      const body = (await resp.json()) as { slug?: unknown; domain?: unknown };
      const slug =
        typeof body.slug === "string" && body.slug ? body.slug : null;
      const domain =
        typeof body.domain === "string" && body.domain ? body.domain : null;
      tenant = slug === null ? null : { slug, domain };
    } else {
      return null;
    }
  } catch {
    return null;
  }
  if (resolveCache.size >= RESOLVE_CACHE_MAX) resolveCache.clear();
  resolveCache.set(host, { tenant, expires: now + RESOLVE_TTL_MS });
  return tenant;
}

/** The canonical host company `slug` serves its careers site on (verified
 * custom domain, else tenant subdomain), or null (none configured, pending,
 * plan without custom domains, single mode).
 * Cached per slug for a minute like the Host lookup; backend errors are not
 * cached and fail open (no redirect). */
async function slugCustomDomain(
  request: NextRequest,
  slug: string,
): Promise<string | null> {
  const now = Date.now();
  const hit = slugCache.get(slug);
  if (hit && hit.expires > now) return hit.domain;
  let domain: string | null;
  try {
    const resp = await fetch(
      `${BACKEND_URL}/api/v1/public/domains/by-slug/${encodeURIComponent(slug)}`,
      { cache: "no-store", headers: lookupHeaders(request) },
    );
    if (resp.status === 404) {
      domain = null;
    } else if (resp.ok) {
      const body = (await resp.json()) as { domain?: unknown };
      domain =
        typeof body.domain === "string" && body.domain ? body.domain : null;
    } else {
      return null;
    }
  } catch {
    return null;
  }
  if (slugCache.size >= RESOLVE_CACHE_MAX) slugCache.clear();
  slugCache.set(slug, { domain, expires: now + RESOLVE_TTL_MS });
  return domain;
}

/** The careers path a slug URL (`/c/{slug}`, `/c/{slug}/jobs/<job>`,
 * `/c/{slug}/privacy`) has on the tenant's custom domain, with the slug it
 * belongs to; null for any other path. The inverse of customDomainRoute. */
export function slugCanonicalPath(
  pathname: string,
): { slug: string; path: string } | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const m = /^\/c\/([^/]+)(\/privacy|\/jobs\/[^/]+)?$/.exec(path);
  if (!m) return null;
  return { slug: m[1], path: m[2] ?? "/" };
}

/** Once a tenant's custom domain is verified, its slug URLs on the
 * instance host answer a 301 to the same page on the domain (one canonical
 * URL for search engines and shared links), query kept. Only document
 * loads: previews stay on the instance host (the admin's preview token
 * page), and client-side navigations or prefetches are left alone (a
 * cross-origin redirect would break the RSC fetch). Null when the request
 * is served as is. */
async function slugRedirect(
  request: NextRequest,
  host: string,
): Promise<NextResponse | null> {
  const canonical = slugCanonicalPath(request.nextUrl.pathname);
  if (canonical === null) return null;
  if (request.nextUrl.searchParams.has("preview")) return null;
  if (request.headers.has("rsc") || request.headers.has("next-router-prefetch"))
    return null;
  const domain = await slugCustomDomain(request, canonical.slug);
  if (domain === null || domain === host) return null;
  return NextResponse.redirect(
    `https://${domain}${canonical.path}${request.nextUrl.search}`,
    301,
  );
}

/** Signed-in surfaces stay on the instance host: a custom domain only
 * serves the careers site (session cookies are never set on it). */
const ADMIN_PATH = /^\/(admin|review|login|setup)(\/|$)/;

/** Where a path on company `slug`'s custom domain is served from:
 * - `{rewrite}`: the careers route behind it (`/` -> `/c/{slug}`,
 *   `/jobs/<job>` -> `/c/{slug}/jobs/<job>`, `/privacy` -> `/c/{slug}/privacy`,
 *   `/sitemap.xml` and `/robots.txt` -> the tenant's own crawler files);
 * - `{notFound}`: another tenant's `/c/<other>` pages, which a tenant's own
 *   domain must never show;
 * - `{admin}`: a signed-in surface, sent to the instance host;
 * - `{pass}`: everything else (the tenant's own `/c/{slug}` links, the
 *   capability-token pages such as quiz and application status). */
export type CustomDomainRoute =
  { rewrite: string } | { notFound: true } | { admin: true } | { pass: true };

export function customDomainRoute(
  pathname: string,
  slug: string,
): CustomDomainRoute {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/") return { rewrite: `/c/${slug}` };
  if (path === "/privacy") return { rewrite: `/c/${slug}/privacy` };
  if (path === "/sitemap.xml") return { rewrite: `/c/${slug}/sitemap` };
  if (path === "/robots.txt") return { rewrite: `/c/${slug}/robots` };
  const job = /^\/jobs\/([^/]+)$/.exec(path);
  if (job) return { rewrite: `/c/${slug}/jobs/${job[1]}` };
  const tenant = /^\/c\/([^/]+)(\/|$)/.exec(path);
  if (tenant) return tenant[1] === slug ? { pass: true } : { notFound: true };
  if (ADMIN_PATH.test(path)) return { admin: true };
  return { pass: true };
}

/** A tenant subdomain whose company has a verified custom domain 301s its
 * careers pages (`/`, `/jobs/<job>`, `/privacy`) to the same page on that
 * domain, query kept, so there is one canonical address. Document loads
 * only, like the slug URL 301; previews stay. Null when served as is. */
export function canonicalHostRedirectUrl(
  request: NextRequest,
  host: string,
  tenant: HostTenant,
): string | null {
  if (tenant.domain === null || tenant.domain === host) return null;
  const route = customDomainRoute(request.nextUrl.pathname, tenant.slug);
  if (!("rewrite" in route)) return null;
  if (request.nextUrl.searchParams.has("preview")) return null;
  if (request.headers.has("rsc") || request.headers.has("next-router-prefetch"))
    return null;
  const path = route.rewrite.slice(`/c/${tenant.slug}`.length) || "/";
  return `https://${tenant.domain}${path}${request.nextUrl.search}`;
}

async function customDomain(
  request: NextRequest,
  slug: string,
): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const route = customDomainRoute(pathname, slug);
  if ("notFound" in route) {
    return new NextResponse("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  if ("admin" in route) {
    return NextResponse.redirect(`${publicBaseUrl()}${pathname}${search}`);
  }
  if ("pass" in route) {
    const lookup = statusLookupPath(pathname);
    return lookup !== null ? jobStatus(request, lookup) : NextResponse.next();
  }
  const target = request.nextUrl.clone();
  target.pathname = route.rewrite;
  const lookup = statusLookupPath(route.rewrite);
  return lookup !== null
    ? jobStatus(request, lookup, target)
    : NextResponse.rewrite(target);
}

/** 1. A verified custom domain or a tenant subdomain (card C1) serves its
 * tenant's careers site at the root, and its slug URLs elsewhere (and a
 * subdomain whose tenant has a custom domain) 301 to the canonical host.
 * 2. Public job and company pages get a real 404 status. 3. Admin and reviewer shell guard (M5.7 H4): no session cookie ->
 * straight to /login, before any admin JS ships. Presence-only - the
 * signature and token_version are verified by the backend on every API
 * call; this just spares logged-out visitors the skeleton-then-redirect
 * dance. */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const host = normalizeHost(request.headers.get("host"));
  if (!isInstanceHost(host)) {
    const tenant = await hostTenant(request, host);
    if (tenant !== null) {
      const canonical = canonicalHostRedirectUrl(request, host, tenant);
      if (canonical !== null) return NextResponse.redirect(canonical, 301);
      return customDomain(request, tenant.slug);
    }
  }
  const moved = await slugRedirect(request, host);
  if (moved !== null) return moved;
  const { pathname } = request.nextUrl;
  const lookup = statusLookupPath(pathname);
  if (lookup !== null) return jobStatus(request, lookup);
  if (
    /^\/(admin|review)(\/|$)/.test(pathname) &&
    !request.cookies.has("ganek_session")
  ) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/privacy",
    "/sitemap.xml",
    "/robots.txt",
    "/login",
    "/setup",
    "/admin/:path*",
    "/review/:path*",
    "/jobs/:jobSlug",
    "/c/:path*",
  ],
};
