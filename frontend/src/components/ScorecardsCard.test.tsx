import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, scorecards, team, type Scorecard, type TeamUser, type UserOut } from "@/lib/api";

import { LOCALE_STORAGE_KEY } from "@/lib/i18n/locale";

import { ScorecardsCard } from "./ScorecardsCard";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, me: vi.fn() },
    scorecards: {
      list: vi.fn(),
      requestFrom: vi.fn(),
      dismiss: vi.fn(),
      submit: vi.fn(),
      decline: vi.fn(),
    },
    team: { ...original.team, list: vi.fn() },
  };
});

const mockedApi = vi.mocked(api);
const mockedCards = vi.mocked(scorecards);
const mockedTeam = vi.mocked(team);

const criteria = [{ id: "c1", label: "Communication", hint: "" }];

function me(): UserOut {
  return { id: "u-me", company_id: "co", email: "me@acme.dev", role: "member", has_password: true };
}

function member(id: string, label: string, active = true): TeamUser {
  return {
    id,
    email: `${id}@acme.dev`,
    display_label: label,
    role: "member",
    is_active: active,
    last_login_at: null,
    created_at: "2026-01-01T00:00:00Z",
  };
}

function row(overrides: Partial<Scorecard> = {}): Scorecard {
  return {
    id: "s1",
    application_id: "app1",
    reviewer_user_id: "u-jane",
    reviewer_label: "Jane Doe",
    requested_by_label: "Me",
    interview_id: null,
    requested_at: "2026-10-01T10:00:00Z",
    due_from: "2026-10-01T10:00:00Z",
    submitted_at: null,
    dismissed_at: null,
    declined_at: null,
    state: "open",
    waiting_days: 4,
    criteria,
    ratings: {},
    recommendation: null,
    comment: null,
    edited: false,
    can_edit: false,
    ...overrides,
  };
}

describe("ScorecardsCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedApi.me.mockResolvedValue(me());
    mockedCards.list.mockResolvedValue([]);
    mockedCards.requestFrom.mockResolvedValue(row());
    mockedCards.dismiss.mockResolvedValue(undefined);
    mockedCards.submit.mockResolvedValue(row({ state: "submitted" }));
    mockedCards.decline.mockResolvedValue(undefined);
    mockedTeam.list.mockResolvedValue([]);
  });

  it("shows a skeleton, then the heading", async () => {
    render(<ScorecardsCard applicationId="app1" />);
    expect(document.querySelector("[aria-busy='true']")).toBeInTheDocument();
    expect(await screen.findByText("Scorecards")).toBeInTheDocument();
  });

  it.each([
    [0, "Waiting on Jane Doe, requested today"],
    [1, "Waiting on Jane Doe for 1 day"],
    [4, "Waiting on Jane Doe for 4 days"],
  ])("renders waiting copy for %i days", async (days, copy) => {
    mockedCards.list.mockResolvedValue([row({ waiting_days: days })]);
    render(<ScorecardsCard applicationId="app1" />);
    expect(await screen.findByText(copy)).toBeInTheDocument();
  });

  it("dismisses an open row and reloads", async () => {
    mockedCards.list.mockResolvedValueOnce([row()]).mockResolvedValueOnce([]);
    render(<ScorecardsCard applicationId="app1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    expect(mockedCards.dismiss).toHaveBeenCalledWith("s1");
    await waitFor(() => expect(screen.queryByText(/Waiting on/)).not.toBeInTheDocument());
  });

  it("does not list dismissed rows", async () => {
    mockedCards.list.mockResolvedValue([row({ state: "dismissed" })]);
    render(<ScorecardsCard applicationId="app1" />);
    await screen.findByText("Scorecards");
    expect(screen.queryByText("Jane Doe")).not.toBeInTheDocument();
  });

  it("request picker excludes self, open and submitted reviewers and inactive users", async () => {
    mockedCards.list.mockResolvedValue([
      row({ id: "s1", reviewer_user_id: "u-open", reviewer_label: "Opal Open" }),
      row({ id: "s2", reviewer_user_id: "u-done", reviewer_label: "Dan Done", state: "submitted", recommendation: "yes" }),
      row({ id: "s3", reviewer_user_id: "u-dis", reviewer_label: "Di Dismissed", state: "dismissed" }),
    ]);
    mockedTeam.list.mockResolvedValue([
      member("u-me", "Me Myself"),
      member("u-open", "Opal Open"),
      member("u-done", "Dan Done"),
      member("u-dis", "Di Dismissed"),
      member("u-gone", "Gone Gary", false),
      member("u-new", "Nia New"),
    ]);
    render(<ScorecardsCard applicationId="app1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Request" }));
    const menu = await screen.findByRole("menu", { name: "Request" });
    const names = within(menu).getAllByRole("menuitem").map((o) => o.textContent);
    expect(names).toEqual(["Di Dismissed", "Nia New", "Cancel"]);

    await userEvent.click(within(menu).getByRole("menuitem", { name: "Nia New" }));
    expect(mockedCards.requestFrom).toHaveBeenCalledWith("app1", "u-new");
  });

  it("arrowing through teammates asks nobody, and Cancel closes the picker", async () => {
    mockedTeam.list.mockResolvedValue([member("u-a", "Ada A"), member("u-b", "Bo B")]);
    render(<ScorecardsCard applicationId="app1" />);
    const trigger = await screen.findByRole("button", { name: "Request" });
    await waitFor(() => expect(trigger).toBeEnabled());
    trigger.focus();
    await userEvent.keyboard("{ArrowDown}");
    await screen.findByRole("menu");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
    expect(mockedCards.requestFrom).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("menuitem", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(mockedCards.requestFrom).not.toHaveBeenCalled();
  });

  it("Request is disabled with a reason when nobody is left to ask", async () => {
    mockedCards.list.mockResolvedValue([row({ reviewer_user_id: "u-open" })]);
    mockedTeam.list.mockResolvedValue([member("u-me", "Me Myself"), member("u-open", "Opal Open")]);
    render(<ScorecardsCard applicationId="app1" />);
    const trigger = await screen.findByRole("button", { name: "Request" });
    await waitFor(() => expect(trigger).toBeDisabled());
    expect(trigger).toHaveAccessibleDescription("No one left to ask");
    expect(screen.getByText("No one left to ask")).toBeVisible();
  });

  it("shows a request failure inline", async () => {
    mockedTeam.list.mockResolvedValue([member("u-new", "Nia New")]);
    mockedCards.requestFrom.mockRejectedValue(new Error("Already submitted"));
    render(<ScorecardsCard applicationId="app1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Request" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Nia New" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Already submitted");
  });

  it("renders a submitted row with chip, dots, comment and edited", async () => {
    mockedCards.list.mockResolvedValue([
      row({
        state: "submitted",
        recommendation: "strong_yes",
        comment: "Would hire tomorrow",
        submitted_at: "2026-10-02T10:00:00Z",
        edited: true,
        criteria: [
          { id: "c1", label: "Communication", hint: "" },
          { id: "c2", label: "Craft", hint: "" },
        ],
        ratings: { c1: 3 },
      }),
    ]);
    render(<ScorecardsCard applicationId="app1" />);
    expect(await screen.findByText("Strong yes")).toBeInTheDocument();
    expect(screen.getByText("Would hire tomorrow")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "3 of 4" })).toBeInTheDocument();
    expect(screen.getByText("Not assessed")).toBeInTheDocument();
    expect(screen.getByText(/edited/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("stays English on the untranslated applicant page when German is picked", async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");
    try {
      mockedCards.list.mockResolvedValue([
        row({ state: "submitted", recommendation: "yes", submitted_at: "2026-10-02T10:00:00Z" }),
      ]);
      render(<ScorecardsCard applicationId="app1" />);
      expect(await screen.findAllByText("Not assessed")).not.toHaveLength(0);
      expect(screen.queryByText("Nicht bewertet")).not.toBeInTheDocument();
    } finally {
      window.localStorage.removeItem(LOCALE_STORAGE_KEY);
    }
  });

  it("shows after the interview for an auto-request whose interview is ahead", async () => {
    mockedTeam.list.mockResolvedValue([member("u-jane", "Jane Doe")]);
    mockedCards.list.mockResolvedValue([
      row({
        waiting_days: 0,
        due_from: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      }),
    ]);
    render(<ScorecardsCard applicationId="app1" />);
    expect(await screen.findByText(/Waiting on Jane Doe after the interview/)).toBeInTheDocument();
    expect(screen.queryByText(/requested today/)).not.toBeInTheDocument();
  });

  it("does not offer Request again on the caller's own declined row", async () => {
    mockedTeam.list.mockResolvedValue([member("u-me", "Me")]);
    mockedCards.list.mockResolvedValue([
      row({ state: "declined", reviewer_user_id: "u-me", reviewer_label: "Me" }),
    ]);
    render(<ScorecardsCard applicationId="app1" />);
    expect(await screen.findByText(/Declined by Me/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request again" })).not.toBeInTheDocument();
  });

  it("declined row of an active teammate offers Request again", async () => {
    mockedTeam.list.mockResolvedValue([member("u-jane", "Jane Doe")]);
    mockedCards.list.mockResolvedValue([row({ state: "declined" })]);
    render(<ScorecardsCard applicationId="app1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Request again" }));
    expect(mockedCards.requestFrom).toHaveBeenCalledWith("app1", "u-jane");
  });

  it.each([
    ["absent from the team list", []],
    ["inactive", [member("u-jane", "Jane Doe", false)]],
  ])("hides Request again when the reviewer is %s", async (_name, list) => {
    mockedTeam.list.mockResolvedValue(list);
    mockedCards.list.mockResolvedValue([
      row({ state: "declined" }),
      row({
        id: "s2",
        state: "submitted",
        recommendation: "no",
        reviewer_user_id: "u-jane",
      }),
    ]);
    render(<ScorecardsCard applicationId="app1" />);
    expect(await screen.findByText("Declined by Jane Doe")).toBeInTheDocument();
    await waitFor(() => expect(mockedTeam.list).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Request again" })).not.toBeInTheDocument();
    expect(screen.getByText("No")).toBeInTheDocument();
  });

  it("hides Request again when the team list fails to load", async () => {
    mockedTeam.list.mockRejectedValue(new Error("nope"));
    mockedCards.list.mockResolvedValue([row({ state: "declined" })]);
    render(<ScorecardsCard applicationId="app1" />);
    expect(await screen.findByText("Declined by Jane Doe")).toBeInTheDocument();
    await waitFor(() => expect(mockedTeam.list).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Request again" })).not.toBeInTheDocument();
  });

  it("renders the inline form for the user's own open row and submits it", async () => {
    mockedCards.list.mockResolvedValue([row({ reviewer_user_id: "u-me", reviewer_label: "Me" })]);
    render(<ScorecardsCard applicationId="app1" autoOpen />);
    expect(await screen.findByRole("radiogroup", { name: "Communication" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Yes" }));
    await userEvent.click(screen.getByRole("button", { name: "Submit scorecard" }));
    expect(mockedCards.submit).toHaveBeenCalledWith("app1", {
      ratings: {},
      recommendation: "yes",
      comment: null,
    });
  });

  it("declines from the inline form", async () => {
    mockedCards.list.mockResolvedValue([row({ reviewer_user_id: "u-me", reviewer_label: "Me" })]);
    render(<ScorecardsCard applicationId="app1" />);
    await userEvent.click(await screen.findByText("I did not assess this candidate"));
    expect(mockedCards.decline).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(mockedCards.decline).toHaveBeenCalledWith("app1");
  });

  it("swaps a submitted own row to the form with Edit when can_edit", async () => {
    mockedCards.list.mockResolvedValue([
      row({
        reviewer_user_id: "u-me",
        reviewer_label: "Me",
        state: "submitted",
        recommendation: "no",
        comment: "meh",
        can_edit: true,
        ratings: { c1: 3 },
        submitted_at: "2026-10-02T10:00:00Z",
      }),
    ]);
    render(<ScorecardsCard applicationId="app1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.getByLabelText(/Notes for the hiring team/)).toHaveValue("meh");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(mockedCards.submit).toHaveBeenCalledWith("app1", {
      ratings: { c1: 3 },
      recommendation: "no",
      comment: "meh",
    });
  });

  it("shows a load failure inline", async () => {
    mockedCards.list.mockRejectedValue(new Error("boom"));
    render(<ScorecardsCard applicationId="app1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
  });

  it("says so when ?scorecard=1 finds nothing waiting for the user", async () => {
    mockedCards.list.mockResolvedValue([row({ state: "submitted", reviewer_user_id: "u-jane" })]);
    render(<ScorecardsCard applicationId="app1" autoOpen />);
    const section = await screen.findByRole("region", { name: "Scorecards" });
    expect(within(section).getByRole("status")).toHaveTextContent(
      "No scorecard is waiting for you on this application.",
    );
  });

  it("stays quiet about a waiting scorecard without ?scorecard=1 or when the form is there", async () => {
    const first = render(<ScorecardsCard applicationId="app1" />);
    await screen.findByRole("region", { name: "Scorecards" });
    expect(screen.queryByText(/No scorecard is waiting for you/)).toBeNull();
    first.unmount();

    mockedCards.list.mockResolvedValue([row({ reviewer_user_id: "u-me", reviewer_label: "Me" })]);
    render(<ScorecardsCard applicationId="app1" autoOpen />);
    expect(await screen.findByText("Your scorecard")).toBeInTheDocument();
    expect(screen.queryByText(/No scorecard is waiting for you/)).toBeNull();
  });
});
