import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, api, publicInvites } from "@/lib/api";

import LoginPage from "./page";

const push = vi.fn();
const replace = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => search,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      login: vi.fn(),
      mfaVerify: vi.fn(),
      providers: vi.fn(),
      me: vi.fn(),
    },
    publicInvites: { ...original.publicInvites, get: vi.fn() },
  };
});

const mocked = vi.mocked(api);
const mockedInvites = vi.mocked(publicInvites);

describe("LoginPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mocked.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.me.mockRejectedValue(new ApiError(401, "Not authenticated"));
    mockedInvites.get.mockRejectedValue(new ApiError(404, "Invite not found"));
    mocked.login.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "you@company.com",
      has_password: true,
      role: "admin",
    });
  });

  it("shows the auth shell without Google when the instance has no OAuth", async () => {
    render(<LoginPage />);
    expect(screen.getByRole("heading", { name: /Log in to your workspace/ })).toBeInTheDocument();
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: /Continue with Google/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Forgot?" })).toHaveAttribute("href", "/reset");
    expect(screen.getByRole("link", { name: /Create a workspace/ })).toHaveAttribute(
      "href",
      "/setup",
    );
  });

  it("uses the dark-safe accent text token on its links", async () => {
    render(<LoginPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    for (const name of ["Forgot?", /Create a workspace/]) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveClass("text-accent-text");
      expect(link).not.toHaveClass("text-accent");
    }
  });

  it("renders its fields with the shared large Input", async () => {
    render(<LoginPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    for (const input of [screen.getByLabelText("Email"), screen.getByLabelText("Password")]) {
      expect(input).toHaveAttribute("data-size", "lg");
      expect(input).toHaveClass("h-11", "border-[1.5px]");
    }
  });

  it("paints input placeholders with the --placeholder token (4.5:1), not the browser default", async () => {
    render(<LoginPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    for (const input of [screen.getByLabelText("Email"), screen.getByLabelText("Password")]) {
      expect(input).toHaveClass("placeholder:text-(--placeholder)");
    }
  });

  it("keeps the email divider at 11px in a gray that passes AA", async () => {
    mocked.providers.mockResolvedValue({ google: true, mode: "single" });
    render(<LoginPage />);
    const divider = await screen.findByText(/or with email/i);
    expect(divider).toHaveClass("text-[11px]", "text-g500");
    expect(divider).not.toHaveClass("text-g400");
  });

  it("shows the Google button when the instance has OAuth configured", async () => {
    mocked.providers.mockResolvedValue({ google: true, mode: "single" });
    render(<LoginPage />);
    const link = await screen.findByRole("link", { name: /Continue with Google/ });
    expect(link).toHaveAttribute("href", "/api/v1/auth/google/start");
    expect(screen.getByText(/or with email/i)).toBeInTheDocument();
  });

  it.each([
    ["use-password", /log in with your password/i],
    ["account-disabled", /deactivated/i],
    ["google-failed", /didn't complete/i],
    ["oidc-failed", /single sign-on didn't complete/i],
    ["oidc-no-account", /ask your admin for an invite/i],
  ])("surfaces the %s oauth error", async (code, copy) => {
    search = new URLSearchParams({ error: code });
    render(<LoginPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(copy);
  });

  it("ignores unknown error codes", async () => {
    search = new URLSearchParams({ error: "some-new-thing" });
    render(<LoginPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the Log in name while signing in, with a spinner instead of an ellipsis", async () => {
    mocked.login.mockReturnValue(new Promise(() => {}));
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Email"), "you@company.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    const busy = await screen.findByRole("button", { name: "Log in" });
    await waitFor(() => expect(busy).toHaveAttribute("aria-busy", "true"));
    expect(busy).toBeDisabled();
    expect(busy).not.toHaveTextContent("…");
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();
  });

  it("uses the shared large primary Button for Log in", () => {
    render(<LoginPage />);
    const button = screen.getByRole("button", { name: "Log in" });
    expect(button).toHaveAttribute("data-variant", "primary");
    expect(button).toHaveAttribute("data-size", "lg");
    expect(button).toHaveClass("h-11", "w-full");
  });

  it("submits credentials and redirects on success", async () => {
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Email"), "you@company.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));

    await waitFor(() =>
      expect(mocked.login).toHaveBeenCalledWith({
        email: "you@company.com",
        password: "correct-horse-battery",
      }),
    );
    expect(push).toHaveBeenCalledWith("/admin");
  });

  it("names the invited account and company when next is an invite", async () => {
    search = new URLSearchParams({ next: "/invite/abc.def-1", email: "sam@globex.example" });
    mockedInvites.get.mockResolvedValue({
      email: "sam@globex.example",
      company_name: "ACME Ganek",
      role: "member",
      existing_account: true,
    });
    render(<LoginPage />);
    expect(screen.getByLabelText("Email")).toHaveValue("sam@globex.example");
    expect(
      await screen.findByRole("heading", {
        name: "Sign in as sam@globex.example to join ACME Ganek",
      }),
    ).toBeInTheDocument();
    expect(mockedInvites.get).toHaveBeenCalledWith("abc.def-1");
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: /Create a workspace/ })).not.toBeInTheDocument();
  });

  it("fills the email from the invite when the link carries none", async () => {
    search = new URLSearchParams({ next: "/invite/abc.def-1" });
    mockedInvites.get.mockResolvedValue({
      email: "sam@globex.example",
      company_name: "ACME Ganek",
      role: "member",
      existing_account: true,
      already_member: true,
    });
    render(<LoginPage />);
    expect(
      await screen.findByRole("heading", {
        name: "Sign in as sam@globex.example to go to ACME Ganek",
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("sam@globex.example");
  });

  it("still says sign in to join when the invite cannot be loaded", async () => {
    search = new URLSearchParams({ next: "/invite/abc.def-1", email: "sam@globex.example" });
    render(<LoginPage />);
    await waitFor(() => expect(mockedInvites.get).toHaveBeenCalled());
    expect(screen.getByRole("heading", { name: "Sign in to join" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("sam@globex.example");
    expect(screen.queryByRole("link", { name: /Create a workspace/ })).not.toBeInTheDocument();
  });

  it("ignores the email param and the invite lookup when next is not an invite", async () => {
    search = new URLSearchParams({ next: "/review", email: "sam@globex.example" });
    render(<LoginPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.getByLabelText("Email")).toHaveValue("");
    expect(mockedInvites.get).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Sign in to review a candidate" }),
    ).toBeInTheDocument();
  });

  it("keeps next on the Forgot? link so a reset finds the way back", async () => {
    search = new URLSearchParams({ next: "/invite/abc.def-1" });
    render(<LoginPage />);
    expect(screen.getByRole("link", { name: "Forgot?" })).toHaveAttribute(
      "href",
      "/reset?next=%2Finvite%2Fabc.def-1",
    );
  });

  it("returns to a team-invite page passed as next", async () => {
    search = new URLSearchParams({ next: "/invite/abc.def-1" });
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Email"), "you@company.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/invite/abc.def-1"));
    expect(push).not.toHaveBeenCalledWith("/admin");
  });

  it("sends Google sign-in back to the team-invite page passed as next", async () => {
    search = new URLSearchParams({ next: "/invite/abc.def-1" });
    mocked.providers.mockResolvedValue({ google: true, mode: "single" });
    render(<LoginPage />);
    const link = await screen.findByRole("link", { name: /Continue with Google/ });
    expect(link).toHaveAttribute(
      "href",
      "/api/v1/auth/google/start?next=%2Finvite%2Fabc.def-1",
    );
  });

  it("shows the single sign-on button with the instance's name", async () => {
    mocked.providers.mockResolvedValue({
      google: false,
      oidc: true,
      oidc_name: "Acme Okta",
      mode: "single",
    });
    render(<LoginPage />);
    const link = await screen.findByRole("link", { name: "Continue with Acme Okta" });
    expect(link).toHaveAttribute("href", "/api/v1/auth/oidc/start");
    expect(screen.getByText(/or with email/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Continue with Google/ })).not.toBeInTheDocument();
  });

  it("offers single sign-on and Google side by side, both returning to the invite", async () => {
    search = new URLSearchParams({ next: "/invite/abc.def-1" });
    mocked.providers.mockResolvedValue({ google: true, oidc: true, mode: "single" });
    render(<LoginPage />);
    const sso = await screen.findByRole("link", { name: "Continue with SSO" });
    expect(sso).toHaveAttribute("href", "/api/v1/auth/oidc/start?next=%2Finvite%2Fabc.def-1");
    expect(screen.getByRole("link", { name: /Continue with Google/ })).toHaveAttribute(
      "href",
      "/api/v1/auth/google/start?next=%2Finvite%2Fabc.def-1",
    );
  });

  it("hides single sign-on when the instance has none", async () => {
    mocked.providers.mockResolvedValue({ google: true, oidc: false, mode: "single" });
    render(<LoginPage />);
    await screen.findByRole("link", { name: /Continue with Google/ });
    expect(screen.queryByRole("link", { name: /Continue with SSO/ })).not.toBeInTheDocument();
  });

  it("keeps the plain Google start link for a next that is not an invite", async () => {
    search = new URLSearchParams({ next: "https://evil.example/invite/x" });
    mocked.providers.mockResolvedValue({ google: true, mode: "single" });
    render(<LoginPage />);
    const link = await screen.findByRole("link", { name: /Continue with Google/ });
    expect(link).toHaveAttribute("href", "/api/v1/auth/google/start");
  });

  it("returns to the invite after the 2FA step of a Google sign-in", async () => {
    search = new URLSearchParams({ mfa: "google-step", next: "/invite/abc.def-1" });
    mocked.mfaVerify.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "you@company.com",
      has_password: false,
      role: "admin",
    });
    render(<LoginPage />);
    await userEvent.type(await screen.findByLabelText("Authenticator code"), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/invite/abc.def-1"));
  });

  it.each(["https://evil.example/invite/x", "//evil.example", "/admin/settings"])(
    "ignores a next of %s",
    async (next) => {
      search = new URLSearchParams({ next });
      render(<LoginPage />);
      await userEvent.type(screen.getByLabelText("Email"), "you@company.com");
      await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
      await userEvent.click(screen.getByRole("button", { name: "Log in" }));
      await waitFor(() => expect(push).toHaveBeenCalledWith("/admin"));
    },
  );

  it("shows the error message on failed login", async () => {
    mocked.login.mockRejectedValueOnce(new Error("Invalid credentials"));
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Email"), "wrong@company.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid credentials");
  });

  it("asks for the authenticator code when the password step says so", async () => {
    mocked.login.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "you@company.com",
      has_password: true,
      role: "admin",
      mfa_required: true,
      mfa_token: "step-token",
    });
    mocked.mfaVerify.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "you@company.com",
      has_password: true,
      role: "admin",
    });
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Email"), "you@company.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));

    expect(await screen.findByRole("heading", { name: /Enter your code/ })).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText("Authenticator code"), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(mocked.mfaVerify).toHaveBeenCalledWith({ mfa_token: "step-token", code: "123456" }),
    );
    expect(push).toHaveBeenCalledWith("/admin");
  });

  it("starts at the code step after a Google sign-in with 2FA (?mfa=)", async () => {
    search = new URLSearchParams("mfa=google-step");
    mocked.mfaVerify.mockRejectedValue(new Error("Wrong code"));
    render(<LoginPage />);
    expect(await screen.findByRole("heading", { name: /Enter your code/ })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Authenticator code"), "000000");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong code");
    await userEvent.click(screen.getByRole("button", { name: "Back to login" }));
    expect(screen.getByRole("heading", { name: /Log in to your workspace/ })).toBeInTheDocument();
  });

  it("offers one-click sign-in as the demo admin on a demo instance", async () => {
    mocked.providers.mockResolvedValue({
      google: false,
      mode: "single",
      demo: true,
      demo_login: { email: "erika@acme.example", password: "published-demo-pw" },
    });
    render(<LoginPage />);
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("Demo workspace");
    expect(note).toHaveTextContent("erika@acme.example");
    await userEvent.click(screen.getByRole("button", { name: "Sign in to the demo" }));
    expect(mocked.login).toHaveBeenCalledWith({
      email: "erika@acme.example",
      password: "published-demo-pw",
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin"));
    // the normal form is still there for the member login
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
  });

  it("shows no demo card when the instance only reports demo without a login", async () => {
    mocked.providers.mockResolvedValue({ google: false, mode: "single", demo: true });
    render(<LoginPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.queryByRole("note")).toBeNull();
  });


  it("sends a reviewer to /review, on the password path and after 2FA", async () => {
    const reviewer = {
      id: "u2",
      company_id: "c1",
      email: "max@acme.example",
      has_password: true,
      role: "reviewer" as const,
    };
    mocked.login.mockResolvedValueOnce(reviewer);
    const first = render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Email"), "max@acme.example");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/review"));
    expect(push).not.toHaveBeenCalledWith("/admin");
    first.unmount();

    push.mockClear();
    mocked.login.mockResolvedValueOnce({ ...reviewer, mfa_required: true, mfa_token: "t" });
    mocked.mfaVerify.mockResolvedValueOnce(reviewer);
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Email"), "max@acme.example");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    await userEvent.type(await screen.findByLabelText("Authenticator code"), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/review"));
    expect(push).not.toHaveBeenCalledWith("/admin");
  });

  it("signs a reviewer in and returns them to the candidate from the email", async () => {
    search = new URLSearchParams({ next: "/review/3f2c9a1e-5b7d-4c2a-9e8f-1a2b3c4d5e6f" });
    mocked.login.mockResolvedValueOnce({
      id: "u2",
      company_id: "c1",
      email: "max@acme.example",
      has_password: true,
      role: "reviewer",
    });
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Email"), "max@acme.example");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/review/3f2c9a1e-5b7d-4c2a-9e8f-1a2b3c4d5e6f"));
  });

  it("speaks to a reviewer and offers no new workspace when next is a review page", async () => {
    search = new URLSearchParams({ next: "/review/3f2c9a1e-5b7d-4c2a-9e8f-1a2b3c4d5e6f" });
    mocked.providers.mockResolvedValue({
      google: false,
      mode: "multi",
      setup_complete: true,
      company_name: "Acme Labs",
    });
    render(<LoginPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(
      screen.getByRole("heading", { name: "Sign in to review a candidate" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Create a workspace/ })).not.toBeInTheDocument();
  });

  it("keeps staff copy for an unsafe review-looking next", async () => {
    search = new URLSearchParams({ next: "/review/../admin" });
    mocked.providers.mockResolvedValue({ google: false, mode: "multi" });
    render(<LoginPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.getByRole("heading", { name: /Log in to your workspace/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Create a workspace/ })).toBeInTheDocument();
  });

  it("names the company and drops the signup link once single mode is set up", async () => {
    mocked.providers.mockResolvedValue({
      google: false,
      mode: "single",
      setup_complete: true,
      company_name: "Acme Labs",
    });
    render(<LoginPage />);
    expect(
      await screen.findByRole("heading", { name: "Log in to Acme Labs" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Create a workspace/ })).not.toBeInTheDocument();
  });

  it("keeps the signup link on a multi-mode instance", async () => {
    mocked.providers.mockResolvedValue({ google: false, mode: "multi" });
    render(<LoginPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.getByRole("heading", { name: /Log in to your workspace/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Create a workspace/ })).toBeInTheDocument();
  });

  it("sends a signed-in visitor home instead of showing the form", async () => {
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "you@company.com",
      has_password: true,
      role: "admin",
    });
    render(<LoginPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
  });
});
