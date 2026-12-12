import type { ReactNode } from "react";

import Link from "next/link";

import { PoweredBy } from "@/components/careers";
import { Wordmark } from "@/components/Wordmark";
import type { PublicCompany } from "@/lib/public-api";
import { TOUCH_TARGET } from "@/lib/touch-target";

/** The company bits a dead end needs: who to name, and whose logo to show. */
export type DeadEndCompany = Pick<PublicCompany, "name" | "logo_url" | "powered_by">;

/** One frame for every candidate dead end (job gone, unknown page, broken
 * link): the company header when the company is known, an overline, the
 * heading, the body, one way out in the company's colour and an optional
 * recovery slot. With no company to name (an unknown slug on a multi-company
 * instance) the Ganek wordmark heads the page instead, and the way out is a
 * neutral outline: no Ganek violet on a candidate page. The caller applies
 * the company theme (themeStyle) on the surrounding element. */
export function DeadEnd({
  company,
  overline,
  title,
  children,
  action,
  recovery,
}: {
  company: DeadEndCompany | null;
  overline?: string;
  title: string;
  children: ReactNode;
  action: { href: string; label: string } | null;
  recovery?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-surface text-foreground">
      {company ? (
        <div className="border-b border-edge">
          <div className="mx-auto flex h-[60px] max-w-[720px] items-center gap-2.5 px-5 sm:px-6">
            {company.logo_url ? (
              // same rule as the heroes: the real logo when there is one
              // eslint-disable-next-line @next/next/no-img-element -- remote host unknown at build time
              <img
                src={company.logo_url}
                alt=""
                className="h-6 w-6 rounded-sm bg-white object-contain"
              />
            ) : (
              <div
                aria-hidden
                className="flex h-6 w-6 items-center justify-center rounded-sm bg-brand font-heading text-13 font-bold text-brand-foreground"
              >
                {company.name.charAt(0).toUpperCase()}
              </div>
            )}
            <span className="font-heading text-base font-semibold">{company.name}</span>
          </div>
        </div>
      ) : null}
      <div className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="max-w-[380px] text-center">
          {company ? null : (
            // text-accent-text is the soft violet in dark: the plain accent
            // measures 3.0:1 on the dark surface
            <Wordmark className="mb-5 block text-22" accentClassName="text-accent-text" />
          )}
          {overline ? (
            <div className={`label-overline ${company ? "text-brand-text" : "text-g600"}`}>
              {overline}
            </div>
          ) : null}
          <h1
            className={`font-heading text-26 leading-[1.2] font-semibold ${overline ? "mt-3" : ""}`}
          >
            {title}
          </h1>
          {children}
          {recovery}
          {action ? (
            <Link
              href={action.href}
              className={
                company
                  ? `mt-[22px] inline-flex h-[42px] items-center rounded-md bg-brand px-5 text-sm font-semibold text-brand-foreground hover:brightness-[0.94] ${TOUCH_TARGET}`
                  : `mt-[22px] inline-flex h-10 items-center rounded-md border-[1.5px] border-edge px-[18px] text-13.5 font-semibold hover:border-foreground ${TOUCH_TARGET}`
              }
            >
              {action.label}
            </Link>
          ) : null}
        </div>
      </div>
      {company ? (
        <div className="flex h-11 shrink-0 items-center justify-center">
          <PoweredBy mode={company.powered_by} />
        </div>
      ) : null}
    </div>
  );
}
