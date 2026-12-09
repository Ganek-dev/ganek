import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, api, team, type TeamInvite, type TeamUser } from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import TeamPage from "./page";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, providers: vi.fn(), me: vi.fn() },
    team: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      listInvites: vi.fn(),
      invite: vi.fn(),
      resendInvite: vi.fn(),
      revokeInvite: vi.fn(),
      anonymize: vi.fn(),
      removeFromCompany: vi.fn(),
    },
  };
});

const mocked = vi.mocked(team);
const mockedApi = vi.mocked(api);

const admin: TeamUser = {
  id: "u1",
  email: "admin@x.dev",
  role: "admin",
  is_active: true,
  last_login_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  created_at: "2026-07-01T00:00:00Z",
};
const member: TeamUser = {
  id: "u2",
  email: "dana.kowalska@x.dev",
  role: "member",
  is_active: true,
  last_login_at: null,
  created_at: "2026-07-02T00:00:00Z",
};
const pending: TeamInvite = {
  id: "i1",
  email: "sofia@x.dev",
  role: "member",
  created_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  expires_at: new Date(Date.now() + 5 * 86_400_000).toISOString(),
};

describe("TeamPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.list.mockResolvedValue([admin, member]);
    mocked.listInvites.mockResolvedValue([pending]);
    mocked.invite.mockResolvedValue({ ...pending, id: "i2", email: "new@x.dev" });
    mocked.resendInvite.mockResolvedValue(pending);
    mocked.revokeInvite.mockResolvedValue(undefined);
    mocked.update.mockResolvedValue({ ...member, role: "admin" });
    mocked.anonymize.mockResolvedValue(undefined);
    mocked.removeFromCompany.mockResolvedValue(undefined);
    mockedApi.providers.mockResolvedValue({ google: false, mode: "single" });
    mockedApi.me.mockResolvedValue({ ...admin, company_id: "c1", has_password: true } as never);
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("speaks German on every row and in the notices when the admin language is German", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    render(
      <LocaleProvider>
        <TeamPage />
      </LocaleProvider>,
    );
    expect(await screen.findByText("2 Mitglieder · 1 offene Einladung")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Team" })).toBeInTheDocument();
    expect(screen.getByText("aktiv vor 1 Std.")).toBeInTheDocument();
    expect(screen.getByText("nie angemeldet")).toBeInTheDocument();
    expect(screen.getByText("Einladung offen")).toBeInTheDocument();
    expect(screen.getByText("eingeladen vor 2 T. · Mitglied · läuft in 5 T. ab")).toBeInTheDocument();
    expect(screen.getByText("Sie")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Einladung senden" })).toBeInTheDocument();
    expect(screen.getByText(/^Mitglied - erledigt das tägliche Recruiting/)).toBeInTheDocument();

    const select = screen.getByLabelText("Rolle für dana.kowalska@x.dev");
    expect(within(select).getByRole("option", { name: "Prüfer" })).toBeInTheDocument();
    await userEvent.selectOptions(select, "admin");
    const status = await screen.findByRole("status");
    await waitFor(() =>
      expect(status).toHaveTextContent("Rolle von dana.kowalska@x.dev auf Admin geändert"),
    );
    expect(within(status).getByRole("button", { name: "Rückgängig" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Widerrufen" }));
    expect(
      screen.getByText(
        "Einladung an sofia@x.dev widerrufen? Der Einladungslink funktioniert dann nicht mehr.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Send invite|pending invite|never logged in/)).toBeNull();
  });

  async function openMemberMenu() {
    render(<TeamPage />);
    await screen.findByText("dana.kowalska@x.dev");
    await userEvent.click(
      screen.getByRole("button", { name: "Actions for dana.kowalska@x.dev" }),
    );
    return within(await screen.findByRole("menu"));
  }

  it("Remove & anonymize is two-step and calls the endpoint", async () => {
    const menu = await openMemberMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Remove & anonymize…" }));

    expect(
      await screen.findByText(/Remove dana\.kowalska@x\.dev\? Their account is wiped/),
    ).toBeInTheDocument();
    expect(mocked.anonymize).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Yes, remove" }));
    await waitFor(() => expect(mocked.anonymize).toHaveBeenCalledWith("u2"));
    expect(await screen.findByText("Removed")).toBeInTheDocument();
    await waitFor(() => expect(mocked.list).toHaveBeenCalledTimes(2));
  });

  it("Keep cancels the anonymize confirm", async () => {
    const menu = await openMemberMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Remove & anonymize…" }));
    await userEvent.click(await screen.findByRole("button", { name: "Keep" }));
    expect(mocked.anonymize).not.toHaveBeenCalled();
    expect(screen.queryByText(/account is wiped/)).not.toBeInTheDocument();
  });

  it("a person with another company is removed from this company only", async () => {
    mocked.list.mockResolvedValue([admin, { ...member, in_other_companies: true }]);
    const menu = await openMemberMenu();
    expect(menu.queryByRole("menuitem", { name: "Deactivate" })).not.toBeInTheDocument();
    expect(
      menu.queryByRole("menuitem", { name: "Remove & anonymize…" }),
    ).not.toBeInTheDocument();
    await userEvent.click(menu.getByRole("menuitem", { name: "Remove from company…" }));
    expect(
      await screen.findByText(
        /Remove dana\.kowalska@x\.dev from this company\? They keep their account/,
      ),
    ).toBeInTheDocument();
    expect(mocked.removeFromCompany).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Yes, remove" }));
    await waitFor(() => expect(mocked.removeFromCompany).toHaveBeenCalledWith("u2"));
    expect(mocked.anonymize).not.toHaveBeenCalled();
    expect(await screen.findByText("Removed from the company")).toBeInTheDocument();
    await waitFor(() => expect(mocked.list).toHaveBeenCalledTimes(2));
  });

  it("Keep cancels the remove from company confirm, 409 detail surfaces", async () => {
    mocked.list.mockResolvedValue([admin, { ...member, in_other_companies: true }]);
    mocked.removeFromCompany.mockRejectedValue(
      new ApiError(409, "Reassign or cancel their upcoming interviews first"),
    );
    let menu = await openMemberMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Remove from company…" }));
    await userEvent.click(await screen.findByRole("button", { name: "Keep" }));
    expect(mocked.removeFromCompany).not.toHaveBeenCalled();
    expect(screen.queryByText(/from this company\?/)).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Actions for dana.kowalska@x.dev" }),
    );
    menu = within(await screen.findByRole("menu"));
    await userEvent.click(menu.getByRole("menuitem", { name: "Remove from company…" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, remove" }));
    expect(
      await screen.findByText("Reassign or cancel their upcoming interviews first"),
    ).toBeInTheDocument();
  });

  it("anonymize 409 detail renders inside that member's row", async () => {
    mocked.anonymize.mockRejectedValue(
      new ApiError(409, "Reassign or cancel their upcoming interviews first"),
    );
    const menu = await openMemberMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Remove & anonymize…" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, remove" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Reassign or cancel their upcoming interviews first");
    const row = screen.getByText("dana.kowalska@x.dev").closest("li");
    expect(row).not.toBeNull();
    expect(row).toContainElement(alert);
  });

  it("offers the Reviewer role on invite and on member rows, and explains it", async () => {
    render(<TeamPage />);
    const invite = await screen.findByLabelText("Invite role");
    await userEvent.selectOptions(invite, "reviewer");
    expect(within(invite).getByRole("option", { name: "Reviewer" })).toBeInTheDocument();
    const rowSelect = await screen.findByLabelText(`Role for ${member.email}`);
    expect(within(rowSelect).getByRole("option", { name: "Reviewer" })).toBeInTheDocument();
    expect(
      screen.getByText(/sees only candidates handed to them for an interview or a scorecard/),
    ).toBeInTheDocument();
  });

  it("lists members with display name, activity string, and count header", async () => {
    render(<TeamPage />);
    expect(await screen.findByText("Admin", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("Dana Kowalska")).toBeInTheDocument();
    expect(screen.getByText("admin@x.dev")).toBeInTheDocument();
    expect(screen.getByText("dana.kowalska@x.dev")).toBeInTheDocument();
    expect(screen.getByText("2 members · 1 pending invite")).toBeInTheDocument();
    expect(screen.getByText("active 1h ago")).toBeInTheDocument();
    expect(screen.getByText("never logged in")).toBeInTheDocument();
  });

  it("shows the pending invite row with meta line and pending pill", async () => {
    render(<TeamPage />);
    expect(await screen.findByText("sofia@x.dev")).toBeInTheDocument();
    expect(screen.getByText("invite pending")).toBeInTheDocument();
    expect(screen.getByText("invited 2d ago · Member · expires in 5d")).toBeInTheDocument();
  });

  it("sends an invite from the invite bar", async () => {
    render(<TeamPage />);
    await screen.findByText("Dana Kowalska");
    await userEvent.type(screen.getByLabelText("Invite email"), "new@x.dev");
    await userEvent.selectOptions(screen.getByLabelText("Invite role"), "member");
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
    await waitFor(() => expect(mocked.invite).toHaveBeenCalledWith("new@x.dev", "member"));
    expect(await screen.findByRole("status")).toHaveTextContent("Invite sent to new@x.dev");
  });

  it("surfaces API conflicts when sending an invite", async () => {
    mocked.invite.mockRejectedValue(new Error("This email already has a pending invite"));
    render(<TeamPage />);
    await screen.findByText("Dana Kowalska");
    await userEvent.type(screen.getByLabelText("Invite email"), "sofia@x.dev");
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This email already has a pending invite",
    );
  });

  it("resends a pending invite", async () => {
    render(<TeamPage />);
    await screen.findByText("sofia@x.dev");
    await userEvent.click(screen.getByRole("button", { name: "Resend" }));
    await waitFor(() => expect(mocked.resendInvite).toHaveBeenCalledWith("i1"));
    expect(await screen.findByRole("status")).toHaveTextContent("Invite re-sent to sofia@x.dev");
  });

  it("revokes a pending invite after an inline confirm", async () => {
    render(<TeamPage />);
    await screen.findByText("sofia@x.dev");
    await userEvent.click(screen.getByRole("button", { name: "Revoke" }));
    expect(screen.getByText(/Revoke the invite to sofia@x\.dev\?/)).toBeInTheDocument();
    expect(mocked.revokeInvite).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, revoke" }));
    await waitFor(() => expect(mocked.revokeInvite).toHaveBeenCalledWith("i1"));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Invite to sofia@x.dev revoked",
    );
  });

  it("Keep cancels a revoke", async () => {
    render(<TeamPage />);
    await screen.findByText("sofia@x.dev");
    await userEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(mocked.revokeInvite).not.toHaveBeenCalled();
    expect(screen.queryByText(/Revoke the invite to/)).not.toBeInTheDocument();
  });

  it("a new action clears the previous notice", async () => {
    render(<TeamPage />);
    await screen.findByText("Dana Kowalska");
    await userEvent.type(screen.getByLabelText("Invite email"), "new@x.dev");
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Invite sent to new@x.dev");
    mocked.resendInvite.mockReturnValue(new Promise(() => {}));
    await userEvent.click(screen.getByRole("button", { name: "Resend" }));
    expect(screen.getByRole("status")).not.toHaveTextContent("Invite sent");
  });

  it("a role change says so and Undo puts the old role back", async () => {
    render(<TeamPage />);
    const select = await screen.findByLabelText("Role for dana.kowalska@x.dev");
    await userEvent.selectOptions(select, "admin");
    await waitFor(() => expect(mocked.update).toHaveBeenCalledWith("u2", { role: "admin" }));
    const status = await screen.findByRole("status");
    await waitFor(() =>
      expect(status).toHaveTextContent("Role changed to Admin for dana.kowalska@x.dev"),
    );
    await userEvent.click(within(status).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(mocked.update).toHaveBeenLastCalledWith("u2", { role: "member" }));
    await waitFor(() =>
      expect(status).toHaveTextContent("Role changed back to Member for dana.kowalska@x.dev"),
    );
  });

  it("a failed role change renders inside the row", async () => {
    mocked.update.mockRejectedValue(new ApiError(409, "A company needs at least one admin"));
    render(<TeamPage />);
    const select = await screen.findByLabelText("Role for dana.kowalska@x.dev");
    await userEvent.selectOptions(select, "reviewer");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("A company needs at least one admin");
    expect(select.closest("li")).toContainElement(alert);
  });

  it("Deactivate asks first, then deactivates", async () => {
    const menu = await openMemberMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Deactivate…" }));
    expect(
      await screen.findByText(/Deactivate dana\.kowalska@x\.dev\? They can no longer sign in/),
    ).toBeInTheDocument();
    expect(mocked.update).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, deactivate" }));
    await waitFor(() => expect(mocked.update).toHaveBeenCalledWith("u2", { is_active: false }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "dana.kowalska@x.dev deactivated",
    );
  });

  it("your own row is marked You and offers no role change or destructive item", async () => {
    render(<TeamPage />);
    expect(await screen.findByText("You")).toBeInTheDocument();
    const own = await screen.findByLabelText("Role for admin@x.dev");
    await waitFor(() => expect(own).toBeDisabled());
    expect(own).toHaveAccessibleDescription(/Ask another admin/);
    expect(screen.getByLabelText("Role for dana.kowalska@x.dev")).toBeEnabled();

    await userEvent.click(screen.getByRole("button", { name: "Actions for admin@x.dev" }));
    const menu = within(await screen.findByRole("menu"));
    for (const item of menu.getAllByRole("menuitem")) {
      expect(item).toHaveAttribute("aria-disabled", "true");
    }
    await userEvent.click(menu.getByRole("menuitem", { name: "Remove & anonymize…" }));
    expect(screen.queryByText(/Remove admin@x\.dev\?/)).not.toBeInTheDocument();
  });

  it("the invite role hint follows the chosen role", async () => {
    render(<TeamPage />);
    const role = await screen.findByLabelText("Invite role");
    expect(role).toHaveAccessibleDescription(/Member - runs day-to-day recruiting/);
    await userEvent.selectOptions(role, "reviewer");
    expect(role).toHaveAccessibleDescription(
      "Reviewer - sees only the applicants you hand them",
    );
    await userEvent.selectOptions(role, "admin");
    expect(role).toHaveAccessibleDescription(/Admin - everything a Member does/);
  });

  it("prefers a member's own display name over the email-derived one", async () => {
    mocked.list.mockResolvedValue([
      { ...member, display_name: "Dana K.", display_label: "Dana K." },
    ]);
    render(<TeamPage />);
    expect(await screen.findByText("Dana K.")).toBeInTheDocument();
    expect(screen.queryByText("Dana Kowalska")).not.toBeInTheDocument();
  });

  it("replaces the invite bar with a note on a demo instance", async () => {
    mockedApi.providers.mockResolvedValue({ google: false, mode: "single", demo: true });
    render(<TeamPage />);
    expect(
      await screen.findByText(/Inviting teammates is off on the demo workspace/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Invite email")).toBeNull();
    expect(screen.queryByRole("button", { name: "Invite member" })).toBeNull();
    await screen.findByText("dana.kowalska@x.dev"); // the roster still renders
  });

  it("shows a skeleton subtitle while the team loads, not loading text", async () => {
    let resolve: (users: TeamUser[]) => void = () => {};
    mocked.list.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<TeamPage />);
    expect(screen.getByText("Loading team")).toHaveClass("sr-only");
    expect(screen.queryByText(/loading…/)).toBeNull();
    resolve([admin, member]);
    expect(await screen.findByText("2 members · 1 pending invite")).toBeInTheDocument();
    expect(screen.queryByText("Loading team")).toBeNull();
  });

  it("names the busy invite button and shows a spinner, not a bare ellipsis", async () => {
    let resolve: (invite: TeamInvite) => void = () => {};
    mocked.invite.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<TeamPage />);
    await screen.findByText("Dana Kowalska");
    await userEvent.type(screen.getByLabelText("Invite email"), "new@x.dev");
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
    const busy = await screen.findByRole("button", { name: "Sending invite" });
    expect(busy).toBeDisabled();
    expect(busy).not.toHaveTextContent("…");
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();
    resolve({ ...pending, id: "i2", email: "new@x.dev" });
    expect(await screen.findByRole("button", { name: "Send invite" })).toBeEnabled();
  });

  it("fits rows on phones: emails truncate with a title, pills never wrap", async () => {
    const longEmail = "critical.hiring.partner.long.address@example-company.dev";
    mocked.list.mockResolvedValue([admin, { ...member, email: longEmail, is_active: false }]);
    mocked.listInvites.mockResolvedValue([{ ...pending, email: `invite.${longEmail}` }]);
    render(<TeamPage />);

    const email = await screen.findByText(longEmail);
    expect(email).toHaveClass("truncate");
    expect(email).toHaveAttribute("title", longEmail);
    const inviteEmail = screen.getByText(`invite.${longEmail}`);
    expect(inviteEmail).toHaveClass("truncate", "min-w-0");
    expect(inviteEmail).toHaveAttribute("title", `invite.${longEmail}`);
    for (const pill of [
      screen.getByText("invite pending"),
      screen.getByText("deactivated"),
      await screen.findByText("You"),
    ]) {
      expect(pill).toHaveClass("whitespace-nowrap", "shrink-0");
    }

    // identity is the full first line below sm; controls sit on a second,
    // avatar-indented line and rejoin the row from sm up
    const select = screen.getByLabelText(`Role for ${longEmail}`);
    const controls = select.parentElement?.parentElement as HTMLElement;
    expect(controls).toHaveClass("w-full", "pl-[46px]", "sm:w-auto", "sm:pl-0");
    expect(within(controls).getByText("never logged in")).toHaveClass("truncate", "sm:w-[110px]");
    expect(
      within(controls).getByRole("button", { name: `Actions for ${longEmail}` }),
    ).toBeInTheDocument();
    const identity = email.closest("div.w-full") as HTMLElement;
    expect(identity).toHaveClass("min-w-0", "sm:flex-1");

    const resend = screen.getByRole("button", { name: "Resend" });
    expect(resend.parentElement).toHaveClass("w-full", "pl-[46px]", "sm:w-auto");
  });
});
