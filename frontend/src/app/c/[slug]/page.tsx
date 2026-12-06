import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { CareersFooter, CompanyHero, HowWeHireStrip, themeStyle } from "@/components/careers";
import { JobList } from "@/components/careers-list";
import { DemoBanner } from "@/components/DemoBanner";
import { canonicalMetadata } from "@/lib/careers";
import { parseCareersFilters } from "@/lib/careers-filters";
import { demoRobots, fetchInstanceInfo, publicApi } from "@/lib/public-api";
import { resolveSource, sourceSuffix, websiteHostOf } from "@/lib/source";

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [page, { demo }] = await Promise.all([publicApi.companyPage(slug), fetchInstanceInfo()]);
  if (!page) return {};
  return {
    title: `Careers at ${page.company.name}`,
    description: page.company.description || undefined,
    ...canonicalMetadata(page.company),
    ...demoRobots(demo),
  };
}

export default async function CompanyCareersPage({ params, searchParams }: Props) {
  const [{ slug }, query, requestHeaders] = await Promise.all([params, searchParams, headers()]);
  const [page, { demo }] = await Promise.all([publicApi.companyPage(slug), fetchInstanceInfo()]);
  if (!page) notFound();
  // where this visit came from; carried to the job links (spec 5.4)
  const source = resolveSource({
    src: query.src,
    utm_source: query.utm_source,
    referer: requestHeaders.get("referer"),
    websiteHost: websiteHostOf(page.company.website),
  });

  return (
    <main
      className="candidate-focus min-h-screen bg-surface text-foreground"
      style={themeStyle(page.company)}
    >
      {demo ? <DemoBanner tone="brand" /> : null}
      <CompanyHero company={page.company} jobCount={page.jobs.length} />
      <section className="mx-auto max-w-[720px] px-5 pt-[18px] pb-8 sm:px-6 sm:pt-8 sm:pb-12">
        <HowWeHireStrip jobs={page.jobs} />
        <JobList
          jobs={page.jobs}
          hrefPrefix={`/c/${slug}/jobs`}
          hrefSuffix={sourceSuffix(source)}
          initialFilters={parseCareersFilters(query)}
          company={page.company}
        />
        <CareersFooter privacyHref={`/c/${slug}/privacy`} poweredBy={page.company.powered_by} />
      </section>
    </main>
  );
}
