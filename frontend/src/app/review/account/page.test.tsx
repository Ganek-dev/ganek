import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, review } from "@/lib/api";

import { LOCALE_STORAGE_KEY, LocaleProvider } from "@/lib/i18n/locale";

import ReviewAccountPage from "./page";

vi.mock("next/navigation", () => ({
  usePathname: () => "/review/account",
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      me: vi.fn(),
      updateProfile: vi.fn(),
      providers: vi.fn(),
      availability: { get: vi.fn(), set: vi.fn() },
    },
    review: { ...original.review, list: vi.fn() },
  };
});

const mocked = vi.mocked(api, true);
const mockedReview = vi.mocked(review, true);
const reviewer = {
  id: "u2",
  company_id: "c1",
  email: "max@acme.example",
  has_password: true,
  role: "reviewer" as const,
  display_name: "Max Berger",
  display_label: "Max Berger",
  mfa_enabled: false,
};

const interviewRow = {
  application_id: "a1",
  candidate_name: "Jana Novak",
  job_title: "Backend engineer",
  stage_label: "Interview",
  scorecard_state: null,
  scorecard_due_from: null,
  scorecard_submitted_at: null,
  scorecard_requested_by: null,
  scorecard_reminded_at: null,
  interview_start: "2026-12-10T10:00:00Z",
};

describe("ReviewAccountPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.me.mockResolvedValue(reviewer);
    mocked.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.availability.get.mockResolvedValue({
      timezone: "",
      is_default: true,
      location: "Room 2",
      days: {},
    });
    mockedReview.list.mockResolvedValue([]);
  });

  it("edits the display name and shows 2FA and the interview location, no admin tabs", async () => {
    mockedReview.list.mockResolvedValue([interviewRow]);
    mocked.updateProfile.mockResolvedValue({ ...reviewer, display_name: "Maxi" });
    render(<ReviewAccountPage />);
    await waitFor(() => expect(screen.getByLabelText("Display name")).toHaveValue("Max Berger"));
    const name = screen.getByLabelText("Display name");
    await userEvent.clear(name);
    await userEvent.type(name, "Maxi");
    await userEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(mocked.updateProfile).toHaveBeenCalledWith("Maxi"));
    expect(await screen.findByText(/two-factor|Two-factor/i)).toBeInTheDocument();
    expect(await screen.findByDisplayValue("Room 2")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Settings sections" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to candidates/ })).toHaveAttribute(
      "href",
      "/review",
    );
  });
});

describe("ReviewAccountPage availability and save state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.me.mockResolvedValue(reviewer);
    mocked.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.availability.get.mockResolvedValue({
      timezone: "",
      is_default: true,
      location: "Room 2",
      days: {},
    });
    mockedReview.list.mockResolvedValue([{ ...interviewRow, interview_start: null }]);
  });

  it("keeps availability collapsed for a reviewer without interviews and opens it on click", async () => {
    render(<ReviewAccountPage />);
    const toggle = await screen.findByRole("button", {
      name: /Do you run interviews\? Set your hours/,
    });
    await waitFor(() => expect(mockedReview.list).toHaveBeenCalled());
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(mocked.availability.get).not.toHaveBeenCalled();
    expect(screen.queryByDisplayValue("Room 2")).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByDisplayValue("Room 2")).toBeInTheDocument();
  });

  it("opens availability by default when the reviewer runs an interview", async () => {
    mockedReview.list.mockResolvedValue([interviewRow]);
    render(<ReviewAccountPage />);
    expect(await screen.findByDisplayValue("Room 2")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Do you run interviews\? Set your hours/ }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("shows Saving while the name saves and clears Saved on the next edit", async () => {
    let resolve: (u: typeof reviewer) => void = () => {};
    mocked.updateProfile.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<ReviewAccountPage />);
    await waitFor(() => expect(screen.getByLabelText("Display name")).toHaveValue("Max Berger"));
    await userEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("button", { name: "Saving" })).toBeDisabled();
    resolve(reviewer);
    expect(await screen.findByRole("button", { name: "Saved" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Display name"), "!");
    expect(screen.getByRole("button", { name: "Save name" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Saved" })).not.toBeInTheDocument();
  });
});

describe("ReviewAccountPage language", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.me.mockResolvedValue(reviewer);
    mocked.providers.mockResolvedValue({ google: false, mode: "single" });
    mocked.availability.get.mockResolvedValue({
      timezone: "",
      is_default: true,
      location: "Room 2",
      days: {},
    });
    mockedReview.list.mockResolvedValue([]);
  });
  afterEach(() => window.localStorage.removeItem(LOCALE_STORAGE_KEY));

  it("switches the page to German from the language card, with no partial note", async () => {
    render(
      <LocaleProvider>
        <ReviewAccountPage />
      </LocaleProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Account" })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Interface language"), "de");
    expect(await screen.findByRole("heading", { name: "Konto" })).toBeInTheDocument();
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
    expect(screen.getByRole("link", { name: /Zurück zu den Bewerbenden/ })).toBeInTheDocument();
    expect(screen.queryByText(/vorerst auf Englisch/)).not.toBeInTheDocument();
  });
});
