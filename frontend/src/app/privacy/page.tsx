import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BusyScreen, busyMetadata } from "@/components/BusyScreen";
import { PrivacyNotice } from "@/components/privacy-notice";
import { knownCompany, orBusy, publicApi } from "@/lib/public-api";

/** The tab names the company, like /c/[slug]/privacy. */
async function pageMetadata(): Promise<Metadata> {
  const notice = await publicApi.singlePrivacy();
  return {
    title: notice
      ? `Privacy notice - ${notice.company_name}`
      : "Privacy notice",
    robots: { index: false },
  };
}

/** Single-mode twin of /c/[slug]/privacy - the instance's one company.
 * The backend 404s this route on multi-tenant instances. */
async function PrivacyPageBody() {
  const notice = await publicApi.singlePrivacy();
  if (!notice) notFound();
  return <PrivacyNotice
      notice={notice}
      backHref="/"
      linksPath="/api/v1/public/company/privacy/links"
    />;
}

/** A busy backend (429 or 5xx) renders the calm busy state, not the error
 * frame; the middleware already answered 503 with Retry-After. */
export async function generateMetadata(): Promise<Metadata> {
  return orBusy(
    () => pageMetadata(),
    () => busyMetadata(knownCompany()),
  );
}

export default async function PrivacyPage() {
  return orBusy(
    () => PrivacyPageBody(),
    () => <BusyScreen company={knownCompany()} />,
  );
}
