import { beforeEach, describe, expect, it, vi } from "vitest";

const { singlePrivacy } = vi.hoisted(() => ({ singlePrivacy: vi.fn() }));

vi.mock("@/lib/public-api", () => ({
  publicApi: { singlePrivacy },
  // the busy fallback is covered in busy-state.test.tsx
  orBusy: (work: () => Promise<unknown>) => work(),
  knownCompany: () => null,
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import { generateMetadata } from "./page";

describe("single-mode privacy notice metadata", () => {
  beforeEach(() => vi.clearAllMocks());

  it("names the company in the tab title", async () => {
    singlePrivacy.mockResolvedValue({ company_name: "ACME Ganek" });
    const meta = await generateMetadata();
    expect(meta.title).toBe("Privacy notice - ACME Ganek");
    expect(meta.robots).toEqual({ index: false });
  });

  it("keeps a plain title when there is no notice", async () => {
    singlePrivacy.mockResolvedValue(null);
    const meta = await generateMetadata();
    expect(meta.title).toBe("Privacy notice");
  });
});
