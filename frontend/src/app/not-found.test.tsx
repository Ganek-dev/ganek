import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchInstanceInfo, cookieHas } = vi.hoisted(() => ({
  fetchInstanceInfo: vi.fn(),
  cookieHas: vi.fn(),
}));

vi.mock("@/lib/public-api", () => ({ fetchInstanceInfo }));
vi.mock("next/headers", () => ({ cookies: async () => ({ has: cookieHas }) }));

import CareersNotFound from "./c/[slug]/not-found";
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
        "This careers page doesn't exist or has moved. Check the link in the job ad.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("single mode: points back at the careers page", async () => {
    fetchInstanceInfo.mockResolvedValue(info("single"));
    render(await CareersNotFound());
    expect(screen.getByText(/doesn't exist or has moved/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See open positions" })).toHaveAttribute("href", "/");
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
