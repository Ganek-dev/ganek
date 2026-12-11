import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";

import { BusyScreen, busyMetadata } from "@/components/BusyScreen";
import { ApplyCta, HeroApplyCta, StickyApplyBar } from "@/components/ApplyCta";
import { ApplyForm } from "@/components/ApplyForm";
import {
  ApplyNote,
  HowWeHire,
  JobGone,
  JobHero,
  JobPosting,
} from "@/components/JobPosting";
import { themeStyle } from "@/components/careers";
import { DemoBanner } from "@/components/DemoBanner";
import { PreviewBar } from "@/components/PreviewBar";
import { applyEffort, applyMinutes } from "@/lib/apply-duration";
import { canonicalMetadata } from "@/lib/careers";
import { jobMetaDescription } from "@/lib/job-meta";
import {
  demoRobots,
  fetchInstanceInfo,
  knownCompany,
  orBusy,
  publicApi,
  resolveJobView,
} from "@/lib/public-api";
import { resolveSource, websiteHostOf } from "@/lib/source";
import { isPrefetch, shouldCountView, viewHeaders } from "@/lib/views";

interface Props {
  params: Promise<{ slug: string; jobSlug: string }>;
  searchParams: Promise<{
    preview?: string;
    src?: string | string[];
    utm_source?: string | string[];
  }>;
}

const NOINDEX = { robots: { index: false, follow: false } } as const;

async function pageMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const [{ slug, jobSlug }, { preview }] = await Promise.all([
    params,
    searchParams,
  ]);
  const [page, { job, previewing }, { demo }] = await Promise.all([
    publicApi.companyPage(slug),
    resolveJobView(
      (token) => publicApi.companyJob(slug, jobSlug, token),
      preview,
    ),
    fetchInstanceInfo(),
  ]);
  if (!page) return {};
  // job gone, company still live: the tab names the company, not the platform
  if (!job) return { title: `Role no longer open - ${page.company.name}` };
  return {
    title: `${job.title} - ${page.company.name}`,
    // share cards and search snippets describe the role, not the platform
    description: jobMetaDescription(job, page.company),
    // a preview is noindex and has no public URL yet
    ...(previewing
      ? NOINDEX
      : { ...canonicalMetadata(page.company, job.slug), ...demoRobots(demo) }),
  };
}

async function CompanyJobPageBody({ params, searchParams }: Props) {
  const [{ slug, jobSlug }, query, requestHeaders, cookieStore] =
    await Promise.all([params, searchParams, headers(), cookies()]);
  const { preview } = query;
  // the company first: the source bucket needs its website host
  const page = await publicApi.companyPage(slug);
  if (!page) notFound();

  // where this visit came from (spec 5.4): src > utm_source > Referer > direct
  const source = resolveSource({
    src: query.src,
    utm_source: query.utm_source,
    referer: requestHeaders.get("referer"),
    websiteHost: websiteHostOf(page.company.website),
  });
  // spec 5.5: only the page render counts a view, and only for a person
  // who is not the signed-in recruiter, not previewing, not prefetching
  const view = shouldCountView({
    userAgent: requestHeaders.get("user-agent"),
    hasSession: cookieStore.has("ganek_session"),
    preview,
    prefetch: isPrefetch(requestHeaders),
  })
    ? viewHeaders(source)
    : undefined;
  const [{ job, previewing }, { demo, cvMaxSizeMb }] = await Promise.all([
    resolveJobView(
      (token) => publicApi.companyJob(slug, jobSlug, token, view),
      preview,
    ),
    fetchInstanceInfo(),
  ]);
  if (!job) {
    // screen 27a: job gone, company still live - themed, with a way back
    return (
      <main className="candidate-focus" style={themeStyle(page.company)}>
        <JobGone
          company={page.company}
          jobsHref={`/c/${slug}`}
          jobCount={page.jobs.length}
        />
      </main>
    );
  }

  const applyShape = { demo, screeningQuestions: job.screening_questions };
  return (
    <main
      className="candidate-focus min-h-screen bg-surface text-foreground"
      style={themeStyle(page.company)}
    >
      {previewing ? <PreviewBar /> : demo ? <DemoBanner tone="brand" /> : null}
      <JobHero
        company={page.company}
        job={job}
        backHref={`/c/${slug}`}
        cta={
          previewing ? null : <HeroApplyCta effort={applyEffort(applyShape)} />
        }
      />
      {/* phones: bottom padding keeps the last line clear of the sticky bar */}
      <div
        className={`mx-auto max-w-[720px] px-5 pt-7 sm:px-6 sm:pt-9 sm:pb-14 ${
          previewing ? "pb-10" : "pb-24"
        }`}
      >
        <JobPosting
          company={page.company}
          job={job}
          jsonLd={!demo && !previewing}
        />
        <HowWeHire
          demo={demo}
          screeningQuestions={job.screening_questions}
          assessment={job}
        />
        {previewing ? (
          <p className="mt-6 flex h-[46px] w-full items-center justify-center rounded-md border border-edge font-mono text-[12.5px] text-g500">
            Applications open when the job is published.
          </p>
        ) : (
          <>
            <ApplyCta />
            <ApplyNote poweredBy={page.company.powered_by} />
            <section id="apply" className="mt-12 scroll-mt-8">
              <ApplyForm
                apiBasePath={`/api/v1/public/companies/${slug}/jobs/${job.slug}`}
                jobTitle={job.title}
                screeningQuestions={job.screening_questions}
                companyName={page.company.name}
                demo={demo}
                privacyHref={`/c/${slug}/privacy`}
                cvMaxSizeMb={cvMaxSizeMb}
                source={source}
              />
            </section>
          </>
        )}
      </div>
      {previewing ? null : (
        <StickyApplyBar minutes={applyMinutes(applyShape)} />
      )}
    </main>
  );
}

/** A busy backend (429 or 5xx) renders the calm busy state, not the error
 * frame; the middleware already answered 503 with Retry-After. */
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { slug } = await props.params;
  return orBusy(
    () => pageMetadata(props),
    () => busyMetadata(knownCompany(slug)),
  );
}

export default async function CompanyJobPage(props: Props) {
  const { slug } = await props.params;
  return orBusy(
    () => CompanyJobPageBody(props),
    () => <BusyScreen company={knownCompany(slug)} />,
  );
}
