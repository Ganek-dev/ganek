import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, api } from "@/lib/api";
import { careersDisplay } from "@/lib/careers";

import SetupPage from "./page";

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
      register: vi.fn(),
      resendVerification: vi.fn(),
      googleSignup: vi.fn(),
      googleSignupPending: vi.fn(),
      providers: vi.fn(),
      me: vi.fn(),
    },
  };
});

const mocked = vi.mocked(api);

const googleUser = {
  id: "u1",
  company_id: "c1",
  email: "grumpy@gmail.com",
  has_password: false,
  role: "admin" as const,
};

describe("SetupPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mocked.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.me.mockRejectedValue(new ApiError(401, "Not authenticated"));
    mocked.googleSignup.mockResolvedValue(googleUser);
    mocked.googleSignupPending.mockResolvedValue({ email: "grumpy@gmail.com" });
    mocked.register.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy@acmelabs.io",
      has_password: true,
      role: "admin",
    });
  });

  it("renders its fields with the shared large Input, invalid ones on the danger border", async () => {
    render(<SetupPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    for (const label of ["Work email", "Password", "Company name"]) {
      const input = screen.getByLabelText(label);
      expect(input).toHaveAttribute("data-size", "lg");
      expect(input).toHaveClass("h-11", "aria-invalid:border-danger");
    }
    expect(screen.getByLabelText("Password")).toHaveClass("pr-11");
  });

  it("previews the slug live as the company name is typed (multi mode)", async () => {
    mocked.providers.mockResolvedValue({ google: false, mode: "multi" });
    render(<SetupPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.getByText(/your careers page URL will show here/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Company name"), "Acme Labs!");
    // slug-bearing /c/ path - resolves on any deployment, unlike a ganek.dev
    // subdomain a self-hosted instance doesn't have
    expect(screen.getByText(new RegExp(`${window.location.host}/c/acme-labs`))).toBeInTheDocument();
  });

  it("creates the workspace and redirects to /admin", async () => {
    render(<SetupPage />);
    await userEvent.type(screen.getByLabelText("Work email"), "grumpy@acmelabs.io");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.type(screen.getByLabelText("Company name"), "Acme Labs");
    await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    await waitFor(() =>
      expect(mocked.register).toHaveBeenCalledWith({
        company_name: "Acme Labs",
        email: "grumpy@acmelabs.io",
        password: "correct-horse-battery",
        altcha: null,
      }),
    );
    expect(push).toHaveBeenCalledWith("/admin");
  });

  it("sends the owner's name when it is filled in", async () => {
    render(<SetupPage />);
    const name = screen.getByLabelText("Your name");
    expect(name).not.toBeRequired();
    expect(name).toHaveAccessibleDescription(/Optional/);
    await userEvent.type(name, "  Ines Berg ");
    await userEvent.type(screen.getByLabelText("Work email"), "jobs@fjord.example");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.type(screen.getByLabelText("Company name"), "Fjord");
    await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    await waitFor(() =>
      expect(mocked.register).toHaveBeenCalledWith({
        company_name: "Fjord",
        email: "jobs@fjord.example",
        password: "correct-horse-battery",
        display_name: "Ines Berg",
        altcha: null,
      }),
    );
  });

  it("omits the name when it is left blank or only spaces", async () => {
    render(<SetupPage />);
    await userEvent.type(screen.getByLabelText("Your name"), "   ");
    await userEvent.type(screen.getByLabelText("Work email"), "jobs@fjord.example");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.type(screen.getByLabelText("Company name"), "Fjord");
    await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    await waitFor(() => expect(mocked.register).toHaveBeenCalled());
    expect(mocked.register.mock.calls[0][0]).not.toHaveProperty("display_name");
  });

  it("does not ask for a name on the Google signup step", async () => {
    search = new URLSearchParams("google=pending");
    render(<SetupPage />);
    await waitFor(() => expect(mocked.googleSignupPending).toHaveBeenCalled());
    expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();
  });

  it("puts a 422 email error next to the email input and focuses it", async () => {
    mocked.register.mockRejectedValueOnce(
      new ApiError(422, "value is not a valid email address: The part after the @-sign", [
        {
          type: "value_error",
          loc: ["body", "email"],
          msg: "value is not a valid email address: The part after the @-sign is not valid",
        },
      ]),
    );
    render(<SetupPage />);
    await userEvent.type(screen.getByLabelText("Work email"), "ines@fjord");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.type(screen.getByLabelText("Company name"), "Fjord");
    await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    const email = screen.getByLabelText("Work email");
    await waitFor(() => expect(email).toHaveAttribute("aria-invalid", "true"));
    expect(email).toHaveAccessibleDescription("Enter a full email address like name@company.com");
    expect(email).toHaveFocus();
    expect(screen.queryByText(/value is not a valid email/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Company name")).not.toHaveAttribute("aria-invalid");

    // fixing the field clears its error
    await userEvent.type(email, ".no");
    expect(email).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText(/Enter a full email address/)).not.toBeInTheDocument();
  });

  it("maps a 422 password error to the password input under the rule", async () => {
    mocked.register.mockRejectedValueOnce(
      new ApiError(422, "String should have at least 10 characters", [
        { type: "string_too_short", loc: ["body", "password"], msg: "String should have..." },
      ]),
    );
    render(<SetupPage />);
    await userEvent.type(screen.getByLabelText("Work email"), "ines@fjord.no");
    await userEvent.type(screen.getByLabelText("Password"), "0123456789");
    await userEvent.type(screen.getByLabelText("Company name"), "Fjord");
    await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    const password = screen.getByLabelText("Password");
    await waitFor(() => expect(password).toHaveAttribute("aria-invalid", "true"));
    expect(password).toHaveAccessibleDescription("At least 10 characters Use at least 10 characters");
    expect(password).toHaveFocus();
  });

  it("keeps the password rule visible and toggles showing the password", async () => {
    render(<SetupPage />);
    const password = screen.getByLabelText("Password");
    expect(password).toHaveAccessibleDescription("At least 10 characters");
    expect(password).toHaveAttribute("type", "password");

    await userEvent.type(password, "short");
    expect(screen.getByText("At least 10 characters")).toBeVisible();
    expect(password).toHaveAccessibleDescription("At least 10 characters");

    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password).toHaveAttribute("type", "password");
  });

  it("keeps the Create workspace name while the request runs, with a spinner", async () => {
    let finish: (value: Awaited<ReturnType<typeof api.register>>) => void = () => {};
    mocked.register.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { container } = render(<SetupPage />);
    await userEvent.type(screen.getByLabelText("Work email"), "ines@fjord.no");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.type(screen.getByLabelText("Company name"), "Fjord");
    await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    const busy = await screen.findByRole("button", { name: "Create workspace" });
    await waitFor(() => expect(busy).toHaveAttribute("aria-busy", "true"));
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute("data-variant", "primary");
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();
    expect(container.querySelector("form")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Creating your workspace");
    finish({ id: "u1", company_id: "c1", email: "ines@fjord.no", has_password: true, role: "admin" });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin"));
  });

  it("holds at check-your-inbox when the signup needs verification", async () => {
    mocked.register.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy@acmelabs.io",
      has_password: true,
      role: "admin",
      pending_verification: true,
    });
    mocked.resendVerification.mockResolvedValue(undefined);
    render(<SetupPage />);
    await userEvent.type(screen.getByLabelText("Work email"), "grumpy@acmelabs.io");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.type(screen.getByLabelText("Company name"), "Acme Labs");
    await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    expect(
      await screen.findByRole("heading", { name: "Check your inbox" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/grumpy@acmelabs\.io/)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Resend the link" }));
    await waitFor(() =>
      expect(mocked.resendVerification).toHaveBeenCalledWith({ email: "grumpy@acmelabs.io" }),
    );
    expect(screen.getByRole("button", { name: "Link resent" })).toBeDisabled();
  });

  describe("what you get (multi mode)", () => {
    const limits = { active_jobs: 50, applications_per_hour: 100, emails_per_day: 500 };

    it("lists the instance limits and the activation step", async () => {
      mocked.providers.mockResolvedValue({ google: false, mode: "multi", limits });
      render(<SetupPage />);
      expect(await screen.findByRole("heading", { name: "What you get" })).toBeInTheDocument();
      expect(
        screen.getByText(/up to 50 open jobs, 100 applications an hour and 500 candidate emails a day/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/we email you a link to activate it/i)).toBeInTheDocument();
    });

    it("drops limits that are off and says so when none apply", async () => {
      mocked.providers.mockResolvedValue({
        google: false,
        mode: "multi",
        limits: { active_jobs: 0, applications_per_hour: 100, emails_per_day: 0 },
      });
      render(<SetupPage />);
      expect(await screen.findByText(/up to 100 applications an hour/i)).toBeInTheDocument();
      expect(screen.queryByText(/open jobs/)).not.toBeInTheDocument();
    });

    it("says there are no limits when every guard is off", async () => {
      mocked.providers.mockResolvedValue({
        google: false,
        mode: "multi",
        limits: { active_jobs: 0, applications_per_hour: 0, emails_per_day: 0 },
      });
      render(<SetupPage />);
      expect(await screen.findByText(/no usage limits on this instance/i)).toBeInTheDocument();
    });

    it("shows the panel on the Google onboarding step too", async () => {
      search = new URLSearchParams({ google: "pending" });
      mocked.providers.mockResolvedValue({ google: true, mode: "multi", limits });
      render(<SetupPage />);
      expect(await screen.findByRole("heading", { name: "What you get" })).toBeInTheDocument();
      expect(await screen.findByText("grumpy@gmail.com")).toBeInTheDocument();
    });

    it("stays hidden on a single-company instance", async () => {
      render(<SetupPage />);
      await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
      expect(screen.queryByRole("heading", { name: "What you get" })).not.toBeInTheDocument();
    });
  });

  it("links back to login on a multi-company instance", async () => {
    mocked.providers.mockResolvedValue({ google: false, mode: "multi" });
    render(<SetupPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.getByRole("heading", { name: "Create your workspace" })).toBeInTheDocument();
    expect(screen.queryByText(/One-time setup/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
  });

  it("uses the dark-safe accent token and AA grays for small text", async () => {
    mocked.providers.mockResolvedValue({ google: false, mode: "multi" });
    render(<SetupPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    const login = screen.getByRole("link", { name: "Log in" });
    expect(login).toHaveClass("text-accent-text");
    expect(login).not.toHaveClass("text-accent");
    expect(screen.getByText(/your careers page URL will show here/)).toHaveClass("text-g500");
    expect(screen.getByText(/no candidate accounts, ever/)).toHaveClass("text-[11px]", "text-g500");
  });

  describe("first run on a single-company instance", () => {
    it("says it is the one-time instance setup, with no Log in link", async () => {
      render(<SetupPage />);
      expect(await screen.findByRole("heading", { name: "Set up Ganek" })).toBeInTheDocument();
      expect(
        screen.getByText(
          "One-time setup: create the admin account for this instance. Sign-up closes afterwards.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Log in" })).not.toBeInTheDocument();
      expect(screen.queryByText(/Already have one/)).not.toBeInTheDocument();
    });

    it("previews the root URL the checklist shows, not a /c/ path", async () => {
      render(<SetupPage />);
      await screen.findByRole("heading", { name: "Set up Ganek" });
      await userEvent.type(screen.getByLabelText("Company name"), "Fjord Robotics");
      const checklistUrl = careersDisplay("single", "fjord-robotics");
      expect(screen.getByText(`${checklistUrl} - your careers page`)).toBeInTheDocument();
      expect(screen.queryByText(/\/c\/fjord-robotics/)).not.toBeInTheDocument();
    });
  });

  it("offers Google signup when the instance has OAuth configured", async () => {
    mocked.providers.mockResolvedValue({ google: true, mode: "single" });
    render(<SetupPage />);
    const link = await screen.findByRole("link", { name: /Sign up with Google/ });
    expect(link).toHaveAttribute("href", "/api/v1/auth/google/start");
  });

  describe("with a pending Google signup (?google=pending)", () => {
    beforeEach(() => {
      search = new URLSearchParams({ google: "pending" });
    });

    it("shows the Google onboarding variant without password fields", async () => {
      render(<SetupPage />);
      expect(screen.getByText(/Signing up with Google as/)).toBeInTheDocument();
      // the vouched-for email comes from the server, never from the URL
      expect(await screen.findByText("grumpy@gmail.com")).toBeInTheDocument();
      expect(mocked.googleSignupPending).toHaveBeenCalled();
      expect(screen.queryByLabelText("Work email")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Sign up with Google/ })).not.toBeInTheDocument();
    });

    it("completes signup with just the company name", async () => {
      render(<SetupPage />);
      await userEvent.type(screen.getByLabelText("Company name"), "Acme Labs");
      await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

      await waitFor(() =>
        expect(mocked.googleSignup).toHaveBeenCalledWith({ company_name: "Acme Labs" }),
      );
      expect(push).toHaveBeenCalledWith("/admin");
    });

    it("shows the restart path when the pending session already expired", async () => {
      mocked.googleSignupPending.mockRejectedValueOnce(
        new ApiError(410, "This Google signup session has expired - sign in with Google again"),
      );
      render(<SetupPage />);

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/session expired/i);
      expect(screen.getByRole("link", { name: /Sign in with Google again/ })).toHaveAttribute(
        "href",
        "/login",
      );
      expect(screen.getByRole("button", { name: "Create workspace" })).toBeDisabled();
    });

    it("shows the restart path when the session expires at submit time", async () => {
      mocked.googleSignup.mockRejectedValueOnce(
        new Error("This Google signup session has expired - sign in with Google again"),
      );
      render(<SetupPage />);
      await userEvent.type(screen.getByLabelText("Company name"), "Acme Labs");
      await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/session expired/i);
    });

    it("surfaces other signup errors inline", async () => {
      mocked.googleSignup.mockRejectedValueOnce(
        new Error("Registration is closed on this instance"),
      );
      render(<SetupPage />);
      await userEvent.type(screen.getByLabelText("Company name"), "Acme Labs");
      await userEvent.click(screen.getByRole("button", { name: "Create workspace" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(/Registration is closed/);
    });
  });

  describe("once a single-mode instance is set up", () => {
    beforeEach(() => {
      mocked.providers.mockResolvedValue({
        google: true,
        mode: "single",
        setup_complete: true,
        company_name: "Acme Labs",
      });
    });

    it("says so and offers only a way to log in", async () => {
      render(<SetupPage />);
      expect(
        await screen.findByRole("heading", { name: "This instance is already set up" }),
      ).toBeInTheDocument();
      expect(screen.getByText(/Ask your admin for an invite/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Google/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Create workspace" })).not.toBeInTheDocument();
    });
  });

  it("keeps the form on a multi-mode instance even with companies", async () => {
    mocked.providers.mockResolvedValue({ google: false, mode: "multi", setup_complete: true });
    render(<SetupPage />);
    await waitFor(() => expect(mocked.providers).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Create workspace" })).toBeInTheDocument();
  });

  it("sends a signed-in visitor to /admin", async () => {
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy@acmelabs.io",
      has_password: true,
      role: "admin",
    });
    render(<SetupPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
  });
});
