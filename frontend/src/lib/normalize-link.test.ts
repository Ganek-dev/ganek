import { describe, expect, it } from "vitest";

import { normalizeLink } from "./normalize-link";

describe("normalizeLink", () => {
  it("returns null for a blank field", () => {
    expect(normalizeLink("")).toBeNull();
    expect(normalizeLink("   ")).toBeNull();
  });

  it("adds https:// when the scheme was left out", () => {
    expect(normalizeLink("github.com/me")).toBe("https://github.com/me");
    expect(normalizeLink(" www.linkedin.com/in/jane ")).toBe("https://www.linkedin.com/in/jane");
  });

  it("keeps an address that already has a scheme", () => {
    expect(normalizeLink("https://github.com/me")).toBe("https://github.com/me");
    expect(normalizeLink("http://example.com")).toBe("http://example.com");
  });

  it("rejects what is not a web address", () => {
    expect(normalizeLink("me")).toBe("invalid");
    expect(normalizeLink("my profile.com")).toBe("invalid");
    expect(normalizeLink("javascript:alert(1)")).toBe("invalid");
    expect(normalizeLink("mailto:jane@example.com")).toBe("invalid");
  });
});
