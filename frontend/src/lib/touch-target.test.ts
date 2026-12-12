import { describe, expect, it } from "vitest";

import {
  CANDIDATE_PRIMARY_ACTION,
  CANDIDATE_SECONDARY_ACTION,
  TOUCH_TARGET,
  TOUCH_TEXT_LINK,
} from "./touch-target";

describe("candidate touch targets", () => {
  it("grows a control to 44px on a coarse pointer", () => {
    expect(TOUCH_TARGET).toBe("pointer-coarse:min-h-11");
  });

  it("grows an inline link's hit area, not its line", () => {
    expect(TOUCH_TEXT_LINK).toMatch(/^pointer-coarse:py-/);
    expect(TOUCH_TEXT_LINK).not.toMatch(/min-h|h-11/);
  });

  it.each([
    ["primary", CANDIDATE_PRIMARY_ACTION],
    ["secondary", CANDIDATE_SECONDARY_ACTION],
  ])("the %s candidate action carries the 44px touch rule", (_, cls) => {
    expect(cls.split(" ")).toContain(TOUCH_TARGET);
    // Desktop keeps the compact 36px size.
    expect(cls.split(" ")).toContain("h-9");
  });
});
