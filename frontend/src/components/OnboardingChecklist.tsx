"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ArrowUpRight, Check, ChevronDown } from "lucide-react";

import { api, companyApi, team, type CompanyAdmin } from "@/lib/api";
import { CopyButton } from "@/components/CopyButton";
import { careersDisplay, careersUrl } from "@/lib/careers";
import { useReservedHeight } from "@/lib/reservedHeight";

/** First-run checklist, handoff screen 14: lives on the dashboard until all
 * steps are done (five, six in multi mode), then disappears for good. The first
 * undone step is the next one: it alone shows its hint and a filled button.
 * Done steps fold into one "N done" row once two or more are done. Completion
 * is derived from live data (no stored flags): branding theme, first
 * published job, first assessment, team size/invites. A draft does not count:
 * only a published job puts the careers page live. Admin-only - the data it needs is admin-scoped, and
 * onboarding is the workspace owner's job. Any load error renders nothing:
 * onboarding must never break the dashboard. While the data is in flight the
 * card holds the height it had on this browser's last visit (nothing if it was
 * not shown), so it does not push the dashboard down when it lands.
 * `onSettled` fires once the card knows whether it shows, with that answer. */

interface Step {
  title: string;
  hint: string;
  done: boolean;
  cta?: { label: string; href: string };
  /** Why the step cannot be done yet: its button renders disabled with this. */
  blocked?: { label: string; reason: string };
}

/** Also read by the dashboard to tell a browser's first visit. */
export const CHECKLIST_RESERVE_KEY = "onboarding-checklist";

export function OnboardingChecklist({
  onSettled,
}: { onSettled?: (shown: boolean) => void } = {}) {
  const [company, setCompany] = useState<CompanyAdmin | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [settled, setSettled] = useState(false);
  const { ref: card, reserved } = useReservedHeight<HTMLDivElement>(
    CHECKLIST_RESERVE_KEY,
    settled,
    steps,
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let shown = false;
      try {
        const me = await api.me();
        if (me.role !== "admin") return;
        const [companyData, jobs, users, invites] = await Promise.all([
          companyApi.get(),
          api.jobs.list(),
          team.list(),
          team.listInvites(),
        ]);
        if (cancelled) return;
        const theme = companyData.theme;
        setCompany(companyData);
        const published = jobs.some((job) => job.status === "published");
        const draft = jobs.find((job) => job.status === "draft");
        // the assessment is the Skills assessment card of a job's form, so the
        // step needs a job first; a published job is the one candidates see
        const target = jobs.find((job) => job.status === "published") ?? jobs[0];
        // multi mode gates the dashboard behind the inbox click, so the
        // step lands ticked: it is the acknowledgement that signup is
        // complete, and it retires with the checklist (card B3)
        const verify: Step[] =
          companyData.mode === "multi"
            ? [
                {
                  title: "Verify your email",
                  hint: "done",
                  done: companyData.settings.pending_verification !== true,
                },
              ]
            : [];
        const next: Step[] = [
          {
            title: "Create your workspace",
            hint: "done",
            done: true,
          },
          ...verify,
          {
            title: "Brand your careers page",
            hint: "logo, color, corner radius - ~1 min",
            done:
              Boolean(theme.primary_color) ||
              Boolean(theme.radius) ||
              companyData.logo_url !== null,
            cta: { label: "Open branding", href: "/admin/branding" },
          },
          {
            title: "Publish your first job",
            hint: "Drafts save your work; publishing puts it on your careers page.",
            done: published,
            cta: draft
              ? { label: "Open draft", href: `/admin/jobs/${draft.id}` }
              : { label: "Create job", href: "/admin/jobs/new" },
          },
          {
            title: "Attach a skills assessment",
            hint: "turn on Skills assessment in the job's form",
            done: jobs.some((job) => job.quiz_config.enabled),
            ...(target
              ? {
                  cta: {
                    label: "Set up assessment",
                    href: `/admin/jobs/${target.id}/edit#assessment`,
                  },
                }
              : { blocked: { label: "Set up assessment", reason: "Post a job first" } }),
          },
          {
            title: "Invite your team",
            hint: "admins, members and reviewers",
            done: users.length > 1 || invites.length > 0,
            cta: { label: "Invite", href: "/admin/team" },
          },
        ];
        setSteps(next);
        shown = next.some((step) => !step.done);
      } catch {
        // leave steps null - the dashboard renders fine without the checklist
      } finally {
        if (!cancelled) {
          setSettled(true);
          onSettled?.(shown);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onSettled]);

  if (!settled) {
    return reserved > 0 ? (
      <div
        aria-hidden
        data-testid="onboarding-checklist-reserved"
        className="animate-pulse rounded-lg bg-muted-fill"
        style={{ height: reserved }}
      />
    ) : null;
  }
  if (company === null || steps === null) return null;
  const doneSteps = steps.filter((step) => step.done);
  const doneCount = doneSteps.length;
  if (doneCount === steps.length) return null;
  const nextIndex = steps.findIndex((step) => !step.done);
  const careers = careersUrl(company.mode, company.slug, company.careers_domain);
  const live = steps.some((step) => step.title === "Publish your first job" && step.done);

  return (
    <div ref={card} className="card p-4" data-testid="onboarding-checklist">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-heading text-[15.5px] font-semibold tracking-[-0.01em]">
            Let&apos;s get {company.name} hiring
          </p>
        </div>
        <span className="inline-flex h-6 items-center rounded-full border border-edge bg-muted-fill px-2.5 font-mono text-[11px] font-medium text-g600">
          {doneCount} of {steps.length} done
        </span>
      </div>

      <ul className="mt-3 space-y-1">
        {/* one done step (the workspace itself) is not worth a fold */}
        {doneSteps.length >= 2 ? (
          <li className="rounded-md px-2 py-2">
            <details>
              <summary className="flex cursor-pointer list-none items-center gap-3 rounded-md text-[13.5px] font-medium text-g600 [&::-webkit-details-marker]:hidden">
                <span
                  aria-hidden
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                >
                  <Check aria-hidden className="h-3.5 w-3.5" />
                </span>
                <span className="flex-1">{doneSteps.length} done</span>
                <ChevronDown aria-hidden className="h-4 w-4 text-g500" />
              </summary>
              <ul className="mt-1.5 ml-9 space-y-0.5 text-[12.5px] text-g500">
                {doneSteps.map((step) => (
                  <li key={step.title}>{step.title}</li>
                ))}
              </ul>
            </details>
          </li>
        ) : null}
        {steps.map((step, index) => {
          if (step.done) return null;
          const isNext = index === nextIndex;
          return (
            <li
              key={step.title}
              aria-current={isNext ? "step" : undefined}
              className={`flex items-center gap-3 rounded-md px-2 ${isNext ? "bg-muted-fill py-3" : "py-2"}`}
            >
              <span
                aria-hidden
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-semibold ${isNext ? "border-accent text-accent-text" : "border-edge text-g500"}`}
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-[13.5px] ${isNext ? "font-semibold" : "font-medium"}`}>
                  {isNext ? <span className="sr-only">Next: </span> : null}
                  {step.title}
                </p>
                {isNext ? <p className="text-[12px] text-g600">{step.hint}</p> : null}
              </div>
              {step.cta ? (
                <Link
                  href={step.cta.href}
                  className={
                    isNext
                      ? "inline-flex h-8 items-center rounded-md bg-accent px-3.5 text-[13px] font-semibold text-white hover:brightness-[0.94]"
                      : "inline-flex h-7 items-center rounded-md border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g700 hover:bg-muted-fill"
                  }
                >
                  {step.cta.label}
                </Link>
              ) : step.blocked ? (
                <span className="inline-flex items-center gap-2">
                  <span id={`blocked-${index}`} className="text-[12px] text-g600">
                    {step.blocked.reason}
                  </span>
                  <button
                    type="button"
                    disabled
                    aria-describedby={`blocked-${index}`}
                    className="inline-flex h-7 cursor-not-allowed items-center rounded-md border border-edge bg-surface px-2.5 text-[12.5px] font-medium text-g600 opacity-70"
                  >
                    {step.blocked.label}
                  </button>
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-divider pt-3">
        <p className="font-mono text-[12px] text-g600">
          {careersDisplay(company.mode, company.slug, company.careers_domain)}
        </p>
        {live ? (
          <p className="text-[12px] font-medium text-emerald-700 dark:text-emerald-300">
            Live - candidates can apply
          </p>
        ) : null}
        <CopyButton text={careers} label="Copy careers URL" />
        <a
          href={careers}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-7 items-center gap-1 rounded-md border border-edge bg-surface px-2 text-[12px] font-medium text-g700 hover:bg-muted-fill"
        >
          Open
          <ArrowUpRight aria-hidden className="h-3 w-3" />
        </a>
        <p className="ml-auto text-[12px] text-g500">
          You can skip any step - this checklist stays here until it&apos;s done.
        </p>
      </div>
    </div>
  );
}
