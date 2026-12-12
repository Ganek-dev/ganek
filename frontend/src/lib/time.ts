/** Compact relative age for admin surfaces ("just now", "5m ago", "3h ago",
 * "2d ago", "3w ago"). Was copy-pasted into four components before M5.7 H5. */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const { unit, n } = relativeAge(iso, now);
  if (unit === "now") return "just now";
  return `${n}${unit} ago`;
}

export type RelativeAge = { unit: "now" | "m" | "h" | "d" | "w"; n: number };

/** The unit and count behind `relativeTime`, for callers that word it in
 * another language (`formatAge` in lib/i18n/locale). */
export function relativeAge(iso: string, now: Date = new Date()): RelativeAge {
  const seconds = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);
  if (seconds < 90) return { unit: "now", n: 0 };
  if (seconds < 3600) return { unit: "m", n: Math.round(seconds / 60) };
  if (seconds < 86400) return { unit: "h", n: Math.round(seconds / 3600) };
  const days = Math.round(seconds / 86400);
  if (days < 7) return { unit: "d", n: days };
  return { unit: "w", n: Math.round(days / 7) };
}

/** Spelled-out relative age for reviewer copy ("just now", "1 hour ago",
 * "4 days ago", "2 weeks ago"). */
export function ageInWords(iso: string, now: Date = new Date()): string {
  const { unit, n } = relativeAge(iso, now);
  if (unit === "now") return "just now";
  const word = { m: "minute", h: "hour", d: "day", w: "week" }[unit];
  return `${n} ${word}${n === 1 ? "" : "s"} ago`;
}

/** "6 Dec": day and short month, no year, in `intlLocale` (day-first English
 * unless told otherwise). Local time of the viewer. */
export function shortDay(value: string | Date, intlLocale = "en-GB"): string {
  return new Date(value).toLocaleDateString(intlLocale, {
    day: "numeric",
    month: "short",
  });
}

/** "31 Oct 2026". Local time of the viewer. */
export function formatDay(iso: string, intlLocale = "en-GB"): string {
  return new Date(iso).toLocaleDateString(intlLocale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "3 Nov 2026, 10:00", in `timeZone` when given (and valid), else the
 * viewer's local time. */
export function formatDateTime(
  iso: string,
  timeZone?: string,
  intlLocale = "en-GB",
): string {
  const opts: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  };
  const date = new Date(iso);
  try {
    return date.toLocaleString(intlLocale, { ...opts, timeZone });
  } catch {
    return date.toLocaleString(intlLocale, opts);
  }
}

/** "18:13", local time of the viewer; "" for a missing or unparseable value. */
export function shortTime(value: unknown): string {
  if (typeof value !== "string") return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ---- candidate-facing time zones (card "Interview times read right for a
// candidate abroad"). One helper set for the interview and status pages, so
// a zone is always named the same way: the city from the IANA name plus the
// short name the viewer's locale uses ("New York, EST").

/** "10:00 AM" or "10:00", in the viewer's locale and its own hour cycle. */
export function localClock(iso: string, timeZone?: string): string {
  const date = new Date(iso);
  try {
    return date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    });
  } catch {
    return date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
}

/** Whether the viewer's locale reads a 12-hour clock ("9:00 AM"); undefined
 * when the browser does not say. Sent with a booking so the candidate's
 * mails use the same clock as the page. */
export function browserHour12(): boolean | undefined {
  try {
    const cycle = new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
    }).resolvedOptions().hourCycle;
    if (!cycle) return undefined;
    return cycle === "h11" || cycle === "h12";
  } catch {
    return undefined;
  }
}

/** "New York" from "America/New_York"; the raw name when it has no city. */
export function zoneCity(timeZone: string): string {
  const last = timeZone.split("/").pop() ?? timeZone;
  return last.replace(/_/g, " ");
}

/** "EST", "GMT+1": the short zone name the viewer's locale uses at `at`. */
export function zoneShortName(
  timeZone: string,
  at: string | Date = new Date(),
): string {
  try {
    const parts = new Intl.DateTimeFormat(undefined, {
      timeZone,
      timeZoneName: "short",
    }).formatToParts(new Date(at));
    return parts.find((p) => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}

/** "New York, EST": the one way a candidate page names a zone. */
export function zoneLabel(
  timeZone: string,
  at: string | Date = new Date(),
): string {
  const short = zoneShortName(timeZone, at);
  const city = zoneCity(timeZone);
  return short && short !== city ? `${city}, ${short}` : city;
}

/** Minutes `timeZone` is ahead of UTC at `at` (negative when behind). */
export function zoneOffsetMinutes(
  timeZone: string,
  at: string | Date = new Date(),
): number {
  const date = new Date(at);
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    }).formatToParts(date);
    const get = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);
    const asUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    );
    return Math.round(
      (asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000,
    );
  } catch {
    return 0;
  }
}

/** "6h ahead", "5h 30m behind", or "" when both zones read the same clock. */
export function zoneGap(
  theirZone: string,
  yourZone: string,
  at: string | Date = new Date(),
): string {
  const diff =
    zoneOffsetMinutes(theirZone, at) - zoneOffsetMinutes(yourZone, at);
  if (diff === 0) return "";
  const abs = Math.abs(diff);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  const span = [hours ? `${hours}h` : "", minutes ? `${minutes}m` : ""]
    .filter(Boolean)
    .join(" ");
  return `${span} ${diff > 0 ? "ahead" : "behind"}`;
}

export type DayPart = "Early" | "Morning" | "Afternoon" | "Evening" | "Late";

/** Before 07:00 is Early, then before noon Morning, noon to 17:00
 * Afternoon, 17:00 to 22:00 Evening and from 22:00 Late, read on the clock
 * of `timeZone`. Early and Late mark night-time hours for a candidate far
 * from the interviewer. */
export function dayPart(iso: string, timeZone?: string): DayPart {
  let hour: number;
  try {
    hour = Number(
      new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        hourCycle: "h23",
        timeZone,
      }).format(new Date(iso)),
    );
  } catch {
    hour = new Date(iso).getHours();
  }
  if (hour < 7) return "Early";
  if (hour < 12) return "Morning";
  if (hour < 17) return "Afternoon";
  if (hour < 22) return "Evening";
  return "Late";
}
