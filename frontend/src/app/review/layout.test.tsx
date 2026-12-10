import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, api, companyApi, stats } from "@/lib/api";

import { LOCALE_STORAGE_KEY } from "@/lib/i18n/locale";

import ReviewLayout from "./layout";

const replace = vi.fn();
const nav = vi.hoisted(() => ({ pathname: "/review" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => nav.pathname,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      me: vi.fn(),
      logout: vi.fn(),
      providers: vi.fn(),
    },
    companyApi: { ...original.companyApi, summary: vi.fn(), get: vi.fn(), usage: vi.fn() },
    stats: { overview: vi.fn() },
  };
});

const mockedApi = vi.mocked(api);
const mockedCompany = vi.mocked(companyApi);

const reviewer = {
  id: "u2",
  company_id: "c1",
  email: "max@acme.example",
  has_password: true,
  role: "reviewer" as const,
  display_name: "Max Berger",
  display_label: "Max Berger",
};

describe("ReviewLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    nav.pathname = "/review";
    document.title = "Ganek";
    mockedApi.me.mockResolvedValue(reviewer);
    mockedApi.logout.mockResolvedValue(undefined);
    mockedCompany.summary.mockResolvedValue({
      slug: "acme",
      name: "Acme Labs",
      mode: "single",
      screening_questions: [],
      scorecard_template: [],
    });
  });

  it("renders the company, the title and the account menu with no admin nav", async () => {
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    expect(await screen.findByText("page content")).toBeInTheDocument();
    expect(await screen.findByText("Acme Labs")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Your candidates" })).toHaveAttribute(
      "href",
      "/review",
    );
    for (const name of ["Dashboard", "Jobs", "Applicants", "Team", "Settings"]) {
      expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    }
    // a reviewer may only call me and company summary from the shell
    expect(vi.mocked(stats.overview)).not.toHaveBeenCalled();
    expect(mockedApi.providers).not.toHaveBeenCalled();
    expect(mockedCompany.get).not.toHaveBeenCalled();
    expect(mockedCompany.usage).not.toHaveBeenCalled();
  });

  it("offers account and sign out in the menu", async () => {
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    await userEvent.click(await screen.findByRole("button", { name: /Max Berger/ }));
    expect(await screen.findByRole("menuitem", { name: "Account" })).toHaveAttribute(
      "href",
      "/review/account",
    );
    await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(mockedApi.logout).toHaveBeenCalled());
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });

  it("closes the account menu on Escape and gives focus back to the trigger", async () => {
    const user = userEvent.setup();
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    const trigger = await screen.findByRole("button", { name: /Max Berger/ });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    await user.click(trigger);
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitem")).toHaveLength(2);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("makes the Wordmark the home link and marks the list link as the current page", async () => {
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    expect(await screen.findByRole("link", { name: "Ganek home" })).toHaveAttribute(
      "href",
      "/review",
    );
    expect(screen.getByRole("link", { name: "Your candidates" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("does not mark the list link current on the account page", async () => {
    nav.pathname = "/review/account";
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    expect(await screen.findByRole("link", { name: "Your candidates" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it.each([
    ["/review", "Your candidates - Ganek"],
    ["/review/account", "Account - Ganek"],
  ])("titles the tab on %s", async (pathname, title) => {
    nav.pathname = pathname;
    const { unmount } = render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    await waitFor(() => expect(document.title).toBe(title));
    unmount();
    expect(document.title).toBe("Ganek");
  });

  it("leaves a scorecard's tab title to the scorecard page", async () => {
    nav.pathname = "/review/3f2c9a1e-5b7d-4c2a-9e8f-1a2b3c4d5e6f";
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    await screen.findByText("page content");
    expect(document.title).toBe("Ganek");
  });

  it("shows the header frame while the session loads", async () => {
    mockedApi.me.mockReturnValue(new Promise(() => {}));
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByTestId("review-header-skeleton")).toBeInTheDocument();
    expect(screen.queryByText("page content")).not.toBeInTheDocument();
  });

  it("redirects a staff session to /admin without rendering the page", async () => {
    mockedApi.me.mockResolvedValue({ ...reviewer, role: "member" });
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
    expect(screen.queryByText("page content")).not.toBeInTheDocument();
    expect(mockedCompany.summary).not.toHaveBeenCalled();
  });

  it("redirects a signed-out visitor to /login", async () => {
    mockedApi.me.mockRejectedValue(new ApiError(401, "Not authenticated"));
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });

  it("keeps the candidate deep link when sending a signed-out visitor to /login", async () => {
    mockedApi.me.mockRejectedValue(new ApiError(401, "Not authenticated"));
    window.history.pushState({}, "", "/review/3f2c9a1e-5b7d-4c2a-9e8f-1a2b3c4d5e6f");
    try {
      render(
        <ReviewLayout>
          <p>page content</p>
        </ReviewLayout>,
      );
      await waitFor(() =>
        expect(replace).toHaveBeenCalledWith(
          "/login?next=%2Freview%2F3f2c9a1e-5b7d-4c2a-9e8f-1a2b3c4d5e6f",
        ),
      );
    } finally {
      window.history.pushState({}, "", "/");
    }
  });
  it("welcomes a reviewer who just joined, once, and says requests come by email", async () => {
    window.history.replaceState(null, "", "/review?joined=1");
    render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    const welcome = await screen.findByTestId("joined-welcome");
    await waitFor(() => expect(welcome).toHaveTextContent("You joined Acme Labs as Reviewer."));
    expect(welcome).toHaveTextContent(/you get an email/);
    expect(window.location.search).toBe("");
    await userEvent.click(within(welcome).getByRole("button", { name: "Dismiss welcome" }));
    expect(screen.queryByTestId("joined-welcome")).not.toBeInTheDocument();
    window.history.replaceState(null, "", "/");
  });

});

describe("ReviewLayout in German", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    nav.pathname = "/review";
    document.title = "Ganek";
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");
    mockedApi.me.mockResolvedValue(reviewer);
    mockedCompany.summary.mockResolvedValue({
      slug: "acme",
      name: "Acme Labs",
      mode: "single",
      screening_questions: [],
      scorecard_template: [],
    });
  });
  afterEach(() => window.localStorage.removeItem(LOCALE_STORAGE_KEY));

  it("follows the stored language, html lang included, and resets lang on leave", async () => {
    const { unmount } = render(
      <ReviewLayout>
        <p>page content</p>
      </ReviewLayout>,
    );
    expect(await screen.findByRole("link", { name: "Ihre Bewerbenden" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("de");
    await waitFor(() => expect(document.title).toBe("Ihre Bewerbenden - Ganek"));
    unmount();
    expect(document.documentElement.lang).toBe("en");
  });
});
