import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// the real public-api, with the server-only guard and the request headers stubbed
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: () =>
    Promise.resolve(new Headers({ "x-forwarded-for": "203.0.113.7" })),
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import { clearKnownCompanies, publicApi } from "@/lib/public-api";

import CompanyCareersPage, { generateMetadata } from "./page";

const props = {
  params: Promise.resolve({ slug: "acme" }),
  searchParams: Promise.resolve({}),
};

const company = {
  slug: "acme",
  name: "ACME Ganek",
  description: "",
  logo_url: null,
  website: null,
  socials: {},
  theme: {},
};

function backend(status: number) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: status < 400,
      status,
      json: () => Promise.resolve({ company, jobs: [] }),
    }),
  );
}

describe("careers page on a busy backend", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearKnownCompanies();
  });

  it("renders the calm busy state with the company header and a title", async () => {
    backend(200);
    await publicApi.companyPage("acme"); // an earlier render, the company is known
    backend(429);
    render(await CompanyCareersPage(props));
    expect(
      screen.getByRole("heading", { name: "Busy right now" }),
    ).toBeInTheDocument();
    expect(screen.getByText("ACME Ganek")).toBeInTheDocument();
    expect(screen.getByText(/Try again in a minute/)).toBeInTheDocument();
    // an empty href reloads this very page, query and custom domain kept
    expect(screen.getByText("Try again").closest("a")?.getAttribute("href")).toBe("");
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    const meta = await generateMetadata(props);
    expect(meta.title).toBe("Busy right now - ACME Ganek");
    expect(meta.robots).toEqual({ index: false, follow: false });
  });

  it("keeps a non-empty title and the ganek frame when the company is unknown", async () => {
    backend(503);
    render(await CompanyCareersPage(props));
    expect(
      screen.getByRole("heading", { name: "Busy right now" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("ACME Ganek")).toBeNull();
    expect((await generateMetadata(props)).title).toBe("Busy right now");
  });
});
