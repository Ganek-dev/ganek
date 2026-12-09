import { describe, expect, it } from "vitest";

import { homePath, isReviewNext, reviewerHome, safeNext } from "./home";

const ID = "3f2c9a1e-5b7d-4c2a-9e8f-1a2b3c4d5e6f";

describe("safeNext", () => {
  it.each(["/invite/abc.def-1", "/review", `/review/${ID}`, "/review/account"])(
    "accepts %s",
    (value) => expect(safeNext(value)).toBe(value),
  );

  it.each([
    null,
    "",
    "//evil.example",
    "https://evil.example/review",
    "/review/../admin",
    `/review/${ID}/../../admin`,
    "/review/not-a-uuid",
    `/review/${ID}?x=1`,
    "/admin/settings",
  ])("rejects %s", (value) => expect(safeNext(value)).toBeNull());
});

describe("isReviewNext", () => {
  it("is true only for reviewer pages", () => {
    expect(isReviewNext(`/review/${ID}`)).toBe(true);
    expect(isReviewNext("/review")).toBe(true);
    expect(isReviewNext("/invite/abc")).toBe(false);
    expect(isReviewNext(null)).toBe(false);
  });
});

describe("reviewerHome", () => {
  it("maps a staff scorecard link to the candidate's review page", () => {
    expect(reviewerHome(`?selected=${ID}&scorecard=1`)).toBe(`/review/${ID}`);
  });

  it("falls back to the queue without a usable id", () => {
    expect(reviewerHome("")).toBe("/review");
    expect(reviewerHome("?selected=../admin")).toBe("/review");
  });
});

describe("homePath", () => {
  it("sends reviewers to /review and staff to /admin", () => {
    expect(homePath({ role: "reviewer" })).toBe("/review");
    expect(homePath({ role: "admin" })).toBe("/admin");
  });
});
