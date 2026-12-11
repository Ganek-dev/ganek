import type { Metadata } from "next";

import { themeStyle } from "@/components/careers";
import { Wordmark } from "@/components/Wordmark";
import type { PublicCompany } from "@/lib/public-api";

export const BUSY_TITLE = "Busy right now";
export const BUSY_BODY =
  "Too many people are looking at once. Try again in a minute.";

/** Tab title for a careers page the backend was too busy to answer:
 * never empty, and the company's name when it is known. */
export function busyMetadata(company: PublicCompany | null): Metadata {
  return {
    title: company ? `${BUSY_TITLE} - ${company.name}` : BUSY_TITLE,
    robots: { index: false, follow: false },
  };
}

/** A careers page whose backend answered 429 or 5xx (the middleware sets
 * the 503 and Retry-After): a calm "try again" instead of the generic error
 * frame. Themed with the company's header when the company is known from
 * an earlier render; the ganek frame otherwise. */
export function BusyScreen({ company }: { company: PublicCompany | null }) {
  const body = (
    <div className="max-w-[380px] text-center" role="status">
      <h1 className="font-heading text-[25px] leading-[1.2] font-semibold">
        {BUSY_TITLE}
      </h1>
      <p className="mt-2.5 text-[14.5px] leading-[22px] text-g600 [text-wrap:pretty]">
        {BUSY_BODY}
      </p>
      {/* an empty href is this very page (query kept, custom domains too):
          a full reload asks the backend again */}
      <a
        href=""
        className="mt-[22px] inline-flex h-11 items-center rounded-md border-[1.5px] border-edge px-[18px] text-[13.5px] font-semibold hover:border-accent hover:text-accent-text"
      >
        Try again
      </a>
    </div>
  );
  if (!company) {
    return (
      <main className="candidate-focus flex min-h-screen flex-col items-center justify-center gap-5 bg-background px-6 text-foreground">
        <Wordmark className="text-[20px]" />
        {body}
      </main>
    );
  }
  return (
    <main
      className="candidate-focus flex min-h-screen flex-col bg-surface text-foreground"
      style={themeStyle(company)}
    >
      <div className="border-b border-edge">
        <div className="mx-auto flex h-[60px] max-w-[720px] items-center gap-2.5 px-5 sm:px-6">
          {company.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote host unknown at build time
            <img
              src={company.logo_url}
              alt=""
              className="h-6 w-6 rounded-sm bg-white object-contain"
            />
          ) : (
            <div
              aria-hidden
              className="flex h-6 w-6 items-center justify-center rounded-sm bg-brand font-heading text-[13px] font-bold text-brand-foreground"
            >
              {company.name.charAt(0).toUpperCase()}
            </div>
          )}
          <span className="font-heading text-[16px] font-semibold">
            {company.name}
          </span>
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center px-6 py-16">
        {body}
      </div>
    </main>
  );
}
