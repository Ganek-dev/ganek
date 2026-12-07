import { describe, expect, it } from "vitest";

import { initials } from "./initials";

describe("initials", () => {
  it("uses the display name when there is one", () => {
    expect(initials("grumpy@acme.dev", "Grace Hopper")).toBe("GH");
    expect(initials("grumpy@acme.dev", "  madonna ")).toBe("MA");
  });

  it("falls back to the email's local part", () => {
    expect(initials("grumpy@acme.dev")).toBe("GR");
    expect(initials("grumpy.miner@acme.dev", "  ")).toBe("GM");
    expect(initials("max_power@acme.dev", null)).toBe("MP");
  });
});
