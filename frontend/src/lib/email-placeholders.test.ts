import { describe, expect, it } from "vitest";

import { placeholderHelp, placeholderIssue, suggestPlaceholder } from "./email-placeholders";

describe("placeholderHelp", () => {
  it("lists the computed phrase's possible values", () => {
    expect(placeholderHelp("expires_phrase").example).toContain("in 3 days");
    expect(placeholderHelp("days_left_phrase").example).toContain("1 day left");
    expect(placeholderHelp("candidate_first_name").label).toBe("Candidate first name");
  });

  it("falls back to the name itself", () => {
    expect(placeholderHelp("made_up")).toEqual({ label: "made_up", example: "" });
  });
});

const VALID = ["candidate_name", "candidate_first_name", "job_title", "company_name"];

describe("placeholderIssue", () => {
  it("passes complete placeholders", () => {
    expect(placeholderIssue("body", "Hi {{candidate_name}} at {{ company_name }}", VALID)).toBeNull();
  });

  it("names an unclosed placeholder and a stray closing pair", () => {
    expect(placeholderIssue("body", "{{job_title Thank you", VALID)?.message).toBe(
      "Unclosed placeholder in the body near {{job_title",
    );
    expect(placeholderIssue("subject", "Thanks for applying }} today", VALID)?.message).toBe(
      "Stray }} in the subject near applying }}",
    );
  });

  it("suggests the nearest valid name for an unknown one", () => {
    expect(placeholderIssue("body", "Hi {{first_name}}", VALID)).toEqual({
      kind: "unknown",
      message: "Unknown placeholder: first_name",
      token: "{{first_name}}",
      suggestion: "candidate_first_name",
    });
    expect(suggestPlaceholder("job_tilte", VALID)).toBe("job_title");
    expect(suggestPlaceholder("salary", VALID)).toBeNull();
  });
});
