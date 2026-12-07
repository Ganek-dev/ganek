import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { ActivityItem } from "@/lib/api";

import { ACTIVITY_FALLBACK, activityCopy } from "./activity-copy";

/** The backend's event-type list, read from the one place it is defined, so
 * a type added there without copy here fails this test. */
const BACKEND_TYPES = Array.from(
  readFileSync(join(process.cwd(), "../backend/app/services/activity.py"), "utf8").matchAll(
    /^[A-Z][A-Z_]* = "([a-z_]+\.[a-z_]+)"/gm,
  ),
  (match) => match[1],
);

function item(type: string, extra: Partial<ActivityItem> = {}): ActivityItem {
  return {
    id: "a1",
    type,
    payload: {},
    actor_email: null,
    application_id: null,
    created_at: "2026-12-06T10:00:00Z",
    ...extra,
  };
}

const RAW_KEY = /[a-z_]+\.[a-z_]+/;

describe("activityCopy", () => {
  it("reads the backend event-type list", () => {
    expect(BACKEND_TYPES.length).toBeGreaterThanOrEqual(40);
    expect(BACKEND_TYPES).toContain("scorecard.dismissed");
    expect(new Set(BACKEND_TYPES).size).toBe(BACKEND_TYPES.length);
  });

  it.each(BACKEND_TYPES)("has its own words for %s, bare or filled", (type) => {
    const variants = [
      item(type),
      item(type, {
        actor_email: "grumpy@acme.dev",
        actor_name: "Grumpy Miner",
        candidate_name: "Marta Vidal",
        application_id: "app1",
      }),
    ];
    for (const variant of variants) {
      const copy = activityCopy(variant);
      expect(copy).not.toBe(ACTIVITY_FALLBACK);
      expect(copy).not.toMatch(RAW_KEY);
      expect(copy).not.toMatch(/undefined|null|NaN|\(s\)|@/);
      expect(copy).not.toMatch(/[\u2013\u2014]/);
      expect(copy.trim()).toBe(copy);
      expect(copy).not.toMatch(/ {2}|\(\)|: ?$/);
    }
  });

  it("falls back to plain words for a type it does not know", () => {
    expect(activityCopy(item("something.new"))).toBe("Workspace update");
  });

  it("names the actor by display name, never by email", () => {
    const copy = activityCopy(
      item("stage.changed", {
        actor_email: "grumpy@acme.dev",
        actor_name: "Grumpy Miner",
        candidate_name: "Marta Vidal",
        payload: { from: "new", to: "screening" },
      }),
    );
    expect(copy).toBe("Grumpy Miner moved Marta Vidal from New to Screening");
    // an email alone (older API) is not shown
    expect(
      activityCopy(item("quiz.reissued", { actor_email: "grumpy@acme.dev" })),
    ).toBe("Assessment re-issued for a candidate");
  });

  it("names the candidate on quiz and stage events and keeps the score a plain number", () => {
    expect(
      activityCopy(item("quiz.finished", { candidate_name: "Marta Vidal", payload: { score: 0.85 } })),
    ).toBe("Marta Vidal completed the assessment - 85%");
    expect(
      activityCopy(item("quiz.finished", { candidate_name: "Marta Vidal", payload: { score: 0.2 } })),
    ).toBe("Marta Vidal completed the assessment - 20%");
    expect(
      activityCopy(
        item("stage.changed", { candidate_name: "Marta Vidal", payload: { from: "new", to: "withdrawn" } }),
      ),
    ).toBe("Marta Vidal withdrew");
    expect(
      activityCopy(
        item("scorecard.submitted", {
          candidate_name: "Marta Vidal",
          payload: { reviewer_label: "Jonas Weber" },
        }),
      ),
    ).toBe("Jonas Weber submitted a scorecard on Marta Vidal");
    expect(activityCopy(item("scorecard.dismissed", { candidate_name: "Marta Vidal" }))).toBe(
      "Scorecard request on Marta Vidal withdrawn",
    );
  });

  it("uses real plurals", () => {
    expect(activityCopy(item("candidate.erased", { payload: { applications: 1 } }))).toBe(
      "Candidate data erased (1 application)",
    );
    expect(activityCopy(item("candidate.erased", { payload: { applications: 2 } }))).toBe(
      "Candidate data erased (2 applications)",
    );
    expect(
      activityCopy(
        item("applications.exported", { actor_name: "Grumpy Miner", payload: { rows: 1, format: "csv" } }),
      ),
    ).toBe("Grumpy Miner exported 1 applicant as CSV");
    expect(
      activityCopy(item("access_log.exported", { actor_name: "Grumpy Miner", payload: { rows: 12 } })),
    ).toBe("Grumpy Miner exported the access log (12 rows)");
    expect(activityCopy(item("retention.purged", { payload: { applications: 1 } }))).toBe(
      "Retention purge removed 1 application",
    );
  });
});
