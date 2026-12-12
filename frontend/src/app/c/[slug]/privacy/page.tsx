import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BusyScreen, busyMetadata } from "@/components/BusyScreen";
import { PrivacyNotice } from "@/components/privacy-notice";
import { knownCompany, orBusy, publicApi } from "@/lib/public-api";

interface Props {
  params: Promise<{ slug: string }>;
}

async function pageMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const notice = await publicApi.companyPrivacy(slug);
  if (!notice) return {};
  return {
    title: `Privacy notice - ${notice.company_name}`,
    robots: { index: false },
  };
}

async function CompanyPrivacyPageBody({ params }: Props) {
  const { slug } = await params;
  const notice = await publicApi.companyPrivacy(slug);
  if (!notice) notFound();
  return <PrivacyNotice
      notice={notice}
      backHref={`/c/${slug}`}
      linksPath={`/api/v1/public/companies/${slug}/privacy/links`}
    />;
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

export default async function CompanyPrivacyPage(props: Props) {
  const { slug } = await props.params;
  return orBusy(
    () => CompanyPrivacyPageBody(props),
    () => <BusyScreen company={knownCompany(slug)} />,
  );
}
