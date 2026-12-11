import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import AccountPage from "./page";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/account",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => search,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      changePassword: vi.fn(),
      unlinkSignInMethod: vi.fn(),
      updateProfile: vi.fn(),
      me: vi.fn(),
      providers: vi.fn(),
      companies: vi.fn(),
      availability: { get: vi.fn(), set: vi.fn() },
    },
  };
});

const mocked = vi.mocked(api, true);

describe("AccountPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    mocked.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.availability.get.mockResolvedValue({
      timezone: "",
      is_default: true,
      location: "",
      days: Object.fromEntries(
        ["mon", "tue", "wed", "thu", "fri"].map((d) => [d, { start: "09:00", end: "17:00" }]),
      ),
    });
    mocked.changePassword.mockResolvedValue();
    mocked.companies.mockResolvedValue([]);
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: true,
      role: "admin",
    });
  });

  it("lists the user's companies when they hold seats in two", async () => {
    mocked.companies.mockResolvedValue([
      { company_id: "c1", name: "Acme", slug: "acme", role: "admin", active: true },
      { company_id: "c2", name: "Globex", slug: "globex", role: "member", active: false },
    ]);
    render(<AccountPage />);
    expect(await screen.findByText("Your companies")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Leave Globex" })).toBeInTheDocument();
  });

  it("confirms the display name on the shared save row", async () => {
    render(<AccountPage />);
    await screen.findByRole("textbox", { name: "Email" });
    expect(screen.getByTestId("save-status")).toBeInTheDocument();
  });

  it("renders the profile card with email and role from api.me()", async () => {
    render(<AccountPage />);
    expect(await screen.findByRole("textbox", { name: "Email" })).toHaveValue(
      "grumpy.miner@acmelabs.io",
    );
    expect(screen.getAllByText(/admin/i).length).toBeGreaterThan(0);
  });

  it("groups the cards under Profile, Sign-in and security and Interviews", async () => {
    render(<AccountPage />);
    await screen.findByRole("textbox", { name: "Email" });
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(["Profile", "Sign-in and security", "Interviews"]);
    const security = screen.getByRole("region", { name: "Sign-in and security" });
    expect(within(security).getByRole("heading", { level: 3, name: "Password" })).toBeInTheDocument();
    expect(
      within(security).getByRole("heading", { level: 3, name: "Two-factor authentication" }),
    ).toBeInTheDocument();
    const profile = screen.getByRole("region", { name: "Profile" });
    expect(within(profile).getByRole("heading", { level: 3, name: "Language" })).toBeInTheDocument();
    const interviews = screen.getByRole("region", { name: "Interviews" });
    expect(
      await within(interviews).findByRole("heading", { level: 3, name: "Interview availability" }),
    ).toBeInTheDocument();
  });

  it("shows a skeleton until the account loads, then the page at once", async () => {
    let resolve: (value: Awaited<ReturnType<typeof api.me>>) => void = () => {};
    mocked.me.mockReturnValue(new Promise((r) => (resolve = r)));
    const { container } = render(<AccountPage />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    resolve({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: true,
      role: "admin",
    });
    expect(await screen.findByRole("heading", { level: 2, name: "Profile" })).toBeInTheDocument();
    // password and two-factor arrive together with the profile, not after it
    expect(screen.getByRole("heading", { level: 3, name: "Password" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Two-factor authentication" }),
    ).toBeInTheDocument();
  });

  it("shows the role once, without a chip, and links admins to Team", async () => {
    render(<AccountPage />);
    await screen.findByRole("textbox", { name: "Email" });
    expect(screen.getAllByText("Admin")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Manage roles in Team" })).toHaveAttribute(
      "href",
      "/admin/team",
    );
    expect(document.querySelector(".capitalize")).toBeNull();
  });

  it("tells members who sets their role, with no Team link", async () => {
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: true,
      role: "member",
    });
    render(<AccountPage />);
    expect(await screen.findByText("Set by a workspace admin.")).toBeInTheDocument();
    expect(screen.getByText("Member")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Manage roles in Team" })).toBeNull();
  });

  it("has no roadmap footer", async () => {
    render(<AccountPage />);
    await screen.findByRole("textbox", { name: "Email" });
    expect(screen.queryByText(/later milestone/)).toBeNull();
  });

  it("puts the password length hint under the new password field", async () => {
    render(<AccountPage />);
    const field = await screen.findByLabelText("New password");
    expect(field).toHaveAccessibleDescription("At least 10 characters.");
  });

  it("shows an alert when saving the display name fails", async () => {
    mocked.updateProfile.mockRejectedValue(new Error("boom"));
    render(<AccountPage />);
    const field = await screen.findByLabelText("Display name");
    await userEvent.type(field, "The Miner");
    await userEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save your name. Try again.",
    );
    expect(field).toHaveValue("The Miner");
    expect(field).toHaveAttribute("aria-invalid", "true");
  });

  it("changes the password when confirmation matches", async () => {
    render(<AccountPage />);
    await userEvent.type(await screen.findByLabelText("Current password"), "old-password-1");
    await userEvent.type(screen.getByLabelText("New password"), "new-password-12");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "new-password-12");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));
    await waitFor(() =>
      expect(mocked.changePassword).toHaveBeenCalledWith("old-password-1", "new-password-12"),
    );
    expect(await screen.findByText("Password changed.")).toBeInTheDocument();
  });

  it("rejects mismatched confirmation without calling the API", async () => {
    render(<AccountPage />);
    await userEvent.type(await screen.findByLabelText("Current password"), "old-password-1");
    await userEvent.type(screen.getByLabelText("New password"), "new-password-12");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "different-98765");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("do not match");
    expect(mocked.changePassword).not.toHaveBeenCalled();
  });

  it("has no calendar card even when google sign-in is configured", async () => {
    mocked.providers.mockResolvedValue({ google: true, mode: "single" });
    render(<AccountPage />);
    await screen.findByRole("textbox", { name: "Email" });
    expect(screen.queryByText(/Google Calendar/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Connect/ })).not.toBeInTheDocument();
  });

  it("shows the Google note instead of the form for google-only accounts", async () => {
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@gmail.com",
      has_password: false,
      role: "admin",
    });
    render(<AccountPage />);
    expect(await screen.findByText(/You sign in with Google/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update password" })).not.toBeInTheDocument();
  });

  it("names the SSO provider for an account that signs in only through it", async () => {
    mocked.providers.mockResolvedValue({
      google: false,
      oidc: true,
      oidc_name: "Acme SSO",
      mode: "single",
    });
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: false,
      sso_linked: true,
      role: "member",
    });
    render(<AccountPage />);
    expect(
      await screen.findByText(/You sign in with Acme SSO - this account has no password/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/You sign in with Google/)).toBeNull();
    expect(screen.getByText("Sign-in methods")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unlink Acme SSO" })).toBeDisabled();
  });

  it("unlinks Google from the sign-in methods card", async () => {
    mocked.providers.mockResolvedValue({ google: true, mode: "single" });
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: true,
      google_linked: true,
      role: "admin",
    });
    mocked.unlinkSignInMethod.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: true,
      google_linked: false,
      role: "admin",
    });
    render(<AccountPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Unlink Google" }));
    await userEvent.click(screen.getByRole("button", { name: "Unlink Google" }));
    await waitFor(() => expect(mocked.unlinkSignInMethod).toHaveBeenCalledWith("google"));
    expect(await screen.findByText(/Not linked · sign in with Google once/)).toBeInTheDocument();
  });

  it("hides the sign-in methods card when no provider is on", async () => {
    render(<AccountPage />);
    await screen.findByRole("textbox", { name: "Email" });
    expect(screen.queryByText("Sign-in methods")).toBeNull();
  });

  it("saves the display name and shows the server's label as the placeholder", async () => {
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: true,
      role: "admin",
      display_name: null,
      display_label: "Grumpy Miner",
    });
    mocked.updateProfile.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: true,
      role: "admin",
      display_name: "The Miner",
      display_label: "The Miner",
    });
    render(<AccountPage />);
    // the placeholder is the server's label, so it appears once api.me() resolved
    const field = await screen.findByPlaceholderText("Grumpy Miner");
    expect(field).toBe(screen.getByLabelText("Display name"));
    await userEvent.type(field, "The Miner");
    await userEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(mocked.updateProfile).toHaveBeenCalledWith("The Miner"));
    // the button keeps its name; the shared save row confirms
    expect(await screen.findByRole("status")).toHaveTextContent("Saved");
    expect(screen.getByRole("button", { name: "Save name" })).toBeEnabled();
  });

  it("locks password, two-factor, sessions and Google on a demo instance", async () => {
    mocked.providers.mockResolvedValue({ google: true, mode: "single", demo: true });
    render(<AccountPage />);
    expect(
      await screen.findByText(/Password changes are off on the demo workspace/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Current password")).toBeNull();
    expect(screen.getByRole("button", { name: "Set up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Sign out other devices" })).toBeDisabled();
  });
});

describe("AccountPage in German", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = new URLSearchParams();
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.availability.get.mockResolvedValue({
      timezone: "",
      is_default: true,
      location: "",
      days: Object.fromEntries(
        ["mon", "tue", "wed", "thu", "fri"].map((d) => [d, { start: "09:00", end: "17:00" }]),
      ),
    });
    mocked.companies.mockResolvedValue([]);
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: true,
      role: "member",
    });
  });
  afterEach(() => window.localStorage.clear());

  it("renders the profile and password cards in German", async () => {
    render(
      <LocaleProvider>
        <AccountPage />
      </LocaleProvider>,
    );
    expect(await screen.findByRole("textbox", { name: "E-Mail" })).toHaveValue(
      "grumpy.miner@acmelabs.io",
    );
    // the h1 and the tab strip belong to the shared settings frame
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Einstellungsbereiche" })).toBeNull();
    expect(screen.getByText("Mitglied")).toBeInTheDocument();
    expect(screen.getByText("Von einem Workspace-Admin vergeben.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Anmeldung und Sicherheit" })).toBeInTheDocument();
    expect(screen.getByLabelText("Anzeigename")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Namen speichern" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Passwort ändern" })).toBeInTheDocument();
  });

  it("refuses mismatched passwords with a German message", async () => {
    render(
      <LocaleProvider>
        <AccountPage />
      </LocaleProvider>,
    );
    await userEvent.type(await screen.findByLabelText("Aktuelles Passwort"), "old-password-1");
    await userEvent.type(screen.getByLabelText("Neues Passwort"), "new-password-12");
    await userEvent.type(screen.getByLabelText("Neues Passwort bestätigen"), "new-password-13");
    await userEvent.click(screen.getByRole("button", { name: "Passwort ändern" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die neuen Passwörter stimmen nicht überein.",
    );
    expect(mocked.changePassword).not.toHaveBeenCalled();
  });

  it("names the sign-in method of a passwordless account in German", async () => {
    mocked.me.mockResolvedValue({
      id: "u1",
      company_id: "c1",
      email: "grumpy.miner@acmelabs.io",
      has_password: false,
      google_linked: true,
      sso_linked: true,
      role: "admin",
    });
    render(
      <LocaleProvider>
        <AccountPage />
      </LocaleProvider>,
    );
    expect(
      await screen.findByText(/Sie melden sich mit Google oder Single Sign-on an/),
    ).toBeInTheDocument();
  });
});
