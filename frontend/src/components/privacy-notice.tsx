import Link from "next/link";

import { ArrowLeft, ExternalLink } from "lucide-react";

import { StatusLinksRecovery } from "@/components/status-links-recovery";
import { TOUCH_TARGET, TOUCH_TEXT_LINK } from "@/lib/touch-target";
import { brandStyle } from "@/lib/brand";
import type { PublicPrivacyNotice } from "@/lib/public-api";

/** Candidate privacy notice (M5.6 G1): the Art. 13 full layer, rendered from
 * platform truth + the company's privacy settings. Every claim here must
 * stay in sync with what the code actually does - the integrity-signal list
 * (blur/paste/resize), the no-cookies line, and the no-auto-reject guarantee
 * are audited facts, not boilerplate. */

/** When the platform notice text last changed: bump it with every change to
 * the wording below (the company's own settings do not count). */
export const NOTICE_UPDATED_ON = "2026-12-12";

function updatedOn(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function months(n: number): string {
  return n === 1 ? "1 month" : `${n} months`;
}

const h2Cls = "font-heading text-[17px] font-semibold tracking-[-0.01em]";
// max-w-prose (65ch) keeps body lines near 75 characters on wide screens.
const pCls = "mt-2 max-w-prose text-[14.5px] leading-[22px] text-g600";
const liCls = "max-w-prose text-[14.5px] leading-[22px] text-g600";
const termCls = "font-medium text-foreground";
const shortLinkCls = `font-medium text-foreground underline underline-offset-2 ${TOUCH_TEXT_LINK}`;

/** A legal citation that never wraps mid-token ("art. 6(1)(f)"). */
function Cite({ children }: { children: string }) {
  return <span className="whitespace-nowrap">{children}</span>;
}

export function PrivacyNotice({
  notice,
  backHref,
  linksPath,
}: {
  notice: PublicPrivacyNotice;
  backHref: string;
  /** API path of the company's "Lost your status link?" form */
  linksPath: string;
}) {
  const contact = notice.privacy_contact_email;
  return (
    <main
      className="candidate-focus min-h-screen bg-surface text-foreground"
      style={brandStyle(notice.brand_primary, notice.brand_radius)}
    >
      <div className="mx-auto max-w-[720px] px-5 pt-10 pb-14 sm:px-6">
        <header className="flex items-center gap-2.5">
          <Link href={backHref} className="flex min-w-0 items-center gap-2.5 rounded-md">
            {notice.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- served by the instance's own API
              <img
                src={notice.logo_url}
                alt=""
                className="h-7 w-7 rounded-md bg-white object-contain"
              />
            ) : (
              <span
                aria-hidden
                className="flex h-7 w-7 items-center justify-center rounded-md text-[13px] font-bold"
                style={{
                  background: "var(--brand-primary)",
                  color: "var(--brand-primary-foreground)",
                }}
              >
                {notice.company_name.charAt(0).toUpperCase()}
              </span>
            )}
            <span className="truncate text-sm font-semibold">{notice.company_name}</span>
          </Link>
          <nav aria-label="Breadcrumb" className="ml-auto shrink-0">
            <ol className="flex items-center gap-1.5 font-mono text-[11px] text-g500">
              <li>
                <Link href={backHref} className={`underline underline-offset-2 ${TOUCH_TEXT_LINK}`}>
                  Careers
                </Link>
              </li>
              <li aria-hidden>·</li>
              <li aria-current="page">Privacy</li>
            </ol>
          </nav>
        </header>

        <h1 className="mt-8 font-heading text-[26px] leading-[1.2] font-semibold tracking-[-0.01em]">
          How {notice.company_name} handles your application data
        </h1>
        <p className={pCls}>
          <span className={termCls}>{notice.legal_name}</span> is the data controller for
          applications made on this careers site. The site runs on Ganek, an open-source
          hiring platform.
        </p>

        <section
          aria-labelledby="in-short"
          className="mt-5 max-w-prose rounded-lg border-[1.5px] border-edge px-4 py-3.5"
        >
          <h2 id="in-short" className="text-[13px] font-semibold tracking-[0.02em] text-g500">
            In short
          </h2>
          <dl className="mt-2 space-y-2 text-[14px] leading-[21px] text-g600">
            <div>
              <dt className="inline font-medium text-foreground">Who holds your data: </dt>
              <dd className="inline">
                {notice.legal_name}.{" "}
                <a href="#who-sees" className={shortLinkCls}>
                  Who sees it
                </a>
              </dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">How long: </dt>
              <dd className="inline">
                {months(notice.retention_months)} after a decision.{" "}
                <a href="#retention" className={shortLinkCls}>
                  How long it&apos;s kept
                </a>
              </dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">A copy or deletion: </dt>
              <dd className="inline">
                ask any time.{" "}
                <a href="#rights" className={shortLinkCls}>
                  Your rights
                </a>
              </dd>
            </div>
          </dl>
        </section>

        {notice.privacy_policy_url ? (
          <a
            href={notice.privacy_policy_url}
            target="_blank"
            rel="noreferrer"
            className="mt-4 block rounded-lg border-[1.5px] border-edge px-4 py-3.5 text-[14px] font-medium hover:bg-muted-fill"
          >
            <span className="flex items-start gap-1.5">
              <span>
                {notice.company_name} also maintains its own privacy policy - read it here.
              </span>
              <ExternalLink aria-hidden className="mt-[3px] h-3.5 w-3.5 shrink-0 text-g500" />
              <span className="sr-only">(opens in a new tab)</span>
            </span>
            <span className="mt-0.5 block text-[12.5px] font-normal text-g500">
              The points below cover what happens on this careers site specifically.
            </span>
          </a>
        ) : null}

        <section className="mt-8">
          <h2 className={h2Cls}>What this site collects</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li className={liCls}>
              <span className={termCls}>Your application</span> - name, email, CV file,
              the optional links and message you choose to add, and your answers to the
              job&apos;s screening questions when the role asks some. Please don&apos;t
              include sensitive personal details (health, beliefs, and similar) in your CV,
              message or answers - they aren&apos;t asked for or wanted.
            </li>
            <li className={liCls}>
              <span className={termCls}>Imported details</span> - if{" "}
              {notice.company_name} added you from its own records (another hiring system or
              a spreadsheet) instead of you applying here: your name, email and where they
              came from. The first email you get from this site names that source.
            </li>
            <li className={liCls}>
              <span className={termCls}>Assessment answers</span> - if this role includes a
              screening assessment: your answers, per-question response times, and score.
            </li>
            <li className={liCls}>
              <span className={termCls}>Assessment integrity signals</span> - during a timed
              assessment only: tab switches (with how long you were away), pastes, and
              window resizes, each tied to the question that was open. Nothing else - no
              keystrokes, no screen contents, no location.
            </li>
            <li className={liCls}>
              <span className={termCls}>Interview scheduling</span> - if you&apos;re
              invited: the time slot you pick.
            </li>
          </ul>
        </section>

        <section className="mt-7">
          <h2 className={h2Cls}>Why, and on what legal basis</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li className={liCls}>
              <span className={termCls}>Considering your application</span> - the steps you
              ask for by applying (<Cite>GDPR art. 6(1)(b)</Cite>). No consent checkbox is needed for
              this, and none is asked.
            </li>
            <li className={liCls}>
              <span className={termCls}>Keeping assessments fair</span> - integrity signals
              are collected on legitimate-interest grounds (<Cite>art. 6(1)(f)</Cite>). People review
              them; they never change your score and never reject anyone automatically.
            </li>
            <li className={liCls}>
              <span className={termCls}>Imported candidates</span> - inviting someone{" "}
              {notice.company_name} already had on record to this role&apos;s screening rests
              on legitimate interest (<Cite>art. 6(1)(f)</Cite>); you can object or ask for deletion at
              any time (below).
            </li>
            <li className={liCls}>
              <span className={termCls}>After a decision</span> - applications are kept for
              a limited period (below) so hiring decisions can be reviewed and defended
              (<Cite>art. 6(1)(f)</Cite>).
            </li>
          </ul>
        </section>

        <section id="who-sees" className="mt-7 scroll-mt-6">
          <h2 className={h2Cls}>Who sees your data</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li className={liCls}>
              The {notice.company_name} hiring team, on this platform.
            </li>
            <li className={liCls}>
              Colleagues the hiring team asks to review you see your application and
              assessment, nothing else.
            </li>
            <li className={liCls}>
              The infrastructure this site runs on - servers, file storage for CVs, and the
              email delivery service.
            </li>
          </ul>
        </section>

        <section id="retention" className="mt-7 scroll-mt-6">
          <h2 className={h2Cls}>How long it&apos;s kept</h2>
          <p className={pCls}>
            Unsuccessful and withdrawn applications are removed{" "}
            <span className={termCls}>{months(notice.retention_months)}</span> after the
            decision. If you&apos;re hired, your application becomes part of your employment
            records instead.
          </p>
          <p className={pCls}>
            The private links you receive expire on their own: status links after 30 days,
            interview booking links after 60 days, and assessment links at the deadline
            stated in the invitation.
          </p>
        </section>

        <section id="rights" className="mt-7 scroll-mt-6">
          <h2 className={h2Cls}>Your rights</h2>
          <p className={pCls}>
            You can ask for a copy of your data, have it corrected or deleted, restrict or
            object to how it&apos;s used, and receive it in a portable format.
          </p>
          <p className={pCls}>
            From your application status page (the link in your emails), use{" "}
            <span className={termCls}>Request a copy of my data</span> or{" "}
            <span className={termCls}>Ask for my data to be deleted</span>. The request goes
            straight to the {notice.company_name} hiring team.
          </p>
          <h3
            id="status-links"
            className="mt-5 scroll-mt-6 text-[15px] font-semibold text-foreground"
          >
            Lost your status link or it expired?
          </h3>
          <p className={pCls}>
            Enter the email you applied with. If {notice.company_name} has an application
            from that address, we&apos;ll email you fresh links for each one.
          </p>
          <StatusLinksRecovery linksPath={linksPath} />
          {contact ? (
            <p className={pCls}>
              For anything else, email{" "}
              <a href={`mailto:${contact}`} className="font-medium underline">
                {contact}
              </a>
              .
            </p>
          ) : null}
          <p className={pCls}>You can also complain to your local data-protection authority.</p>
        </section>

        <section className="mt-7">
          <h2 className={h2Cls}>What this site doesn&apos;t do</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li className={liCls}>
              <span className={termCls}>No automated decisions</span> - scores and
              integrity signals inform people; no one is rejected by a machine.
            </li>
            <li className={liCls}>
              <span className={termCls}>No trackers</span> - this careers site sets no
              cookies and runs no analytics.
              {notice.captcha_enabled
                ? " Before a form submits, a short automated check (ALTCHA proof-of-work) runs in your browser to keep bots out; it is self-hosted, uses no cookies and sends nothing to a third party."
                : null}
            </li>
            <li className={liCls}>
              <span className={termCls}>Withdrawing is not deleting</span> - withdrawing
              your application (from your status page) stops it being considered; the data
              still follows the retention period above unless you request deletion sooner.
            </li>
          </ul>
        </section>

        <p className="mt-8 max-w-prose text-[13px] text-g500">
          Last updated <time dateTime={NOTICE_UPDATED_ON}>{updatedOn(NOTICE_UPDATED_ON)}</time>
        </p>

        <footer className="mt-4 border-t border-divider pt-5">
          <Link
            href={backHref}
            className={`inline-flex items-center gap-1.5 text-[13.5px] font-medium underline ${TOUCH_TARGET}`}
          >
            <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
            Back to careers
          </Link>
        </footer>
      </div>
    </main>
  );
}
