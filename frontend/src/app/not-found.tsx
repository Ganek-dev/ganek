import type { Metadata } from "next";
import { cookies } from "next/headers";

import { NotFoundScreen } from "@/components/NotFoundScreen";
import { fetchInstanceInfo, publicApi } from "@/lib/public-api";

/** In single mode the instance is one company's careers site: the tab
 * names that company instead of Ganek. */
export async function generateMetadata(): Promise<Metadata> {
  const { mode } = await fetchInstanceInfo();
  const page = mode === "single" ? await publicApi.singleCompanyPage() : null;
  return page ? { title: `Page not found - ${page.company.name}` } : {};
}

/** Global 404: unknown path, or a page with no company to theme with.
 * On a multi-tenant instance `/` is the recruiter app (it redirects to
 * /admin), so the homepage link is only offered to a signed-in recruiter:
 * a candidate with a mistyped link never lands on recruiter sign-in. In
 * single mode `/` is the careers page: the page wears the company's colours
 * and the link names the company, for everyone. */
export default async function NotFound() {
  const [{ mode }, jar] = await Promise.all([fetchInstanceInfo(), cookies()]);
  if (mode === "single") {
    const page = await publicApi.singleCompanyPage();
    return (
      <NotFoundScreen
        title="Page not found"
        body="There's nothing at this address. Check the link you followed for typos."
        home={{
          href: "/",
          label: page ? `See open positions at ${page.company.name}` : "See open positions",
        }}
        company={page?.company ?? null}
      />
    );
  }
  const home = jar.has("ganek_session") ? { href: "/", label: "Go to the homepage" } : null;
  return (
    <NotFoundScreen
      title="Page not found"
      body="There's nothing at this address. Check the link you followed for typos."
      home={home}
    />
  );
}
