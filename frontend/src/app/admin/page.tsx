"use client";

import Link from "next/link";

import { useCallback, useEffect, useState } from "react";

import { Plus } from "lucide-react";

import { ActivityPanel, QueuePanel, TodayPanel } from "@/components/DashboardPanels";
import { CHECKLIST_RESERVE_KEY, OnboardingChecklist } from "@/components/OnboardingChecklist";
import { USAGE_RESERVE_KEY, UsageCard } from "@/components/UsageCard";
import { OpenRolesBoard } from "@/components/OpenRolesBoard";
import { stats, type BoardOut, type StatsOverview } from "@/lib/api";
import {
  NEW_THIS_WEEK_HREF,
  OVERDUE_HREF,
  WAITING_ON_YOU_HREF,
  applicantHref,
} from "@/lib/dashboard-links";
import { dateLocale, formatAge, useLocale } from "@/lib/i18n/locale";
import { hasReservedHeight, useReservedHeight } from "@/lib/reservedHeight";
import { STAGE_LABELS } from "@/lib/stages";
import { relativeAge, shortDay } from "@/lib/time";
import { useLoad } from "@/lib/useLoad";

/** Recruiter dashboard: greeting with a one-line summary, the queue as the
 * main column with Today and Activity beside it, then the signal tiles and
 * the open roles board from the board API and recent applicants. On a phone
 * the order is summary, queue, open roles, Today, Activity (collapsed). A
 * workspace with no jobs yet shows the checklist, Today and the queue only.
 * Charts live in Reports. The header and
 * the panels render at once; tiles, board and recent applicants each hold
 * their own skeleton and their own error, so a slow or failed endpoint never
 * blanks the page or moves what is already on it.
 *
 * The checklist and the usage card sit above everything and only some
 * workspaces show them. Skeletons reserve the height they had on this
 * browser's last visit. On a browser's first visit nothing is known, so the
 * body waits (briefly, capped) until both cards know whether they show. */

/** Longest a first visit holds the body for the two optional cards. */
const FIRST_VISIT_HOLD_MS = 3_000;

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function isoWeek(date: Date): number {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

/** Tile, tile skeleton and tile error share one height so the row never jumps. */
const TILE_HEIGHT = "min-h-[98px]";

/** A tile whose number maps to a filter on the applicants list is a link to
 * that list (`href` plus `opens`, the words for where it leads); the others
 * stay text. Both render the same box, so the row looks and measures alike. */
function StatCard({
  label,
  value,
  hint,
  href,
  opens,
}: {
  label: string;
  value: string;
  hint?: string;
  href?: string;
  opens?: string;
}) {
  const body = (
    <>
      <p className="text-xs text-g500">{label}</p>
      <p className="mt-1.5 font-heading text-[26px] leading-none font-semibold">{value}</p>
      {hint ? <p className="mt-1.5 font-mono text-[11px] text-g500">{hint}</p> : null}
    </>
  );
  if (!href) return <div className={`card px-4 py-3.5 ${TILE_HEIGHT}`}>{body}</div>;
  return (
    <Link
      href={href}
      aria-label={`${label}: ${value}. ${opens ?? "Open the matching applicants"}`}
      title={opens}
      className={`card block px-4 py-3.5 transition-colors hover:bg-muted-fill/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus-ring) ${TILE_HEIGHT}`}
    >
      {body}
    </Link>
  );
}

/** A failed section keeps its footprint and says so in plain words. The
 * API's own message never reaches the page. */
function SectionError({
  message,
  onRetry,
  className,
  alert = true,
}: {
  message: string;
  onRetry: () => void;
  className: string;
  alert?: boolean;
}) {
  return (
    <div
      role={alert ? "alert" : undefined}
      className={`card flex flex-col items-start justify-center px-5 py-4 text-sm text-g600 ${className}`}
    >
      <p>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 rounded-md border border-edge px-2.5 py-1 text-[12px] hover:bg-muted-fill/50"
      >
        Try again
      </button>
    </div>
  );
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The line under the greeting: today's interviews and the backlog, once, in
 * words. Each half shows when its read has answered; a failed read leaves its
 * half out (its panel says so), it never shows as zero. */
export function summaryLine(
  interviewsToday: number | null,
  board: BoardOut | null,
  longestWait: number,
): string {
  const parts: string[] = [];
  if (interviewsToday !== null) {
    parts.push(
      interviewsToday === 0
        ? "No interviews today"
        : `${plural(interviewsToday, "interview")} today`,
    );
  }
  if (board) {
    const waiting = board.totals.waiting_on_team;
    if (waiting === 0) parts.push("nothing waiting on you");
    else if (longestWait > 0) {
      parts.push(`${waiting} waiting on you, longest ${plural(longestWait, "day")}`);
    } else parts.push(`${waiting} waiting on you`);
  }
  const line = parts.join(" · ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

function loadOverview(): Promise<StatsOverview> {
  return stats.overview();
}

function loadBoard(): Promise<BoardOut> {
  return stats.board();
}

export default function AdminDashboard() {
  // Independent loads: one failing endpoint must not blank the rest.
  const overviewLoad = useLoad(loadOverview);
  const boardLoad = useLoad(loadBoard);
  const [firstVisit] = useState(
    () => !hasReservedHeight(CHECKLIST_RESERVE_KEY) || !hasReservedHeight(USAGE_RESERVE_KEY),
  );
  const [cardsSettled, setCardsSettled] = useState(0);
  const [holdExpired, setHoldExpired] = useState(false);
  const cardSettled = useCallback(() => setCardsSettled((n) => n + 1), []);
  // the checklist carries its own Create job step: one button, not two
  const [checklistShown, setChecklistShown] = useState(false);
  const checklistSettled = useCallback((shown: boolean) => {
    setChecklistShown(shown);
    setCardsSettled((n) => n + 1);
  }, []);
  const [interviewsToday, setInterviewsToday] = useState<number | null>(null);
  useEffect(() => {
    if (!firstVisit) return;
    const timer = setTimeout(() => setHoldExpired(true), FIRST_VISIT_HOLD_MS);
    return () => clearTimeout(timer);
  }, [firstVisit]);
  const held = firstVisit && !holdExpired && cardsSettled < 2;
  const data = overviewLoad.state.status === "ready" ? overviewLoad.state.data : null;
  const board = boardLoad.state.status === "ready" ? boardLoad.state.data : null;
  // the board and the recent list are as tall as their data: their skeletons
  // hold the height they had on this browser's last visit
  const { ref: boardRef, reserved: boardHeight } = useReservedHeight<HTMLDivElement>(
    "dashboard-board",
    board !== null,
    board,
  );
  const { ref: recentRef, reserved: recentHeight } = useReservedHeight<HTMLDivElement>(
    "dashboard-recent",
    data !== null,
    data,
  );

  const now = new Date();
  const { locale, t } = useLocale();
  const dates = dateLocale(locale);
  const jobs = board?.jobs ?? [];
  const rolesWithLive = jobs.filter(
    (job) => Object.values(job.live_by_stage).reduce((sum, n) => sum + n, 0) > 0,
  ).length;
  const closedStillHiring = jobs.filter((job) => job.job_status === "closed").length;
  const longestWait = Math.max(0, ...jobs.map((job) => job.longest_wait_days ?? 0));
  const summary = summaryLine(interviewsToday, board, longestWait);
  // no job in any state: the tiles, the board, the recent list and the feed
  // would be empty boxes under the checklist
  const fresh =
    data !== null && data.jobs.draft + data.jobs.published + data.jobs.closed === 0;

  return (
    <section className="admin-focus space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-semibold tracking-[-0.01em]">
            {greeting(now)}
          </h1>
          {/* its full height from the first paint (two lines on a phone), so the
              answer never moves the page */}
          <p
            data-testid="dashboard-summary"
            className="mt-1 min-h-10 text-sm leading-5 text-g600 sm:min-h-5"
          >
            {summary}
          </p>
          <p className="mt-1 font-mono text-xs text-g500">
            {now.toLocaleDateString(dates, {
              weekday: "short",
              month: "short",
              day: "numeric",
            })}{" "}
            · week {isoWeek(now)}
          </p>
        </div>
        {checklistShown ? null : (
          <Link
            href="/admin/jobs/new"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-inverse pr-3 pl-2 whitespace-nowrap text-[13.5px] font-medium text-inverse-foreground hover:brightness-[0.94]"
          >
            <Plus aria-hidden className="h-[15px] w-[15px]" />
            Create job
          </Link>
        )}
      </div>

      {held ? (
        <div role="status" aria-busy="true" aria-label="Loading dashboard" className="space-y-4">
          <div className="h-56 animate-pulse rounded-lg bg-muted-fill" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className={`animate-pulse rounded-lg bg-muted-fill ${TILE_HEIGHT}`} />
            ))}
          </div>
        </div>
      ) : null}

      {/* held: laid out (the cards measure themselves) but out of sight and out of flow */}
      <div
        aria-hidden={held || undefined}
        className={held ? "invisible h-0 space-y-4 overflow-hidden" : "space-y-4"}
      >
        <OnboardingChecklist onSettled={checklistSettled} />
        <UsageCard onSettled={cardSettled} />

        {/* One grid, two layouts. Phone: queue, signals and open roles, Today,
            Activity. From lg: queue two columns wide, Today and Activity
            stacked beside it at their own heights, signals and roles below. */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:items-start">
          <div className="order-1 lg:col-span-2">
            <QueuePanel />
          </div>
          <div className="contents lg:order-2 lg:flex lg:flex-col lg:gap-4">
            <div className="order-3">
              <TodayPanel onCount={setInterviewsToday} />
            </div>
            {fresh ? null : (
              <div className="order-4">
                <ActivityPanel />
              </div>
            )}
          </div>
          {fresh ? null : (
            <div className="order-2 space-y-4 lg:order-3 lg:col-span-3">
              {board ? (
                <div role="group" aria-label="Signals" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                  <StatCard
                    label="Active jobs"
                    value={String(board.totals.active_jobs)}
                    hint={closedStillHiring > 0 ? `${closedStillHiring} closed, still hiring` : undefined}
                  />
                  <StatCard
                    label="Live candidates"
                    value={String(board.totals.live)}
                    hint={`across ${rolesWithLive} role${rolesWithLive === 1 ? "" : "s"}`}
                  />
                  <StatCard
                    label="Waiting on you"
                    value={String(board.totals.waiting_on_team)}
                    hint={longestWait > 0 ? `longest ${longestWait} d` : undefined}
                    href={WAITING_ON_YOU_HREF}
                    opens="Open applicants waiting on you"
                  />
                  <StatCard
                    label="Overdue"
                    value={String(board.totals.overdue)}
                    hint={`more than ${board.stage_limit_days} days`}
                    href={OVERDUE_HREF}
                    opens="Open applicants waiting on you, longest in their stage first"
                  />
                  <StatCard
                    label="New this week"
                    value={String(board.totals.new_7d)}
                    hint="last 7 days"
                    href={NEW_THIS_WEEK_HREF}
                    opens="Open applicants from the last 7 days"
                  />
                </div>
              ) : boardLoad.state.status === "error" ? (
                <SectionError
                  message="Couldn't load the hiring signals."
                  onRetry={boardLoad.retry}
                  className={TILE_HEIGHT}
                />
              ) : (
                <div
                  role="status"
                  aria-busy="true"
                  aria-label="Loading signals"
                  className="grid grid-cols-2 gap-3 lg:grid-cols-5"
                >
                  {Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className={`animate-pulse rounded-lg bg-muted-fill ${TILE_HEIGHT}`} />
                  ))}
                </div>
              )}


              {/* keyed so the skeleton's DOM node is not reused for the content: a
                  reused node reads as one element jumping, a layout shift */}
              {board ? (
                <div key="board" ref={boardRef}>
                  <OpenRolesBoard board={board} />
                </div>
              ) : boardLoad.state.status === "error" ? (
                <SectionError
                  message="Couldn't load open roles."
                  onRetry={boardLoad.retry}
                  className="min-h-56"
                  alert={false}
                />
              ) : (
                <div
                  role="status"
                  aria-busy="true"
                  aria-label="Loading open roles"
                  className="animate-pulse rounded-lg bg-muted-fill"
                  style={{ height: boardHeight || 224 }}
                />
              )}
            </div>
          )}
        </div>

        {fresh ? null : data ? (
          <div key="recent" ref={recentRef} className="grid grid-cols-1 gap-4">
            <div className="card px-5 py-[18px]">
              <div className="flex items-center justify-between">
                <h2 className="font-heading text-[15px] font-semibold">Recent applicants</h2>
                <Link
                  href="/admin/applicants"
                  className="text-[13px] text-g500 hover:text-accent-text hover:underline"
                >
                  View all
                </Link>
              </div>
              {data.recent.length === 0 ? (
                <p className="mt-2 text-sm text-g500">No applications yet.</p>
              ) : (
                <ul className="mt-2 divide-y divide-divider">
                  {data.recent.map((app) => (
                    <li key={app.id}>
                      <Link
                        href={applicantHref(app.id)}
                        data-row
                        className="group -mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-2.5 hover:bg-muted-fill/50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--focus-ring)"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium group-hover:underline">
                            {app.candidate_name}
                          </p>
                          <p className="truncate text-xs text-g500">
                            {app.job_title} ·{" "}
                            {relativeAge(app.created_at, now).unit === "w"
                              ? shortDay(app.created_at, dates)
                              : formatAge(t, app.created_at, now)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {app.quiz_score !== null ? (
                            <span className="rounded-full bg-muted-fill px-2 py-0.5 font-mono text-[11px] font-medium text-g600">
                              quiz {Math.round(app.quiz_score * 100)}%
                            </span>
                          ) : null}
                          <span className="font-mono text-[11px] text-g600">{STAGE_LABELS[app.stage]}</span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : overviewLoad.state.status === "error" ? (
          <SectionError
            message="Couldn't load recent applicants."
            onRetry={overviewLoad.retry}
            className="min-h-32"
          />
        ) : (
          <div
            role="status"
            aria-busy="true"
            aria-label="Loading recent applicants"
            className="animate-pulse rounded-lg bg-muted-fill"
            style={{ height: recentHeight || 128 }}
          />
        )}
      </div>
    </section>
  );
}
