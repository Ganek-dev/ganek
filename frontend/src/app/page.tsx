import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { BusyScreen, busyMetadata } from "@/components/BusyScreen";
import {
  CareersFooter,
  CompanyHero,
  HowWeHireStrip,
  themeStyle,
} from "@/components/careers";
import { JobList } from "@/components/careers-list";
import { DemoBanner } from "@/components/DemoBanner";
import { canonicalMetadata } from "@/lib/careers";
import { parseCareersFilters } from "@/lib/careers-filters";
import {
  demoRobots,
  fetchInstanceInfo,
  knownCompany,
  orBusy,
  publicApi,
} from "@/lib/public-api";
import { resolveSource, sourceSuffix, websiteHostOf } from "@/lib/source";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The flagship self-host careers page must carry the company's identity,
 * not the generic Ganek title (M5.7 H5 item 16). */
async function pageMetadata(): Promise<Metadata> {
  const { mode, demo } = await fetchInstanceInfo();
  if (mode === "multi") return {};
  const page = await publicApi.singleCompanyPage();
  if (page === null) return {};
  return {
    title: `${page.company.name} - Careers`,
    description:
      page.company.description || `Open positions at ${page.company.name}`,
    ...canonicalMetadata(page.company),
    ...demoRobots(demo),
  };
}

async function HomeBody({ searchParams }: Props) {
  const { mode, demo } = await fetchInstanceInfo();
  if (mode === "multi") redirect("/admin");

  const page = await publicApi.singleCompanyPage();
  if (page === null) redirect("/setup");
  const [query, requestHeaders] = await Promise.all([searchParams, headers()]);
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
          hrefPrefix="/jobs"
          hrefSuffix={sourceSuffix(source)}
          initialFilters={parseCareersFilters(query)}
          company={page.company}
        />
        <CareersFooter
          privacyHref="/privacy"
          poweredBy={page.company.powered_by}
        />
      </section>
    </main>
  );
}

/** A busy backend (429 or 5xx) renders the calm busy state, not the error
 * frame; the middleware already answered 503 with Retry-After. */
export async function generateMetadata(): Promise<Metadata> {
  return orBusy(
    () => pageMetadata(),
    () => busyMetadata(knownCompany()),
  );
}

export default async function Home(props: Props) {
  return orBusy(
    () => HomeBody(props),
    () => <BusyScreen company={knownCompany()} />,
  );
}
