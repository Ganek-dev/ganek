"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { review, type ReviewApplicationListItem } from "@/lib/api";
import { dateLocale, formatAgeWords, useLocale } from "@/lib/i18n/locale";
import type { Locale, MessageKey } from "@/lib/i18n/messages";
import { formatDateTime, formatDay } from "@/lib/time";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** The reviewer's candidate list (scorecards spec 5.2). The server orders it:
 * open scorecards by oldest request, then interviews, then done rows. Each
 * row says who asked and since when. No pass/fail reading. */

// an open request this old gets a calm emphasis (weight and a neutral dot, never red)
const OLD_AFTER_MS = 3 * 86_400_000;

function isDone(item: ReviewApplicationListItem): boolean {
  return item.scorecard_state === "submitted" || item.scorecard_state === "declined";
}

function statusLine(item: ReviewApplicationListItem, locale: Locale, t: T): string {
  const intl = dateLocale(locale);
  if (item.scorecard_state === "open") return t("review.scorecardDue");
  if (item.scorecard_state === "submitted")
    return item.scorecard_submitted_at
      ? t("review.submittedOn", { date: formatDay(item.scorecard_submitted_at, intl) })
      : t("review.submitted");
  if (item.scorecard_state === "declined") return t("review.declined");
  if (item.interview_start)
    return t("review.interviewAt", {
      date: formatDateTime(item.interview_start, undefined, intl),
    });
  return item.stage_label;
}

/** "Asked by Erika 4 days ago - reminder sent", for open requests only. */
function requestLine(
  item: ReviewApplicationListItem,
  now: Date,
  locale: Locale,
  t: T,
): string | null {
  if (item.scorecard_state !== "open") return null;
  let by = item.scorecard_requested_by
    ? t("review.askedBy", { name: item.scorecard_requested_by })
    : t("review.asked");
  const due = item.scorecard_due_from;
  const parts: string[] = [];
  if (due && new Date(due).getTime() > now.getTime()) parts.push(t("review.dueAfterInterview"));
  else if (due) by = `${by} ${formatAgeWords(locale, t, due, now)}`;
  if (item.scorecard_reminded_at) parts.push(t("review.reminderSent"));
  return [by, ...parts].join(" - ");
}

function isOld(item: ReviewApplicationListItem, now: Date): boolean {
  if (item.scorecard_state !== "open" || !item.scorecard_due_from) return false;
  return now.getTime() - new Date(item.scorecard_due_from).getTime() >= OLD_AFTER_MS;
}

function Row({ item, now }: { item: ReviewApplicationListItem; now: Date }) {
  const { locale, t } = useLocale();
  const request = requestLine(item, now, locale, t);
  const old = isOld(item, now);
  // the interview time stays visible when the status line is about the scorecard
  const interview =
    item.interview_start && item.scorecard_state !== null
      ? t("review.interviewAt", {
          date: formatDateTime(item.interview_start, undefined, dateLocale(locale)),
        })
      : null;
  const meta = [request, interview].filter(Boolean).join(" · ");
  return (
    <Link
      href={`/review/${item.application_id}`}
      className="card flex items-center gap-3 px-4 py-3 hover:border-accent"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold">{item.candidate_name}</span>
          <span className="block truncate text-[12.5px] text-g600">{item.job_title}</span>
          {meta ? <span className="block text-[12.5px] text-g600">{meta}</span> : null}
        </span>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 text-[12.5px] ${
            old ? "font-semibold text-foreground" : "text-g600"
          }`}
        >
          {old ? (
            <span
              aria-hidden
              data-testid="old-request-dot"
              className="h-1.5 w-1.5 rounded-full bg-g500"
            />
          ) : null}
          {statusLine(item, locale, t)}
        </span>
      </span>
      <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-g500" />
    </Link>
  );
}

export default function ReviewListPage() {
  const { t } = useLocale();
  const [items, setItems] = useState<ReviewApplicationListItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    review
      .list()
      .then((list) => {
        if (!cancelled) setItems(list);
      })
      .catch(() => {
        // plain copy, never the raw server message
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const now = new Date();
  const active = items?.filter((item) => !isDone(item)) ?? [];
  const done = items?.filter(isDone) ?? [];
  const waiting = active.filter((item) => item.scorecard_state === "open").length;

  return (
    <div>
      <h1 className="font-heading text-[22px] font-semibold">{t("review.yourCandidates")}</h1>
      {failed ? (
        <div role="alert" className="mt-4">
          <p className="text-[13.5px] text-red-600 dark:text-red-400">
            {t("review.loadListFailed")}
          </p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setItems(null);
              setAttempt((n) => n + 1);
            }}
            className="mt-3 inline-flex h-9 items-center rounded-md border-[1.5px] border-edge px-4 text-[13.5px] font-semibold hover:border-accent hover:text-accent-text"
          >
            {t("review.retry")}
          </button>
        </div>
      ) : items === null ? (
        <ul className="mt-4 space-y-2" aria-busy="true">
          {[0, 1, 2].map((n) => (
            <li
              key={n}
              data-testid="review-skeleton"
              className="h-[68px] animate-pulse rounded-md bg-muted-fill"
            />
          ))}
        </ul>
      ) : items.length === 0 ? (
        <div className="mt-4 text-[14px] text-g600">
          <p>{t("review.nothingWaiting")}</p>
          <p className="mt-1 text-[13px]">{t("review.emptyHint")}</p>
        </div>
      ) : (
        <>
          <p className="mt-1 text-[14px] text-g600">
            {waiting === 1
              ? t("review.waitingOne")
              : waiting > 1
                ? t("review.waitingMany", { count: waiting })
                : t("review.caughtUp")}
          </p>
          {active.length > 0 ? (
            <ul className="mt-4 space-y-2">
              {active.map((item) => (
                <li key={item.application_id}>
                  <Row item={item} now={now} />
                </li>
              ))}
            </ul>
          ) : null}
          {done.length > 0 ? (
            <section className="mt-6">
              <h2 className="font-mono text-[11px] tracking-[0.08em] text-g500 uppercase">{t("review.done")}</h2>
              <ul className="mt-2 space-y-2 opacity-80">
                {done.map((item) => (
                  <li key={item.application_id}>
                    <Row item={item} now={now} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
