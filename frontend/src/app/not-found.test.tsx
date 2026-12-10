import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchInstanceInfo, cookieHas, companyPage, singleCompanyPage } = vi.hoisted(() => ({
  fetchInstanceInfo: vi.fn(),
  cookieHas: vi.fn(),
  companyPage: vi.fn(),
  singleCompanyPage: vi.fn(),
}));

vi.mock("@/lib/public-api", () => ({
  fetchInstanceInfo,
  publicApi: { companyPage, singleCompanyPage },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ has: cookieHas }) }));

import CareersNotFound, { generateMetadata } from "./c/[slug]/not-found";
import NotFound from "./not-found";

const info = (mode: "single" | "multi") => ({ mode, demo: false, cvMaxSizeMb: null });

beforeEach(() => {
  vi.clearAllMocks();
  cookieHas.mockReturnValue(false);
});

describe("careers not-found (/c/{slug})", () => {
  it("multi mode: candidate copy and no link at all", async () => {
    fetchInstanceInfo.mockResolvedValue(info("multi"));
    render(await CareersNotFound());
    expect(screen.getByRole("heading", { name: "Careers page not found" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "This careers page doesn't exist or has moved. Open the link in the email from the company, or search the company's own site.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("single mode: points back at the careers page and names the company", async () => {
    fetchInstanceInfo.mockResolvedValue(info("single"));
    singleCompanyPage.mockResolvedValue({ company: { name: "ACME" }, jobs: [] });
    render(await CareersNotFound());
    expect(screen.getByText(/doesn't exist or has moved/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "See open positions at ACME" }),
    ).toHaveAttribute("href", "/");
  });

  it("single mode without a company yet: a plain link", async () => {
    fetchInstanceInfo.mockResolvedValue(info("single"));
    singleCompanyPage.mockResolvedValue(null);
    render(await CareersNotFound());
    expect(screen.getByRole("link", { name: "See open positions" })).toHaveAttribute("href", "/");
  });
});

describe("careers not-found tab title", () => {
  const params = Promise.resolve({ slug: "acme" });

  it("a live company means its job is gone: the tab names the company", async () => {
    companyPage.mockResolvedValue({ company: { name: "ACME" }, jobs: [] });
    const meta = await generateMetadata({ params });
    expect(meta.title).toBe("Role no longer open - ACME");
    expect(companyPage).toHaveBeenCalledWith("acme");
  });

  it("an unknown company: the tab says what is missing", async () => {
    companyPage.mockResolvedValue(null);
    const meta = await generateMetadata({ params });
    expect(meta.title).toBe("Careers page not found");
  });
});

describe("global not-found", () => {
  it("multi mode: a signed-out visitor gets no link to the recruiter app", async () => {
    fetchInstanceInfo.mockResolvedValue(info("multi"));
    render(await NotFound());
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(cookieHas).toHaveBeenCalledWith("ganek_session");
  });

  it("multi mode: a signed-in recruiter keeps the homepage link", async () => {
    fetchInstanceInfo.mockResolvedValue(info("multi"));
    cookieHas.mockReturnValue(true);
    render(await NotFound());
    expect(screen.getByRole("link", { name: "Go to the homepage" })).toHaveAttribute("href", "/");
  });

  it("single mode: the homepage is the careers page, so the link stays", async () => {
    fetchInstanceInfo.mockResolvedValue(info("single"));
    render(await NotFound());
    expect(screen.getByRole("link", { name: "Go to the homepage" })).toHaveAttribute("href", "/");
  });

  it("speaks plainly, not in developer terms", async () => {
    fetchInstanceInfo.mockResolvedValue(info("multi"));
    render(await NotFound());
    expect(screen.queryByText(/subdomains/)).toBeNull();
  });
});
