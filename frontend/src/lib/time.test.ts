import { describe, expect, it } from "vitest";

import {
  ageInWords,
  dayPart,
  relativeAge,
  relativeTime,
  shortTime,
  zoneCity,
  zoneGap,
  zoneOffsetMinutes,
} from "./time";

describe("relativeTime", () => {
  const now = new Date("2026-08-17T12:00:00Z");

  it("buckets ages like the cards it replaced", () => {
    expect(relativeTime("2026-08-17T11:59:30Z", now)).toBe("just now");
    expect(relativeTime("2026-08-17T11:55:00Z", now)).toBe("5m ago");
    expect(relativeTime("2026-08-17T09:00:00Z", now)).toBe("3h ago");
    expect(relativeTime("2026-08-15T12:00:00Z", now)).toBe("2d ago");
    expect(relativeTime("2026-07-27T12:00:00Z", now)).toBe("3w ago");
  });

  it("never goes negative on clock skew", () => {
    expect(relativeTime("2026-08-17T12:00:05Z", now)).toBe("just now");
  });
});

describe("formatDay", () => {
  it("formats day, short month and year", async () => {
    const { formatDay } = await import("./time");
    expect(formatDay(new Date(2026, 9, 31, 12, 0).toISOString())).toBe("31 Oct 2026");
  });
});

describe("shortDay", () => {
  it("formats day and short month, day first, in the given locale", async () => {
    const { shortDay } = await import("./time");
    const day = new Date(2026, 11, 6, 12, 0);
    expect(shortDay(day.toISOString())).toBe("6 Dec");
    expect(shortDay(day, "de-DE")).toMatch(/^6\. Dez/);
  });
});

describe("shortTime", () => {
  it("formats a time of day and is empty for anything unusable", () => {
    expect(shortTime("2026-11-08T17:13:00Z")).toMatch(/^\d{2}:\d{2}$/);
    expect(shortTime("not a date")).toBe("");
    expect(shortTime(undefined)).toBe("");
  });
});

describe("relativeAge", () => {
  const now = new Date("2026-10-24T12:00:00Z");
  it.each([
    ["2026-10-24T11:59:30Z", { unit: "now", n: 0 }],
    ["2026-10-24T11:55:00Z", { unit: "m", n: 5 }],
    ["2026-10-24T09:00:00Z", { unit: "h", n: 3 }],
    ["2026-10-21T12:00:00Z", { unit: "d", n: 3 }],
    ["2026-10-03T12:00:00Z", { unit: "w", n: 3 }],
  ])("%s", (iso, expected) => {
    expect(relativeAge(iso, now)).toEqual(expected);
  });
});

describe("ageInWords", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

  it("spells out the unit and handles one", () => {
    expect(ageInWords(ago(10_000), now)).toBe("just now");
    expect(ageInWords(ago(3_600_000), now)).toBe("1 hour ago");
    expect(ageInWords(ago(2 * 3_600_000), now)).toBe("2 hours ago");
    expect(ageInWords(ago(4 * 86_400_000), now)).toBe("4 days ago");
    expect(ageInWords(ago(14 * 86_400_000), now)).toBe("2 weeks ago");
  });
});

describe("candidate time zones", () => {
  const winter = "2027-01-05T12:00:00Z";
  const summer = "2026-07-05T12:00:00Z";

  it("reads the city from an IANA name", () => {
    expect(zoneCity("America/New_York")).toBe("New York");
    expect(zoneCity("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
    expect(zoneCity("UTC")).toBe("UTC");
  });

  it("measures offsets at the given date, DST included", () => {
    expect(zoneOffsetMinutes("Europe/Berlin", winter)).toBe(60);
    expect(zoneOffsetMinutes("Europe/Berlin", summer)).toBe(120);
    expect(zoneOffsetMinutes("America/New_York", winter)).toBe(-300);
    expect(zoneOffsetMinutes("Asia/Kolkata", winter)).toBe(330);
  });

  it("words the gap between two zones", () => {
    expect(zoneGap("Europe/Berlin", "America/New_York", winter)).toBe("6h ahead");
    expect(zoneGap("America/New_York", "Europe/Berlin", winter)).toBe("6h behind");
    expect(zoneGap("Asia/Kolkata", "Europe/Berlin", winter)).toBe("4h 30m ahead");
    expect(zoneGap("Europe/Berlin", "Europe/Paris", winter)).toBe("");
  });

  it("splits the day into morning, afternoon and evening", () => {
    expect(dayPart("2027-01-05T11:59:00Z", "UTC")).toBe("Morning");
    expect(dayPart("2027-01-05T12:00:00Z", "UTC")).toBe("Afternoon");
    expect(dayPart("2027-01-05T17:00:00Z", "UTC")).toBe("Evening");
    expect(dayPart("2027-01-05T17:00:00Z", "America/New_York")).toBe("Afternoon");
  });

  it("marks night hours as Early (before 07:00) and Late (from 22:00)", () => {
    expect(dayPart("2027-01-05T06:59:00Z", "UTC")).toBe("Early");
    expect(dayPart("2027-01-05T07:00:00Z", "UTC")).toBe("Morning");
    expect(dayPart("2027-01-05T21:59:00Z", "UTC")).toBe("Evening");
    expect(dayPart("2027-01-05T22:00:00Z", "UTC")).toBe("Late");
    // 08:00 UTC is 03:00 in New York in January
    expect(dayPart("2027-01-05T08:00:00Z", "America/New_York")).toBe("Early");
  });
});
