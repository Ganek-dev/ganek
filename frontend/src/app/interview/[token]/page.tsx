"use client";

import { useParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  CalendarPlus,
  CalendarX2,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Link2,
  MapPin,
  Moon,
  Video,
} from "lucide-react";

import {
  ApiError,
  publicApplications,
  publicInterviews,
  type InterviewPublic,
} from "@/lib/api";
import { CandidateCompanyMark } from "@/components/CandidateCompanyMark";
import { CandidatePrivacyLine } from "@/components/CandidatePrivacyLine";
import { brandStyle } from "@/lib/brand";
import {
  browserHour12,
  dayPart,
  localClock,
  zoneCity,
  zoneGap,
  zoneLabel,
  type DayPart,
} from "@/lib/time";
import { useHeldTitle } from "@/lib/use-held-title";

function isUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

const VIDEO_PROVIDERS: ReadonlyArray<[RegExp, string]> = [
  [/(^|\.)meet\.google\.com$/, "Google Meet"],
  [/(^|\.)zoom\.(us|com)$/, "Zoom"],
  [/(^|\.)teams\.(microsoft|live)\.com$/, "Microsoft Teams"],
  [/(^|\.)whereby\.com$/, "Whereby"],
  [/(^|\.)meet\.jit\.si$/, "Jitsi Meet"],
  [/(^|\.)webex\.com$/, "Webex"],
];

/** Before booking the raw meeting URL is an empty room: name the provider
 * (or "Video call") instead; the link itself appears as Join once booked. */
function videoCallLabel(url: string): string {
  let host = "";
  try {
    host = new URL(url.trim()).hostname.toLowerCase();
  } catch {
    host = "";
  }
  const provider = VIDEO_PROVIDERS.find(([pattern]) => pattern.test(host))?.[1];
  return `${provider ?? "Video call"} (link after you book)`;
}

/** Candidate interview scheduling, handoff screen 23: interviewer panel +
 * Calendly-style day strip (role="tablist") + wrapped time-pill list for the
 * active day (selected = brand fill) + confirm bar. The booked state leads
 * with the time card (date, time, zone) and offers reschedule (same picker)
 * and a two-step cancel; from 15 minutes before the start "Join" takes the
 * primary spot from "Add to calendar". Once the start has passed (`started`)
 * the page says "Happening now" with only the join link (the server answers
 * 409 to a reschedule or cancel); once its end has passed (`completed`) only
 * the past state shows, with no actions. All times render in the
 * CANDIDATE's browser timezone - selecting a time triggers a silent
 * refetch so a just-taken slot is caught before confirm. Clock times use
 * the browser's locale and hour cycle, grouped Morning / Afternoon /
 * Evening, with night hours (before 07:00, from 22:00) in muted Early / Late
 * groups; a quiet line under the grid says what to do when none suit. On a
 * touch screen a picked time shows its summary and Confirm in a bar pinned
 * to the bottom, so the main action never sits below the fold. The zone chip names the candidate's zone and, when it differs,
 * the interviewer's city and gap. Book and reschedule send the browser
 * zone so the candidate's mails read in it too. After booking
 * both sides get an email with an invite.ics; the booked card also offers
 * the file for download. */

/** Avatar letters: first and last initial, one initial for a one-word name
 * ("Erika" is E, not ER). */
function initials(display: string): string {
  const parts = display.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const source =
    parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : parts[0][0];
  return source.toUpperCase();
}

/** "Tue" and "Jan 5". With `yearAside` (the booked and past headings) the
 * date carries the year ("Jan 5, 2027") when it is not the current one in
 * `timezone`, so a booking across New Year reads right. */
function dayLabel(
  iso: string,
  timezone: string,
  yearAside = false,
  now: Date = new Date(),
): { weekday: string; date: string } {
  const d = new Date(iso);
  const yearIn = (at: Date) =>
    at.toLocaleDateString("en-US", { year: "numeric", timeZone: timezone });
  const withYear = yearAside && yearIn(d) !== yearIn(now);
  return {
    weekday: d.toLocaleDateString("en-US", {
      weekday: "short",
      timeZone: timezone,
    }),
    date: d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(withYear ? { year: "numeric" } : {}),
      timeZone: timezone,
    }),
  };
}

function timeLabel(iso: string, timezone: string): string {
  return localClock(iso, timezone);
}

const DAY_PARTS: DayPart[] = [
  "Early",
  "Morning",
  "Afternoon",
  "Evening",
  "Late",
];
/** Night hours in the candidate's zone: offered, but set apart and muted. */
const NIGHT_PARTS: ReadonlySet<DayPart> = new Set(["Early", "Late"]);

const COARSE_QUERY = "(pointer: coarse)";

function coarseQuery(): MediaQueryList | null {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
    ? window.matchMedia(COARSE_QUERY)
    : null;
}

function subscribeCoarse(onChange: () => void): () => void {
  const query = coarseQuery();
  query?.addEventListener?.("change", onChange);
  return () => query?.removeEventListener?.("change", onChange);
}

/** True on a touch-first device (phone, tablet), kept in step with the
 * media query; false on the server and where matchMedia is missing. */
function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribeCoarse,
    () => coarseQuery()?.matches ?? false,
    () => false,
  );
}

/** Open days shown at once in the day strip; prev/next page through the rest. */
const WEEK_SIZE = 7;

function dayKey(iso: string, timezone: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: timezone });
}

function endTime(iso: string, minutes: number, timezone: string): string {
  return timeLabel(
    new Date(new Date(iso).getTime() + minutes * 60_000).toISOString(),
    timezone,
  );
}

/** From this long before the start, "Join" is the primary action. */
const JOIN_LEAD_MS = 15 * 60_000;
/** setTimeout's ceiling; a flip further out waits for the next visit. */
const MAX_TIMEOUT_MS = 2_147_483_647;

const PRIMARY_ACTION =
  "inline-flex h-9 items-center gap-1.5 rounded-md bg-brand px-4 text-[13.5px] font-semibold text-brand-foreground hover:brightness-[0.94]";
const SECONDARY_ACTION =
  "inline-flex h-9 items-center gap-1.5 rounded-md border border-edge px-4 text-[13.5px] font-medium hover:bg-muted-fill/50";

/** One frame for the skeleton, the load error and the loaded page: same
 * top alignment, padding and 760px column, so only the content fills in when
 * the interview arrives (no layout shift on load). */
function InterviewFrame({
  style,
  children,
}: {
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  return (
    <main
      style={style}
      className="candidate-focus flex min-h-screen justify-center bg-surface text-foreground px-4 py-10"
    >
      <div data-testid="interview-body" className="w-full max-w-[760px]">
        {children}
      </div>
    </main>
  );
}

/** Plain copy for a failed write; never the server's raw detail. */
function writeErrorCopy(err: unknown, action: "save" | "cancel"): string {
  if (err instanceof ApiError && err.status === 503) {
    return "Scheduling is temporarily unavailable - please try again in a bit.";
  }
  if (err instanceof ApiError && err.status === 429) {
    return "Too many tries. Wait a minute, then try again.";
  }
  return action === "cancel"
    ? "We couldn't cancel just now. Try again in a moment."
    : "We couldn't save that time just now. Try again in a moment.";
}

function DayPicker({
  interview,
  localZone,
  selected,
  onSelect,
  busy,
}: {
  interview: InterviewPublic;
  localZone: string;
  selected: string | null;
  onSelect: (iso: string) => void;
  busy: boolean;
}) {
  const days = useMemo(() => {
    const grouped = new Map<string, string[]>();
    for (const iso of interview.available_slots) {
      const key = dayKey(iso, localZone);
      grouped.set(key, [...(grouped.get(key) ?? []), iso]);
    }
    // No cap here: HORIZON_DAYS interviewer-tz days can group into one MORE
    // candidate-local day at the DST/date-line edges - slicing would
    // silently drop a day that still holds bookable slots. The strip pages
    // through them a week (WEEK_SIZE days) at a time instead.
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [interview, localZone]);

  // No effect needed to "auto-select the first day": `currentDay` below
  // already falls back to `days[0]` whenever `activeDay` is unset or no
  // longer present (e.g. its slots emptied out after a re-check refetch).
  const [activeDay, setActiveDay] = useState<string | null>(null);
  // Keyboard paging across a week boundary re-renders the strip; the tab to
  // focus is only in the DOM after that render, so focus it from an effect.
  const [focusDay, setFocusDay] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const idBase = useId();
  const panelId = `${idBase}-slots`;
  useEffect(() => {
    if (!focusDay) return;
    stripRef.current
      ?.querySelector<HTMLButtonElement>(`[data-day="${focusDay}"]`)
      ?.focus();
  }, [focusDay]);

  if (days.length === 0) {
    // No notify-me queue exists, so the copy never promises an email when
    // times open: it names who to reply to instead.
    return (
      <div data-testid="interview-no-slots" className="text-[13.5px] text-g500">
        <p>
          {interview.interviewer_display} has no open times right now. Reply to
          the email from {interview.company_name} and they&apos;ll suggest a
          time.
        </p>
        {interview.status_token ? (
          <a
            href={`/application/${interview.status_token}`}
            className={`mt-4 ${SECONDARY_ACTION} text-foreground`}
          >
            See your application status
          </a>
        ) : null}
      </div>
    );
  }

  const currentDay =
    activeDay && days.some(([key]) => key === activeDay)
      ? activeDay
      : days[0][0];
  const activeSlots = days.find(([key]) => key === currentDay)?.[1] ?? [];
  const keys = days.map(([key]) => key);
  const activeIdx = keys.indexOf(currentDay);
  // The strip shows one week of open days; the page follows the active day,
  // so paging is just "select the first day of the next/previous week".
  const weekStart = Math.floor(activeIdx / WEEK_SIZE) * WEEK_SIZE;
  const week = days.slice(weekStart, weekStart + WEEK_SIZE);
  const hasPrev = weekStart > 0;
  const hasNext = weekStart + WEEK_SIZE < days.length;
  const firstLabel = dayLabel(week[0][1][0], localZone).date;
  const lastLabel = dayLabel(week[week.length - 1][1][0], localZone).date;
  const tabId = (key: string) => `${idBase}-day-${key}`;
  const navClass =
    "inline-flex h-11 w-11 items-center justify-center rounded-md border border-edge bg-surface hover:border-strong disabled:opacity-40 sm:h-9 sm:w-9 pointer-coarse:h-11 pointer-coarse:w-11";

  function goTo(idx: number, focus: boolean) {
    const key = keys[idx];
    setActiveDay(key);
    if (focus) setFocusDay(key);
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Previous week"
          disabled={busy || !hasPrev}
          onClick={() => goTo(weekStart - WEEK_SIZE, false)}
          className={navClass}
        >
          <ChevronLeft aria-hidden className="h-4 w-4" />
        </button>
        <p className="font-mono text-[12px] text-g500">
          {firstLabel === lastLabel
            ? firstLabel
            : `${firstLabel} to ${lastLabel}`}
        </p>
        <button
          type="button"
          aria-label="Next week"
          disabled={busy || !hasNext}
          onClick={() => goTo(weekStart + WEEK_SIZE, false)}
          className={navClass}
        >
          <ChevronRight aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <div
        ref={stripRef}
        role="tablist"
        aria-label="Choose a day"
        onKeyDown={(event) => {
          let next: number | null = null;
          if (event.key === "ArrowRight")
            next = Math.min(activeIdx + 1, keys.length - 1);
          else if (event.key === "ArrowLeft") next = Math.max(activeIdx - 1, 0);
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = keys.length - 1;
          if (next === null || next === activeIdx) return;
          event.preventDefault();
          goTo(next, true);
        }}
        className="grid grid-cols-4 gap-2 sm:grid-cols-7"
      >
        {week.map(([key, slots]) => {
          const label = dayLabel(slots[0], localZone);
          const isActive = key === currentDay;
          return (
            <button
              key={key}
              id={tabId(key)}
              data-day={key}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={panelId}
              tabIndex={isActive ? 0 : -1}
              disabled={busy}
              onClick={() => setActiveDay(key)}
              className={`flex min-w-0 flex-col items-center gap-0.5 rounded-md border px-1 py-2 text-[12.5px] transition-colors disabled:opacity-50 ${
                isActive
                  ? "border-brand bg-brand text-brand-foreground"
                  : "border-edge bg-surface hover:border-strong"
              }`}
            >
              {/* On the brand fill every line is the full-strength brand
                  foreground (an 0.7 opacity count was 4.2:1 on #6d28d9 and
                  less on lighter brands); weight alone separates the lines. */}
              <span className={isActive ? "font-semibold" : "font-medium"}>
                {label.weekday}
              </span>
              <span
                className={`font-mono text-[11.5px] ${isActive ? "font-normal" : "opacity-80"}`}
              >
                {label.date}
              </span>
              <span
                data-testid="interview-day-count"
                className={`font-mono text-[11px] ${isActive ? "font-normal" : "opacity-70"}`}
              >
                {slots.length} open
              </span>
            </button>
          );
        })}
      </div>
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={tabId(currentDay)}
        className="mt-4 space-y-3"
      >
        {DAY_PARTS.map((part) => {
          const slots = activeSlots.filter(
            (iso) => dayPart(iso, localZone) === part,
          );
          if (slots.length === 0) return null;
          const night = NIGHT_PARTS.has(part);
          return (
            <div
              key={part}
              role="group"
              aria-label={part}
              data-night={night || undefined}
            >
              <p
                className={`mb-1.5 inline-flex items-center gap-1 text-[12px] text-g500 ${
                  night ? "font-normal" : "font-medium"
                }`}
              >
                {night ? (
                  <Moon aria-hidden className="h-3 w-3 text-g400" />
                ) : null}
                {part}
              </p>
              <div className="flex flex-wrap gap-2">
                {slots.map((iso) => {
                  const day = dayLabel(iso, localZone);
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => onSelect(iso)}
                      aria-pressed={selected === iso}
                      aria-label={`${day.weekday}, ${day.date}, ${timeLabel(iso, localZone)} to ${endTime(
                        iso,
                        interview.duration_minutes,
                        localZone,
                      )}`}
                      disabled={busy}
                      className={`h-11 min-w-11 rounded-md border px-3 font-mono text-[12.5px] transition-colors disabled:opacity-50 sm:h-9 pointer-coarse:h-11 ${
                        selected === iso
                          ? "border-brand bg-brand text-brand-foreground"
                          : night
                            ? "border-dashed border-edge bg-muted-fill/40 text-g600 hover:border-strong"
                            : "border-edge bg-surface hover:border-strong"
                      }`}
                    >
                      {timeLabel(iso, localZone)}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** "Tue, Jan 5 · 10:00-10:45" in the candidate's zone. */
function slotSummary(iso: string, minutes: number, timezone: string): string {
  const day = dayLabel(iso, timezone);
  return `${day.weekday}, ${day.date} · ${timeLabel(iso, timezone)} - ${endTime(
    iso,
    minutes,
    timezone,
  )}`;
}

/** Booked: the time card leads (date, time, zone), the interviewer sits on
 * one line under it and the meeting link shows once, as "Join". "Add to
 * calendar" is the primary action until 15 minutes before the start, then
 * "Join" is. Once started only "Join" stays: no reschedule or cancel
 * mid-interview. */
function BookedView({
  interview,
  token,
  localZone,
  now,
  notice,
  error,
  busy,
  confirmingCancel,
  keepItRef,
  justDone,
  resultRef,
  onReschedule,
  onAskCancel,
  onKeep,
  onCancel,
}: {
  interview: InterviewPublic;
  token: string;
  localZone: string;
  now: number;
  notice: string | null;
  error: string | null;
  busy: boolean;
  confirmingCancel: boolean;
  keepItRef: React.RefObject<HTMLButtonElement | null>;
  justDone: "booked" | "rescheduled" | null;
  resultRef: React.RefObject<HTMLHeadingElement | null>;
  onReschedule: () => void;
  onAskCancel: () => void;
  onKeep: () => void;
  onCancel: () => void;
}) {
  const start = interview.scheduled_start;
  const started = interview.started === true;
  const joinUrl =
    interview.location && isUrl(interview.location) ? interview.location : null;
  const place = interview.location && !joinUrl ? interview.location : null;
  const joinSoon =
    started ||
    (start !== null && new Date(start).getTime() - now <= JOIN_LEAD_MS);
  const joinFirst = joinUrl !== null && joinSoon;
  // "Erika is in Berlin (6h ahead)", as on the picker, when the clocks differ
  const interviewerGap = zoneGap(
    interview.timezone,
    localZone,
    start ?? new Date(),
  );
  const interviewerFirst =
    interview.interviewer_display.split(/\s+/)[0] || "Your interviewer";

  const join = joinUrl ? (
    <a
      key="join"
      href={joinUrl}
      className={joinFirst ? PRIMARY_ACTION : SECONDARY_ACTION}
    >
      <Video aria-hidden className="h-3.5 w-3.5" />
      Join
    </a>
  ) : null;
  const calendar = started ? null : (
    <a
      key="calendar"
      href={`/api/v1/public/interviews/${token}/invite.ics`}
      download
      className={joinFirst ? SECONDARY_ACTION : PRIMARY_ACTION}
    >
      <CalendarPlus aria-hidden className="h-3.5 w-3.5" />
      Add to calendar
    </a>
  );

  return (
    <>
      <h1 className="mt-6 text-center font-heading text-[26px] font-semibold tracking-[-0.01em]">
        {started ? "Happening now" : "You're booked in"}
      </h1>
      <p className="mt-1 text-center text-[13.5px] text-g500">
        {interview.title} · {interview.job_title}
      </p>

      <section
        data-testid="interview-time"
        aria-label="Your interview time"
        className="card mt-6 p-5"
      >
        {/* A book/reschedule from this page lands focus on the time heading
            and announces what just happened. */}
        <div role="status">
          {notice ? (
            <p className="mb-3 text-[13.5px] font-medium">{notice}</p>
          ) : null}
          {justDone === "rescheduled" ? (
            <p className="mb-2 text-[13.5px] font-medium">
              Rescheduled - a new invite is on its way to your email
            </p>
          ) : null}
          {start ? (
            <>
              <h2
                ref={resultRef}
                tabIndex={-1}
                className="font-heading text-[20px] font-semibold outline-none"
              >
                {dayLabel(start, localZone, true).weekday},{" "}
                {dayLabel(start, localZone, true).date}
              </h2>
              <p className="mt-1 text-[15px]">
                <span className="font-mono font-semibold">
                  {timeLabel(start, localZone)} -{" "}
                  {endTime(start, interview.duration_minutes, localZone)}
                </span>{" "}
                <span className="text-[12.5px] text-g500">
                  {zoneLabel(localZone, start)}
                </span>
              </p>
            </>
          ) : (
            <h2
              ref={resultRef}
              tabIndex={-1}
              className="font-heading text-[20px] font-semibold outline-none"
            >
              Booked
            </h2>
          )}
        </div>
        {place ? (
          <p className="mt-2 inline-flex items-center gap-1 text-[13px]">
            <MapPin aria-hidden className="h-3.5 w-3.5" />
            {place}
          </p>
        ) : null}
        <p className="mt-2 text-[13px] text-g500">
          With {interview.interviewer_display} · {interview.duration_minutes}{" "}
          minutes
        </p>
        {interviewerGap ? (
          <p
            data-testid="booked-zone-gap"
            className="mt-1 text-[12.5px] text-g500"
          >
            {interviewerFirst} is in {zoneCity(interview.timezone)} (
            {interviewerGap})
          </p>
        ) : null}
        {started ? null : (
          <p className="mt-1 text-[12.5px] text-g500">
            The invite was emailed to you and {interview.interviewer_display}.
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          {joinFirst ? [join, calendar] : [calendar, join]}
          {started ? null : (
            <>
              <button
                type="button"
                onClick={onReschedule}
                className={SECONDARY_ACTION}
              >
                Reschedule
              </button>
              {confirmingCancel ? null : (
                <button
                  type="button"
                  onClick={onAskCancel}
                  className="inline-flex h-10 items-center rounded-md px-3 text-[13.5px] font-medium text-g500 hover:bg-muted-fill/50 hover:text-danger"
                >
                  Cancel interview
                </button>
              )}
            </>
          )}
        </div>
        {confirmingCancel && !started ? (
          <div
            role="group"
            aria-labelledby="cancel-confirm-title"
            className="mt-4 rounded-md border border-edge p-4"
          >
            <p
              id="cancel-confirm-title"
              className="text-[13.5px] font-semibold"
            >
              Cancel this interview?
            </p>
            <p className="mt-1 text-[13px] text-g500">
              {interview.interviewer_display} will be told and the time is
              freed. To meet later, {interview.company_name} has to send you a
              new link.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                ref={keepItRef}
                type="button"
                onClick={onKeep}
                className="inline-flex h-10 items-center rounded-md bg-brand px-4 text-[13.5px] font-semibold text-brand-foreground hover:brightness-[0.94]"
              >
                Keep it
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className="inline-flex h-10 items-center rounded-md border border-danger/30 px-4 text-[13.5px] font-semibold text-danger hover:bg-danger-soft disabled:opacity-50"
              >
                Yes, cancel
              </button>
            </div>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
        {interview.description ? (
          <p className="mt-4 border-t border-edge pt-3 text-[13px] text-g600 italic">
            {interview.description}
          </p>
        ) : null}
      </section>

      {started ? null : (
        <p className="mt-6 text-center font-mono text-[12px] text-g500">
          Reschedule or cancel any time from this page or the invite email.
        </p>
      )}
    </>
  );
}

const SENT_NOTICE =
  "If we have an application from that address, we've emailed your links.";

/** Dead end for an unknown or replaced scheduling link. The 404 names no
 * company, so the copy stays company-neutral; the way out is the status-link
 * recovery endpoint, which mails fresh status links (the status page carries
 * the interview link) to the address on file and answers the same whether
 * or not there was an application. */
function InvalidLink({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(
      new FormData(event.currentTarget).get("email") ?? "",
    ).trim();
    setBusy(true);
    setError(null);
    publicApplications
      .requestLinks(token, email)
      .then(() => setSent(true))
      .catch((err: unknown) =>
        setError(
          err instanceof ApiError && err.status === 429
            ? "Too many tries. Wait a minute, then try again."
            : "We couldn't send that just now. Try again in a moment.",
        ),
      )
      .finally(() => setBusy(false));
  }

  return (
    <InterviewFrame>
      <div
        data-testid="interview-invalid"
        className="card mx-auto mt-6 w-full max-w-[420px] p-6 text-center"
      >
        <CalendarX2 aria-hidden className="mx-auto h-8 w-8 text-g400" />
        <h1 className="mt-3 font-heading text-lg font-semibold">
          This scheduling link isn&apos;t valid anymore
        </h1>
        <p className="mt-2 text-[13px] text-g500">
          It may have been replaced by a newer invitation. Your application is
          not affected. Enter the email you applied with and we&apos;ll send you
          fresh links, including your status page with any interview to book.
        </p>
        {sent ? (
          <p
            role="status"
            className="mt-5 rounded-md border border-edge px-4 py-3 text-[13.5px] text-foreground"
          >
            {SENT_NOTICE}
          </p>
        ) : (
          <form
            onSubmit={submit}
            className="mt-5 flex flex-col gap-3 text-left"
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">
                Email you applied with
              </span>
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                className="h-10 w-full rounded-md border-[1.5px] border-edge bg-transparent px-3 text-[14px] text-foreground"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="flex h-10 w-full items-center justify-center rounded-md bg-brand text-[14px] font-semibold text-brand-foreground hover:brightness-[0.94] disabled:bg-muted-fill disabled:text-g500 disabled:hover:brightness-100"
            >
              {busy ? "Sending..." : "Email me fresh links"}
            </button>
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
          </form>
        )}
      </div>
    </InterviewFrame>
  );
}

export default function InterviewBookingPage() {
  const { token } = useParams<{ token: string }>();
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [interview, setInterview] = useState<InterviewPublic | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  // Set by a successful book/reschedule from this page: the booked card then
  // says what just happened and takes focus (its heading sits in role=status).
  const [justDone, setJustDone] = useState<"booked" | "rescheduled" | null>(
    null,
  );
  const resultRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (justDone) resultRef.current?.focus();
  }, [justDone]);
  const [justCancelled, setJustCancelled] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const keepItRef = useRef<HTMLButtonElement | null>(null);
  const coarse = useCoarsePointer();
  const cancelledHeadingRef = useRef<HTMLHeadingElement | null>(null);

  // Mirrors `selected` into a ref so `load()` (memoized on `token` only) can
  // read the latest selection inside its promise handler without going
  // stale - state updates from a fetch stay inside the resolve callback
  // rather than a bare effect (react-hooks/set-state-in-effect).
  const selectedRef = useRef<string | null>(null);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // Request-generation guard: `load()` fires a silent re-check GET on every
  // slot pick, and confirm/reschedule/cancel are all reachable while one is
  // still in flight. Without sequencing, an older GET that resolves after a
  // newer book/reschedule/cancel response can stomp the freshly-booked
  // state back to a stale pre-booking snapshot. Every state-writing request
  // bumps this counter and captures its own value; a `.then`/`.catch` only
  // applies its result if the counter hasn't moved on since - i.e. no
  // newer request has started.
  const requestSeq = useRef(0);

  const load = useCallback(() => {
    const seq = ++requestSeq.current;
    publicInterviews
      .get(token)
      .then((data) => {
        if (seq !== requestSeq.current) return; // superseded by a newer request
        setInterview(data);
        setLoadError(false);
        // Select re-check: if a silent refetch (triggered by selecting a
        // time) shows the picked slot is gone, someone else just took it -
        // clear the selection and surface the same copy the confirm-time
        // 409 path uses, instead of only discovering it at confirm.
        if (
          selectedRef.current &&
          !data.available_slots.includes(selectedRef.current)
        ) {
          setSelected(null);
          setError("That time was just taken - please pick another.");
        }
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current) return; // superseded by a newer request
        if (err instanceof ApiError && err.status === 404) setInvalid(true);
        else setLoadError(true);
      });
  }, [token]);

  useEffect(load, [load]);
  // the tab names the company, not "Ganek"; a neutral name while unknown
  useHeldTitle(
    interview ? `Interview with ${interview.company_name}` : "Interview link",
  );

  // Re-render once when the join window opens, so "Join" becomes primary
  // without a reload.
  const bookedStart =
    interview?.status === "booked" ? interview.scheduled_start : null;
  useEffect(() => {
    if (!bookedStart) return;
    const wait = new Date(bookedStart).getTime() - JOIN_LEAD_MS - Date.now();
    if (wait <= 0 || wait > MAX_TIMEOUT_MS) return;
    const id = window.setTimeout(() => setNow(Date.now()), wait + 1000);
    return () => window.clearTimeout(id);
  }, [bookedStart]);

  // The two-step cancel lands on the safe answer; a done cancel on its heading.
  useEffect(() => {
    if (confirmingCancel) keepItRef.current?.focus();
  }, [confirmingCancel]);
  const cancelledNow = justCancelled && interview?.status === "cancelled";
  useEffect(() => {
    if (cancelledNow) cancelledHeadingRef.current?.focus();
  }, [cancelledNow]);

  function selectSlot(iso: string) {
    // Belt-and-braces alongside DayPicker's `disabled={busy}`: a write in
    // flight must not be raced by a fresh selection - see the
    // request-generation guard above for why that would drop the write's
    // own response.
    if (busy) return;
    setError(null);
    setNotice(null);
    setSelected(iso);
    load();
  }

  async function submit(action: "book" | "reschedule") {
    if (!selected) return;
    setError(null);
    setNotice(null);
    setJustDone(null);
    setBusy(true);
    const seq = ++requestSeq.current;
    try {
      const updated =
        action === "book"
          ? await publicInterviews.book(
              token,
              selected,
              localZone,
              browserHour12(),
            )
          : await publicInterviews.reschedule(
              token,
              selected,
              localZone,
              browserHour12(),
            );
      if (seq !== requestSeq.current) return; // superseded by a newer request
      setInterview(updated);
      setSelected(null);
      setRescheduling(false);
      setJustDone(action === "book" ? "booked" : "rescheduled");
    } catch (err) {
      if (seq !== requestSeq.current) return; // superseded by a newer request
      if (err instanceof ApiError && err.detail === "slot-taken") {
        setError("That time was just taken - please pick another.");
        setSelected(null);
        load();
      } else if (err instanceof ApiError && err.detail === "already-booked") {
        // booked in another tab or from the email: show that booking
        setSelected(null);
        setRescheduling(false);
        setNotice("You already booked this interview.");
        load();
      } else if (err instanceof ApiError && err.status === 409) {
        // not-booked (cancelled meanwhile) or cancelled: show the latest state
        setSelected(null);
        setRescheduling(false);
        setNotice(
          "This interview changed since you opened the page. Here is the latest.",
        );
        load();
      } else {
        setError(writeErrorCopy(err, "save"));
      }
    } finally {
      setBusy(false);
    }
  }

  async function cancelInterview() {
    setError(null);
    setNotice(null);
    setBusy(true);
    const seq = ++requestSeq.current;
    try {
      const updated = await publicInterviews.cancel(token);
      if (seq !== requestSeq.current) return; // superseded by a newer request
      setInterview(updated);
      setConfirmingCancel(false);
      setJustCancelled(true);
    } catch (err) {
      if (seq !== requestSeq.current) return; // superseded by a newer request
      if (err instanceof ApiError && err.detail === "already-happened") {
        // the interview ended meanwhile: show the past state
        setConfirmingCancel(false);
        load();
        return;
      }
      setError(writeErrorCopy(err, "cancel"));
    } finally {
      setBusy(false);
    }
  }

  if (invalid) {
    return <InvalidLink token={token} />;
  }

  const retry = () => {
    setLoadError(false);
    load();
  };

  const loadErrorBlock = (
    <div role="alert" className="card mt-6 p-6 text-center">
      <p className="font-heading text-lg font-semibold">
        We couldn&apos;t load your interview right now.
      </p>
      <p className="mt-2 text-[13px] text-g500">
        Nothing has changed with your interview. Try again in a moment.
      </p>
      <button
        type="button"
        onClick={retry}
        className="mt-4 inline-flex h-9 items-center rounded-md border border-edge px-4 text-[13.5px] font-medium hover:bg-muted-fill/50"
      >
        Retry
      </button>
    </div>
  );

  if (interview === null) {
    return (
      <InterviewFrame>
        {loadError ? (
          loadErrorBlock
        ) : (
          <div aria-busy="true" aria-label="Loading your interview">
            <div className="mx-auto h-[22px] w-28 animate-pulse rounded-sm bg-muted-fill" />
            <div className="mx-auto mt-6 h-[39px] w-72 max-w-full animate-pulse rounded-sm bg-muted-fill" />
            <div className="mx-auto mt-1 h-5 w-56 max-w-full animate-pulse rounded-sm bg-muted-fill" />
            <div className="mt-6 h-28 animate-pulse rounded-lg bg-muted-fill" />
            <div className="mt-4 h-64 animate-pulse rounded-lg bg-muted-fill" />
          </div>
        )}
      </InterviewFrame>
    );
  }

  const showGrid =
    interview.status === "pending" ||
    (interview.status === "booked" && rescheduling);
  // Not booked yet and nothing to pick: no "Pick a time", no invite promise,
  // no meeting link; the grid card holds only the way out.
  const noSlots =
    interview.status === "pending" &&
    !rescheduling &&
    interview.available_slots.length === 0;
  const beforeBooking = interview.status === "pending" && !rescheduling;
  // "Erika is in Berlin (6h ahead)" only when the two clocks differ
  // zones are read at the interview's own date, so DST shows as it will be
  const zoneAt =
    interview.scheduled_start ?? interview.available_slots[0] ?? new Date();
  const interviewerGap = zoneGap(interview.timezone, localZone, zoneAt);
  const interviewerFirst =
    interview.interviewer_display.split(/\s+/)[0] || "Your interviewer";
  const confirmButton = (shape: string) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => submit(rescheduling ? "reschedule" : "book")}
      className={`${shape} items-center rounded-md bg-brand px-5 text-[14px] font-semibold text-brand-foreground hover:brightness-[0.94] disabled:opacity-50`}
    >
      {busy
        ? rescheduling
          ? "Moving…"
          : "Booking…"
        : rescheduling
          ? "Confirm new time"
          : "Confirm interview"}
    </button>
  );

  return (
    <InterviewFrame
      style={brandStyle(interview.brand_primary, interview.brand_radius)}
    >
      <p className="flex items-center justify-center gap-2 text-center text-[13px] font-semibold">
        <CandidateCompanyMark
          name={interview.company_name}
          logoUrl={interview.logo_url}
          size={22}
        />
        {interview.company_name}
      </p>

      {loadError ? loadErrorBlock : null}

      {interview.status === "booked" && interview.completed ? (
        <div data-testid="interview-past" className="card mt-6 p-6 text-center">
          <Check aria-hidden className="mx-auto h-8 w-8 text-g400" />
          <h1 className="mt-3 font-heading text-lg font-semibold">
            {interview.scheduled_start
              ? `Your interview took place on ${
                  dayLabel(interview.scheduled_start, localZone, true).weekday
                }, ${dayLabel(interview.scheduled_start, localZone, true).date}`
              : "Your interview took place"}
          </h1>
          <p className="mt-1 text-[13.5px] text-g500">
            {interview.title} · {interview.job_title}
          </p>
          <p className="mt-3 text-[13px] text-g500">
            Your application status page shows any update from{" "}
            {interview.company_name}.
          </p>
          {interview.status_token ? (
            <a
              href={`/application/${interview.status_token}`}
              className="mt-4 inline-flex h-9 items-center rounded-md border border-edge px-4 text-[13.5px] font-medium hover:bg-muted-fill/50"
            >
              See your application status
            </a>
          ) : null}
        </div>
      ) : interview.status === "cancelled" ? (
        <div className="card mt-6 p-6 text-center">
          <CalendarX2 aria-hidden className="mx-auto h-8 w-8 text-g400" />
          {interview.cancelled_by === "candidate" ? (
            <>
              <h1
                ref={cancelledHeadingRef}
                tabIndex={-1}
                className="mt-3 font-heading text-lg font-semibold"
              >
                You cancelled this interview
              </h1>
              <p className="mt-2 text-[13.5px] text-g500">
                {interview.interviewer_display} has been told. Remove it from
                your calendar if it&apos;s still there.
              </p>
            </>
          ) : (
            <>
              <h1
                ref={cancelledHeadingRef}
                tabIndex={-1}
                className="mt-3 font-heading text-lg font-semibold"
              >
                This interview was cancelled
              </h1>
              <p className="mt-2 text-[13.5px] text-g500">
                If a new time is needed, {interview.company_name} will send you
                a fresh link.
              </p>
            </>
          )}
          {interview.status_token ? (
            <a
              href={`/application/${interview.status_token}`}
              className={`mt-4 ${SECONDARY_ACTION}`}
            >
              See your application status
            </a>
          ) : null}
        </div>
      ) : interview.status === "booked" && !rescheduling ? (
        <BookedView
          interview={interview}
          token={token}
          localZone={localZone}
          now={now}
          notice={notice}
          error={error}
          busy={busy}
          confirmingCancel={confirmingCancel}
          keepItRef={keepItRef}
          justDone={justDone}
          resultRef={resultRef}
          onReschedule={() => {
            setJustDone(null);
            setRescheduling(true);
          }}
          onAskCancel={() => setConfirmingCancel(true)}
          onKeep={() => setConfirmingCancel(false)}
          onCancel={cancelInterview}
        />
      ) : (
        <>
          <h1 className="mt-6 text-center font-heading text-[26px] font-semibold tracking-[-0.01em]">
            {rescheduling
              ? "Choose a new time"
              : noSlots
                ? "No times open yet"
                : `Pick a time, ${interview.candidate_first_name}`}
          </h1>
          <p className="mt-1 text-center text-[13.5px] text-g500">
            {interview.title} · {interview.job_title}
          </p>

          <div className="card mt-6 flex flex-wrap items-center gap-4 p-4">
            <div
              aria-hidden
              data-testid="interview-avatar"
              className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-bold text-foreground"
              style={{
                background:
                  "color-mix(in oklab, var(--brand-primary) 12%, var(--surface))",
              }}
            >
              {initials(interview.interviewer_display)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                {interview.interviewer_display}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-g500">
                <span className="inline-flex items-center gap-1">
                  <Clock aria-hidden className="h-3.5 w-3.5" />
                  {interview.duration_minutes} minutes
                </span>
                {interview.location && !noSlots ? (
                  isUrl(interview.location) && beforeBooking ? (
                    <span
                      data-testid="interview-video-call"
                      className="inline-flex items-center gap-1"
                    >
                      <Video aria-hidden className="h-3.5 w-3.5" />
                      {videoCallLabel(interview.location)}
                    </span>
                  ) : isUrl(interview.location) ? (
                    <a
                      href={interview.location}
                      className="inline-flex items-center gap-1 font-medium text-brand-text hover:underline"
                    >
                      <Link2 aria-hidden className="h-3.5 w-3.5" />
                      {interview.location.replace(/^https?:\/\//i, "")}
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <MapPin aria-hidden className="h-3.5 w-3.5" />
                      {interview.location}
                    </span>
                  )
                ) : null}
              </p>
            </div>
            <p
              data-testid="zone-note"
              className="w-full text-[12.5px] text-g500"
            >
              Times in your time zone ({zoneLabel(localZone, zoneAt)})
              {interviewerGap ? (
                <>
                  <span aria-hidden> · </span>
                  <span className="sr-only">. </span>
                  {interviewerFirst} is in {zoneCity(interview.timezone)} (
                  {interviewerGap})
                </>
              ) : null}
            </p>
            {interview.description ? (
              <p className="w-full border-t border-edge pt-3 text-[13px] text-g600 italic">
                {interview.description}
              </p>
            ) : null}
            {/* Art. 13 recipients disclosure at the touchpoint (M5.6 G1), only
                  while a confirm is still ahead; once booked the card says it was sent. */}
            {showGrid && !noSlots ? (
              <p className="w-full border-t border-edge pt-3 text-[12px] leading-[17px] text-g500">
                Confirming sends a calendar invite with your name and email to
                you and your interviewer by email.
              </p>
            ) : null}
          </div>

          {showGrid ? (
            <div className="card mt-4 p-5" aria-busy={busy}>
              {notice ? (
                <p role="status" className="mb-4 text-[13.5px] font-medium">
                  {notice}
                </p>
              ) : null}
              {rescheduling && interview.scheduled_start ? (
                <p className="mb-4 text-[13px] text-g500">
                  <span className="font-semibold text-foreground">
                    Current:{" "}
                    {slotSummary(
                      interview.scheduled_start,
                      interview.duration_minutes,
                      localZone,
                    )}
                  </span>
                  . It stays until you confirm a new one.
                </p>
              ) : null}
              <DayPicker
                interview={interview}
                localZone={localZone}
                selected={selected}
                onSelect={selectSlot}
                busy={busy}
              />
              {error ? (
                <p role="alert" className="mt-4 text-sm text-danger">
                  {error}
                </p>
              ) : null}
              {interview.available_slots.length > 0 ? (
                <p
                  data-testid="interview-none-suit"
                  className="mt-4 text-[12.5px] text-g500"
                >
                  None of these work? Reply to the email from{" "}
                  {interview.company_name} and they will find another time.
                </p>
              ) : null}
              {/* Live region stays mounted so the summary is announced when it appears. */}
              <div aria-live="polite">
                {selected && coarse ? (
                  <>
                    {/* Room under the grid so the pinned bar never covers its end. */}
                    <div aria-hidden className="h-28" />
                    <div
                      data-testid="interview-confirm-bar"
                      className="fixed inset-x-0 bottom-0 z-30 border-t border-edge bg-surface pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pl-[calc(1rem+env(safe-area-inset-left))] pr-[calc(1rem+env(safe-area-inset-right))]"
                    >
                      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-2">
                        <p className="text-[13.5px]">
                          <span className="font-semibold">
                            {slotSummary(
                              selected,
                              interview.duration_minutes,
                              localZone,
                            )}
                          </span>{" "}
                          <span className="font-mono text-[11.5px] text-g500">
                            {zoneLabel(localZone, selected)}
                          </span>
                        </p>
                        {confirmButton("flex h-11 w-full justify-center")}
                      </div>
                    </div>
                  </>
                ) : selected ? (
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-edge pt-4">
                    <p className="text-[13.5px]">
                      <span className="font-semibold">
                        {slotSummary(
                          selected,
                          interview.duration_minutes,
                          localZone,
                        )}
                      </span>{" "}
                      <span className="font-mono text-[11.5px] text-g500">
                        {zoneLabel(localZone, selected)}
                      </span>
                    </p>
                    {confirmButton("inline-flex h-10")}
                  </div>
                ) : null}
              </div>
              {rescheduling ? (
                <button
                  type="button"
                  onClick={() => {
                    setRescheduling(false);
                    setSelected(null);
                  }}
                  className="mt-3 text-[12.5px] text-g500 hover:underline"
                >
                  Never mind, keep the current time
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
      {interview.privacy_url ? (
        <CandidatePrivacyLine
          companyName={interview.company_name}
          href={interview.privacy_url}
          className="mt-10 text-center"
        />
      ) : null}
    </InterviewFrame>
  );
}
