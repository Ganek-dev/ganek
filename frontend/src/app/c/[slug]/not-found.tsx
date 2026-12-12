import type { Metadata } from "next";

import { NotFoundScreen } from "@/components/NotFoundScreen";
import { fetchInstanceInfo, publicApi } from "@/lib/public-api";

/** The tab title of every 404 under /c/{slug}. A 404 response (set by the
 * middleware) makes Next resolve metadata from this file instead of the
 * page, so the closed-job page's own "Role no longer open" title never
 * reached the tab: a live company here means its job is gone. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = await publicApi.companyPage(slug);
  return {
    title: page ? `Role no longer open - ${page.company.name}` : "Careers page not found",
    robots: { index: false, follow: false },
  };
}

/** Unknown company under /c/{slug} (careers page, job, privacy notice):
 * candidate copy, and no way to the recruiter app. Only a single-company
 * instance has a careers page at `/` to send the candidate to, and the
 * link names that company so the candidate knows where it leads. */
export default async function CareersNotFound() {
  const { mode } = await fetchInstanceInfo();
  if (mode === "single") {
    const page = await publicApi.singleCompanyPage();
    return (
      <NotFoundScreen
        title="Careers page not found"
        body="This careers page doesn't exist or has moved. Check the link in the job ad."
        home={{
          href: "/",
          label: page ? `See open positions at ${page.company.name}` : "See open positions",
        }}
        company={page?.company ?? null}
      />
    );
  }
  return (
    <NotFoundScreen
      title="Careers page not found"
      body="This careers page doesn't exist or has moved. Open the link in the email from the company, or search the company's own site."
      home={null}
    />
  );
}
