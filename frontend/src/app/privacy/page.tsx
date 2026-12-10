import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PrivacyNotice } from "@/components/privacy-notice";
import { publicApi } from "@/lib/public-api";

/** The tab names the company, like /c/[slug]/privacy. */
export async function generateMetadata(): Promise<Metadata> {
  const notice = await publicApi.singlePrivacy();
  return {
    title: notice ? `Privacy notice - ${notice.company_name}` : "Privacy notice",
    robots: { index: false },
  };
}

/** Single-mode twin of /c/[slug]/privacy - the instance's one company.
 * The backend 404s this route on multi-tenant instances. */
export default async function PrivacyPage() {
  const notice = await publicApi.singlePrivacy();
  if (!notice) notFound();
  return <PrivacyNotice notice={notice} backHref="/" />;
}
