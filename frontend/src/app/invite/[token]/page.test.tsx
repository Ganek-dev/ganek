import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, api, publicInvites, type UserOut } from "@/lib/api";

import InviteAcceptPage from "./page";

const push = vi.fn();
let search = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useParams: () => ({ token: "invite-tok" }),
  useRouter: () => ({ push }),
  useSearchParams: () => search,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      providers: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
      companies: vi.fn(),
      switchCompany: vi.fn(),
    },
    publicInvites: { get: vi.fn(), accept: vi.fn(), join: vi.fn() },
  };
});

const mocked = vi.mocked(publicInvites);
const mockedApi = vi.mocked(api);

describe("InviteAcceptPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mockedApi.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "member",
    });
    mocked.accept.mockResolvedValue({
      id: "u9",
      company_id: "c1",
      email: "sofia@x.dev",
      has_password: true,
      role: "member",
    });
  });

  it("renders the password field with the shared large Input", async () => {
    render(<InviteAcceptPage />);
    const input = await screen.findByLabelText("Password");
    expect(input).toHaveAttribute("data-size", "lg");
    expect(input).toHaveClass("h-11", "pr-11", "aria-invalid:border-danger");
  });

  it("shows the invite context and accepts with a password", async () => {
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Join Acme Labs" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/invited as a Member/)).toBeInTheDocument();
    expect(screen.getByText("sofia@x.dev")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Password"), "a-new-password-1");
    await userEvent.click(
      screen.getByRole("button", { name: "Accept invite" }),
    );
    await waitFor(() =>
      expect(mocked.accept).toHaveBeenCalledWith(
        "invite-tok",
        "a-new-password-1",
      ),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin?joined=1"));
  });

  it("names the admin role in the subtitle", async () => {
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "admin",
    });
    render(<InviteAcceptPage />);
    expect(await screen.findByText(/invited as an Admin/)).toBeInTheDocument();
  });

  it("names the inviter, the role meaning and the deadline", async () => {
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "reviewer",
      inviter_label: "Erika Weber (erika@acme.example)",
      expires_at: "2026-12-16T12:00:00Z",
    });
    render(<InviteAcceptPage />);
    expect(
      await screen.findByText("Erika Weber (erika@acme.example)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/invited you to join Acme Labs as a Reviewer\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/You've been invited/)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "As a Reviewer you see only the candidates you are asked to score.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Invite valid until Wed, Dec 16"),
    ).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("Join Acme Labs - Ganek"));
  });

  it.each([
    [
      "member",
      "As a Member you run day-to-day recruiting and review applicants.",
    ],
    [
      "admin",
      "As an Admin you can do everything a Member does, plus jobs, questions, team and branding.",
    ],
    [
      "reviewer",
      "As a Reviewer you see only the candidates you are asked to score.",
    ],
  ] as const)("says what the %s role can do", async (role, meaning) => {
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role,
    });
    render(<InviteAcceptPage />);
    expect(await screen.findByText(meaning)).toBeInTheDocument();
  });

  it("falls back to the old subtitle without an inviter or a deadline", async () => {
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "member",
      inviter_label: null,
      expires_at: null,
    });
    render(<InviteAcceptPage />);
    expect(
      await screen.findByText(/You've been invited as a Member\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/invited you to join/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Invite valid until/)).not.toBeInTheDocument();
  });

  it("renders the expired state on a 410", async () => {
    mocked.get.mockRejectedValue(new ApiError(410, "This invite has expired"));
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "This invite has expired" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(
      screen.getByText(/Ask the person who invited you to resend it/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("names the inviter to ask when the invite expires after loading", async () => {
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "member",
      inviter_label: "Erika Weber (erika@acme.example)",
    });
    mocked.accept.mockRejectedValue(
      new ApiError(410, "This invite has expired"),
    );
    render(<InviteAcceptPage />);
    await userEvent.type(
      await screen.findByLabelText("Password"),
      "a-new-password-1",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Accept invite" }),
    );
    expect(
      await screen.findByRole("heading", { name: "This invite has expired" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Erika Weber (erika@acme.example)"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log in" })).toBeInTheDocument();
  });

  it("renders the invalid state on a 404 with a log-in link when signed out", async () => {
    mocked.get.mockRejectedValue(new ApiError(404, "Invite not found"));
    mockedApi.me.mockRejectedValue(new ApiError(401, "Not authenticated"));
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Invite not found" }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Already joined\?/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("points a signed-in reader of a used link at their workspace", async () => {
    mocked.get.mockRejectedValue(new ApiError(404, "Invite not found"));
    mockedApi.me.mockResolvedValue({
      id: "u3",
      company_id: "c1",
      email: "tom@x.dev",
      has_password: true,
      role: "reviewer",
    });
    render(<InviteAcceptPage />);
    const link = await screen.findByRole("link", {
      name: "Go to your workspace",
    });
    expect(link).toHaveAttribute("href", "/review");
    expect(screen.getByText(/you're already in/)).toBeInTheDocument();
    expect(screen.queryByText(/revoked/)).not.toBeInTheDocument();
  });

  it("offers Retry when the invite fails to load", async () => {
    mocked.get
      .mockRejectedValueOnce(new ApiError(503, "Service unavailable"))
      .mockResolvedValueOnce({
        email: "sofia@x.dev",
        company_name: "Acme Labs",
        role: "member",
      });
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Couldn't load your invite" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable");
    expect(screen.queryByText("Checking your invite…")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole("heading", { name: "Join Acme Labs" }),
    ).toBeInTheDocument();
    expect(mocked.get).toHaveBeenCalledTimes(2);
  });

  it("sends an invited reviewer to /review and words the role", async () => {
    mocked.get.mockResolvedValue({
      email: "max@x.dev",
      company_name: "Acme Labs",
      role: "reviewer",
    });
    mocked.accept.mockResolvedValue({
      id: "u10",
      company_id: "c1",
      email: "max@x.dev",
      has_password: true,
      role: "reviewer",
    });
    render(<InviteAcceptPage />);
    expect(
      await screen.findByText(/invited as a Reviewer/),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Password"), "a-new-password-1");
    await userEvent.click(
      screen.getByRole("button", { name: "Accept invite" }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/review?joined=1"));
    expect(push).not.toHaveBeenCalledWith("/admin?joined=1");
  });

  it("surfaces an email conflict from accept without killing the form", async () => {
    mocked.accept.mockRejectedValue(
      new ApiError(409, "An account with this email already exists"),
    );
    render(<InviteAcceptPage />);
    await userEvent.type(
      await screen.findByLabelText("Password"),
      "a-new-password-1",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Accept invite" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "An account with this email already exists",
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("offers Google accept carrying the invite token when OAuth is configured", async () => {
    mockedApi.providers.mockResolvedValue({ google: true, mode: "single" });
    render(<InviteAcceptPage />);
    const link = await screen.findByRole("link", {
      name: /Continue with Google/,
    });
    expect(link).toHaveAttribute(
      "href",
      "/api/v1/auth/google/start?invite=invite-tok",
    );
    expect(screen.getByText(/or set a password/i)).toBeInTheDocument();
  });

  it("hides the Google option when the instance has no OAuth", async () => {
    render(<InviteAcceptPage />);
    await screen.findByRole("heading", { name: "Join Acme Labs" });
    await waitFor(() => expect(mockedApi.providers).toHaveBeenCalled());
    expect(
      screen.queryByRole("link", { name: /Continue with Google/ }),
    ).not.toBeInTheDocument();
  });

  it("offers SSO accept with the instance's name carrying the invite token", async () => {
    mockedApi.providers.mockResolvedValue({
      google: false,
      oidc: true,
      oidc_name: "Acme SSO",
      mode: "single",
    });
    render(<InviteAcceptPage />);
    const link = await screen.findByRole("link", {
      name: "Continue with Acme SSO",
    });
    expect(link).toHaveAttribute(
      "href",
      "/api/v1/auth/oidc/start?invite=invite-tok",
    );
    expect(screen.getByText(/or set a password/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Continue with Google/ }),
    ).not.toBeInTheDocument();
  });

  it("offers SSO above Google when both are configured", async () => {
    mockedApi.providers.mockResolvedValue({
      google: true,
      oidc: true,
      oidc_name: "Acme SSO",
      mode: "single",
    });
    render(<InviteAcceptPage />);
    await screen.findByRole("link", { name: /Continue with Google/ });
    const names = screen.getAllByRole("link").map((l) => l.textContent);
    expect(names.indexOf("Continue with Acme SSO")).toBeLessThan(
      names.indexOf("Continue with Google"),
    );
  });

  it("hides the SSO option when the instance has no OIDC provider", async () => {
    render(<InviteAcceptPage />);
    await screen.findByRole("heading", { name: "Join Acme Labs" });
    await waitFor(() => expect(mockedApi.providers).toHaveBeenCalled());
    expect(
      screen.queryByRole("link", { name: /Continue with/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/or set a password/i)).not.toBeInTheDocument();
  });

  it.each([
    ["google-email-mismatch", /doesn't match this invite/i],
    ["email-taken", /already exists/i],
    ["google-invalid", /didn't complete/i],
    ["oidc-email-mismatch", /didn't confirm the invited email/i],
    ["oidc-invalid", /Single sign-on didn't complete/i],
    ["oidc-linked", /already belongs to another Ganek account/i],
  ])("surfaces the %s sign-in error", async (code, copy) => {
    search = new URLSearchParams({ error: code });
    render(<InviteAcceptPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(copy);
  });

  describe("for an email that already has an account", () => {
    const sofia = {
      id: "u9",
      company_id: "c0",
      email: "Sofia@x.dev",
      has_password: true,
      role: "admin" as const,
    };

    beforeEach(() => {
      mocked.get.mockResolvedValue({
        email: "sofia@x.dev",
        company_name: "Acme Labs",
        role: "member",
        existing_account: true,
      });
    });

    it("asks a signed-out invitee to sign in and come back", async () => {
      mockedApi.me.mockRejectedValue(new ApiError(401, "Not authenticated"));
      render(<InviteAcceptPage />);
      const link = await screen.findByRole("link", { name: "Sign in to join" });
      // login names and prefills the invited account, then comes back
      expect(link).toHaveAttribute(
        "href",
        "/login?next=%2Finvite%2Finvite-tok&email=sofia%40x.dev",
      );
      expect(
        screen.getByText(/already\s+has a Ganek account/),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    });

    it("joins as the signed-in invitee and lands in the new company", async () => {
      mockedApi.me.mockResolvedValue(sofia);
      mocked.join.mockResolvedValue({
        ...sofia,
        company_id: "c1",
        role: "member",
      });
      render(<InviteAcceptPage />);
      await userEvent.click(
        await screen.findByRole("button", { name: "Join Acme Labs" }),
      );
      expect(mocked.join).toHaveBeenCalledWith("invite-tok");
      await waitFor(() => expect(push).toHaveBeenCalledWith("/admin?joined=1"));
    });

    it("puts focus on Join when the invitee comes back signed in", async () => {
      mockedApi.me.mockResolvedValue(sofia);
      render(<InviteAcceptPage />);
      const join = await screen.findByRole("button", {
        name: "Join Acme Labs",
      });
      expect(join).toHaveFocus();
      // joining stays one deliberate press: nothing happens on its own
      expect(mocked.join).not.toHaveBeenCalled();
    });

    it("shows a refused join without leaving the page", async () => {
      mockedApi.me.mockResolvedValue(sofia);
      mocked.join.mockRejectedValue(
        new ApiError(403, "This invite was sent to a different email address"),
      );
      render(<InviteAcceptPage />);
      await userEvent.click(
        await screen.findByRole("button", { name: "Join Acme Labs" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "different email address",
      );
      expect(push).not.toHaveBeenCalled();
    });

    it("turns a 409 from Join into the already-on-the-team state", async () => {
      mockedApi.me.mockResolvedValue(sofia);
      mocked.join.mockRejectedValue(
        new ApiError(409, "You are already on this team"),
      );
      render(<InviteAcceptPage />);
      await userEvent.click(
        await screen.findByRole("button", { name: "Join Acme Labs" }),
      );
      expect(
        await screen.findByRole("heading", {
          name: "You're already on Acme Labs",
        }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Join Acme Labs" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Go to Acme Labs" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("offers Go to the company instead of Join for a member, and switches to it", async () => {
      mocked.get.mockResolvedValue({
        email: "sofia@x.dev",
        company_name: "Acme Labs",
        role: "member",
        existing_account: true,
        already_member: true,
      });
      mockedApi.me.mockResolvedValue(sofia);
      mockedApi.companies.mockResolvedValue([
        {
          company_id: "c0",
          name: "Home Co",
          slug: "home",
          role: "admin",
          active: true,
        },
        {
          company_id: "c1",
          name: "Acme Labs",
          slug: "acme",
          role: "member",
          active: false,
        },
      ]);
      mockedApi.switchCompany.mockResolvedValue({
        ...sofia,
        company_id: "c1",
        role: "member",
      });
      render(<InviteAcceptPage />);
      expect(
        await screen.findByRole("heading", {
          name: "You're already on Acme Labs",
        }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Join Acme Labs" }),
      ).not.toBeInTheDocument();
      await userEvent.click(
        await screen.findByRole("button", { name: "Go to Acme Labs" }),
      );
      await waitFor(() =>
        expect(mockedApi.switchCompany).toHaveBeenCalledWith("c1"),
      );
      await waitFor(() => expect(push).toHaveBeenCalledWith("/admin"));
      expect(mocked.join).not.toHaveBeenCalled();
    });

    it("asks a signed-out member to sign in to reach the company", async () => {
      mocked.get.mockResolvedValue({
        email: "sofia@x.dev",
        company_name: "Acme Labs",
        role: "member",
        existing_account: true,
        already_member: true,
      });
      mockedApi.me.mockRejectedValue(new ApiError(401, "Not authenticated"));
      render(<InviteAcceptPage />);
      expect(
        await screen.findByRole("link", { name: "Sign in to go to Acme Labs" }),
      ).toHaveAttribute(
        "href",
        "/login?next=%2Finvite%2Finvite-tok&email=sofia%40x.dev",
      );
    });

    it("offers to sign out when someone else is signed in", async () => {
      mockedApi.me.mockResolvedValue({ ...sofia, email: "other@x.dev" });
      mockedApi.logout.mockResolvedValue(undefined);
      render(<InviteAcceptPage />);
      expect(await screen.findByText("other@x.dev")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Join Acme Labs" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Back to my workspace" }),
      ).toHaveAttribute("href", "/admin");
      await userEvent.click(
        screen.getByRole("button", {
          name: "Sign out to continue as sofia@x.dev",
        }),
      );
      expect(mockedApi.logout).toHaveBeenCalled();
      expect(
        await screen.findByRole("link", { name: "Sign in to join" }),
      ).toBeInTheDocument();
    });
  });

  it("flips to the expired state when accept returns 410", async () => {
    mocked.accept.mockRejectedValue(
      new ApiError(410, "This invite has expired"),
    );
    render(<InviteAcceptPage />);
    await userEvent.type(
      await screen.findByLabelText("Password"),
      "a-new-password-1",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Accept invite" }),
    );
    expect(
      await screen.findByRole("heading", { name: "This invite has expired" }),
    ).toBeInTheDocument();
  });
});

describe("InviteAcceptPage password form", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mockedApi.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "member",
    });
  });

  it("keeps the rule visible and tied to the field", async () => {
    render(<InviteAcceptPage />);
    const input = await screen.findByLabelText("Password");
    expect(screen.getByText("At least 10 characters")).toHaveAttribute(
      "id",
      "password-hint",
    );
    expect(input).toHaveAttribute("aria-describedby", "password-hint");
    expect(input).not.toHaveAttribute("placeholder");
    expect(input.closest("form")).toHaveAttribute("novalidate");
  });

  it("shows a field error for a short password and sends nothing", async () => {
    render(<InviteAcceptPage />);
    const input = await screen.findByLabelText("Password");
    await userEvent.type(input, "short1");
    await userEvent.click(
      screen.getByRole("button", { name: "Accept invite" }),
    );
    expect(screen.getByText("Use at least 10 characters")).toHaveAttribute(
      "id",
      "password-error",
    );
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute(
      "aria-describedby",
      "password-hint password-error",
    );
    expect(input).toHaveFocus();
    expect(mocked.accept).not.toHaveBeenCalled();

    // typing again clears the error
    await userEvent.type(input, "x");
    expect(
      screen.queryByText("Use at least 10 characters"),
    ).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("switches the input type with the show toggle", async () => {
    render(<InviteAcceptPage />);
    const input = await screen.findByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");
    const hide = screen.getByRole("button", { name: "Hide password" });
    expect(hide).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(hide);
    expect(input).toHaveAttribute("type", "password");
  });

  it("names the work on the button while the account is created", async () => {
    let resolve: (user: UserOut) => void = () => {};
    mocked.accept.mockReturnValue(
      new Promise<UserOut>((done) => {
        resolve = done;
      }),
    );
    render(<InviteAcceptPage />);
    await userEvent.type(
      await screen.findByLabelText("Password"),
      "a-new-password-1",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Accept invite" }),
    );
    const busy = await screen.findByRole("button", {
      name: "Creating your account…",
    });
    expect(busy).toBeDisabled();
    expect(busy.closest("form")).toHaveAttribute("aria-busy", "true");
    resolve({
      id: "u9",
      company_id: "c1",
      email: "sofia@x.dev",
      has_password: true,
      role: "member",
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin?joined=1"));
  });

  it("puts the cursor in the password when it is the only input", async () => {
    render(<InviteAcceptPage />);
    const input = await screen.findByLabelText("Password");
    await waitFor(() => expect(input).toHaveFocus());
  });

  it("leaves focus alone when sign-in buttons come first", async () => {
    mockedApi.providers.mockResolvedValue({ google: true, mode: "single" });
    render(<InviteAcceptPage />);
    const input = await screen.findByLabelText("Password");
    await screen.findByText("or set a password");
    expect(input).not.toHaveFocus();
  });

  it("sets the divider and footer at 11px in the readable grey", async () => {
    mockedApi.providers.mockResolvedValue({ google: true, mode: "single" });
    render(<InviteAcceptPage />);
    const divider = await screen.findByText("or set a password");
    const footer = screen.getByText(/hiring workspace on Ganek/);
    for (const el of [divider, footer]) {
      expect(el).toHaveClass("text-[11px]", "text-g500");
      expect(el).not.toHaveClass("text-g400");
    }
    // the admin focus ring and placeholder colour reach the page
    expect(divider.closest(".admin-focus")).not.toBeNull();
  });

  it("names the join on the button while it runs", async () => {
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "member",
      existing_account: true,
    });
    mockedApi.me.mockResolvedValue({
      id: "u1",
      company_id: "c0",
      email: "sofia@x.dev",
      has_password: true,
      role: "admin",
    });
    mocked.join.mockReturnValue(new Promise<UserOut>(() => {}));
    render(<InviteAcceptPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Join Acme Labs" }),
    );
    const busy = await screen.findByRole("button", { name: "Joining…" });
    expect(busy).toHaveAttribute("aria-busy", "true");
  });
});

describe("InviteAcceptPage language", () => {
  const signedIn: UserOut = {
    id: "u1",
    company_id: "c0",
    email: "sofia@x.dev",
    has_password: true,
    role: "member",
  };

  function setBrowserLanguages(languages: string[] | null) {
    if (languages === null) {
      delete (navigator as { languages?: unknown }).languages;
      delete (navigator as { language?: unknown }).language;
      return;
    }
    Object.defineProperty(navigator, "languages", {
      value: languages,
      configurable: true,
    });
    Object.defineProperty(navigator, "language", {
      value: languages[0],
      configurable: true,
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    window.localStorage.clear();
    mockedApi.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "member",
      inviter_label: "Erika Muster",
    });
  });

  afterEach(() => {
    window.localStorage.clear();
    setBrowserLanguages(null);
    document.documentElement.lang = "";
  });

  it("renders the password form in German with locale de", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    search = new URLSearchParams({ error: "email-taken" });
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Acme Labs beitreten" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/hat Sie eingeladen, Acme Labs als Mitglied beizutreten/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Als Mitglied erledigen Sie das tägliche Recruiting/),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Mit dieser E-Mail-Adresse gibt es schon ein Konto.",
    );
    expect(screen.getByText("Mindestens 10 Zeichen")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Passwort anzeigen" }),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Passwort"), "short");
    await userEvent.click(
      screen.getByRole("button", { name: "Einladung annehmen" }),
    );
    expect(
      await screen.findByText("Verwenden Sie mindestens 10 Zeichen"),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("de");
    await waitFor(() => expect(document.title).toBe("Acme Labs beitreten - Ganek"));
  });

  it("renders the same form in English with locale en", async () => {
    window.localStorage.setItem("ganek.admin.locale", "en");
    setBrowserLanguages(["de-DE"]);
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Join Acme Labs" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
  });

  it("uses German for a first visit from a de-DE browser", async () => {
    setBrowserLanguages(["de-DE", "en"]);
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Acme Labs beitreten" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Einladung annehmen" }),
    ).toBeInTheDocument();
  });

  it("stays English for a first visit from an English browser", async () => {
    setBrowserLanguages(["en-US"]);
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Join Acme Labs" }),
    ).toBeInTheDocument();
  });

  it("words the expired state in German", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.get.mockRejectedValue(new ApiError(410, "This invite has expired"));
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Diese Einladung ist abgelaufen" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/die Person, die Sie eingeladen hat/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Anmelden" })).toBeInTheDocument();
  });

  it("words the invalid state in German", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.get.mockRejectedValue(new ApiError(404, "Invite not found"));
    mockedApi.me.mockResolvedValue(signedIn);
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Einladung nicht gefunden" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: "Zu Ihrem Arbeitsbereich" }),
    ).toBeInTheDocument();
  });

  it("words the load failure in German", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.get.mockRejectedValue("offline");
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", {
        name: "Ihre Einladung konnte nicht geladen werden",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Einladung konnte nicht geladen werden",
    );
    expect(
      screen.getByRole("button", { name: "Erneut versuchen" }),
    ).toBeInTheDocument();
  });

  it("words the existing-account states in German", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "reviewer",
      existing_account: true,
    });
    mockedApi.me.mockRejectedValue(new ApiError(401, "Not authenticated"));
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("link", { name: "Anmelden und beitreten" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Sie wurden als Prüfer eingeladen/)).toBeInTheDocument();
    expect(
      screen.getByText(/hat schon ein Ganek-Konto, Sie treten damit bei/),
    ).toBeInTheDocument();
  });

  it("words the already-a-member state in German", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.get.mockResolvedValue({
      email: "sofia@x.dev",
      company_name: "Acme Labs",
      role: "member",
      existing_account: true,
      already_member: true,
    });
    mockedApi.me.mockResolvedValue(signedIn);
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("heading", { name: "Sie sind schon bei Acme Labs" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Zu Acme Labs" }),
    ).toBeInTheDocument();
  });

  it("words the sign-in buttons in German", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    mockedApi.providers.mockResolvedValue({
      google: true,
      oidc: true,
      oidc_name: "Okta",
      mode: "single",
    });
    render(<InviteAcceptPage />);
    expect(
      await screen.findByRole("link", { name: "Weiter mit Google" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Weiter mit Okta" })).toBeInTheDocument();
    expect(screen.getByText("oder ein Passwort festlegen")).toBeInTheDocument();
  });
});
