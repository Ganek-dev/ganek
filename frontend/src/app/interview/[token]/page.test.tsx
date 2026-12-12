// Pin the test-runner timezone so day-strip grouping / time labels are
// deterministic regardless of the machine or CI runner's default TZ (the
// component derives its display zone from Intl.DateTimeFormat().resolvedOptions()
// at render time, which reads process.env.TZ under Node). No other test in
// this file's worker asserts a specific local-hour value, so this is safe
// to set unconditionally before any imports run.
process.env.TZ = "Europe/Berlin";

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  publicApplications,
  publicInterviews,
  type InterviewPublic,
} from "@/lib/api";
import { browserHour12 } from "@/lib/time";

import InterviewBookingPage from "./page";

vi.mock("next/navigation", () => ({
  useParams: () => ({ token: "iv-tok" }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    publicInterviews: {
      get: vi.fn(),
      book: vi.fn(),
      reschedule: vi.fn(),
      cancel: vi.fn(),
    },
    publicApplications: {
      ...original.publicApplications,
      requestLinks: vi.fn(),
    },
  };
});

const mocked = vi.mocked(publicInterviews);

const SLOT_A = "2027-01-05T09:00:00+00:00"; // Tue 10:00 Berlin
const SLOT_B = "2027-01-05T13:00:00+00:00"; // Tue 14:00 Berlin
const SLOT_C = "2027-01-06T10:30:00+00:00"; // Wed 11:30 Berlin

// A Monday with 3 open slots and a Tuesday with 2, for day-strip grouping.
const MON_1 = "2026-08-10T08:00:00+00:00"; // Mon 10:00 Berlin
const MON_2 = "2026-08-10T09:00:00+00:00"; // Mon 11:00 Berlin
const MON_3 = "2026-08-10T10:00:00+00:00"; // Mon 12:00 Berlin
const TUE_1 = "2026-08-11T08:00:00+00:00"; // Tue 10:00 Berlin
const TUE_2 = "2026-08-11T09:00:00+00:00"; // Tue 11:00 Berlin

function interview(overrides: Partial<InterviewPublic> = {}): InterviewPublic {
  return {
    company_name: "ACME Ganek",
    brand_primary: "#3b82f6",
    logo_url: null,
    job_title: "Backend Engineer",
    candidate_first_name: "Marta",
    title: "Hiring manager interview",
    description: "Your work, our stack, and the first 90 days.",
    duration_minutes: 45,
    timezone: "Europe/Berlin",
    status: "pending",
    interviewer_display: "Dana Kowalska",
    available_slots: [SLOT_A, SLOT_B, SLOT_C],
    scheduled_start: null,
    location: "",
    completed: false,
    status_token: null,
    ...overrides,
  };
}

/** Time buttons are named "Tue, Jan 5, 10:00 AM to 10:45 AM"; match on the start. */
function slotName(start: string): RegExp {
  return new RegExp(`, ${start} to `);
}

function withSlots(slots: string[]): InterviewPublic {
  return interview({ available_slots: slots });
}

/** A promise plus its own resolver, so a test can control exactly when a
 * mocked request settles - needed to reproduce request races (a stale
 * re-check GET resolving after a newer book/reschedule/cancel response). */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("InterviewBookingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(interview());
  });

  it("renders the pending state with interviewer panel and a day-strip time list", async () => {
    render(<InterviewBookingPage />);
    expect(
      await screen.findByRole("heading", { name: "Pick a time, Marta" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Dana Kowalska")).toBeInTheDocument();
    expect(screen.getByText("45 minutes")).toBeInTheDocument();
    expect(
      screen.getByText(/Times in your time zone \(Berlin, GMT\+1\)/),
    ).toBeInTheDocument();
    // first day (Tue, holding SLOT_A + SLOT_B) is auto-selected
    const tueTab = screen.getByRole("tab", { name: /tue.*2/i });
    expect(tueTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /wed.*1/i })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(
      screen.getByRole("button", { name: slotName("10:00 AM") }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: slotName("2:00 PM") }),
    ).toBeInTheDocument();
    // Wed's slot isn't shown until its day chip is active
    expect(
      screen.queryByRole("button", { name: slotName("11:30 AM") }),
    ).not.toBeInTheDocument();
    // Art. 13 recipients disclosure at the booking touchpoint (M5.6 G1)
    expect(
      screen.getByText(
        /calendar invite with your name and email to you and your interviewer/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Google/)).not.toBeInTheDocument();
  });

  it("before booking names the call instead of linking the empty room, text for a place", async () => {
    mocked.get.mockResolvedValue(
      interview({ location: "https://teams.example/room-2" }),
    );
    const { unmount } = render(<InterviewBookingPage />);
    expect(await screen.findByTestId("interview-video-call")).toHaveTextContent(
      "Video call (link after you book)",
    );
    expect(
      screen.queryByRole("link", { name: /teams\.example/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/teams\.example/)).not.toBeInTheDocument();
    unmount();
    mocked.get.mockResolvedValue(
      interview({ location: "https://meet.google.com/abc-defg-hij" }),
    );
    const second = render(<InterviewBookingPage />);
    expect(await screen.findByTestId("interview-video-call")).toHaveTextContent(
      "Google Meet (link after you book)",
    );
    expect(screen.queryByText(/meet\.google\.com/)).not.toBeInTheDocument();
    second.unmount();
    mocked.get.mockResolvedValue(interview({ location: "Room 2, 3rd floor" }));
    render(<InterviewBookingPage />);
    expect(await screen.findByText("Room 2, 3rd floor")).toBeInTheDocument();
  });

  it("groups slots into a day strip in the visitor's timezone and books from the time list", async () => {
    mocked.get.mockResolvedValue(
      withSlots([MON_1, MON_2, MON_3, TUE_1, TUE_2]),
    );
    mocked.book.mockResolvedValue(
      interview({
        status: "booked",
        scheduled_start: MON_1,
        location: "https://meet.example/x",
      }),
    );
    render(<InterviewBookingPage />);
    const mondayTab = await screen.findByRole("tab", { name: /mon.*3/i });
    expect(mondayTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /tue.*2/i })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    await userEvent.click(mondayTab);
    await userEvent.click(
      screen.getByRole("button", { name: slotName("10:00 AM") }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: /confirm interview/i }),
    );
    expect(mocked.book).toHaveBeenCalledWith(
      "iv-tok",
      MON_1,
      "Europe/Berlin",
      browserHour12(),
    );
  });

  it("renders every day with slots, a week at a time, even past the old 14-day cap", async () => {
    // 15 distinct interviewer-tz days, one slot each - the day strip used to
    // slice to MAX_DAY_CHIPS (14), silently dropping the 15th. It now pages
    // through them a week at a time instead of a raw scrolling row.
    const fifteenDays = Array.from(
      { length: 15 },
      (_, i) => `2026-08-${String(10 + i).padStart(2, "0")}T08:00:00+00:00`,
    );
    mocked.get.mockResolvedValue(withSlots(fifteenDays));
    render(<InterviewBookingPage />);
    await screen.findByRole("tablist");
    expect(screen.getAllByRole("tab")).toHaveLength(7);
    expect(
      screen.getByRole("button", { name: "Previous week" }),
    ).toBeDisabled();
    expect(screen.getByText("Aug 10 to Aug 16")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getAllByRole("tab")).toHaveLength(7);
    expect(screen.getByRole("tab", { name: /aug 17/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(screen.getByRole("tab", { name: /aug 24/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next week" })).toBeDisabled();
    // keyboard: ArrowLeft from the first day of a week pages back and keeps focus
    screen.getByRole("tab", { name: /aug 24/i }).focus();
    await userEvent.keyboard("{ArrowLeft}");
    const aug23 = screen.getByRole("tab", { name: /aug 23/i });
    expect(aug23).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(aug23).toHaveFocus());
  });

  it("names time buttons with the date and range, inside a tabpanel tied to the tab", async () => {
    render(<InterviewBookingPage />);
    const tueTab = await screen.findByRole("tab", { name: /tue.*2/i });
    expect(
      screen.getByRole("button", { name: "Tue, Jan 5, 10:00 AM to 10:45 AM" }),
    ).toBeInTheDocument();
    const panel = screen.getByRole("tabpanel");
    expect(tueTab).toHaveAttribute("aria-controls", panel.id);
    expect(panel).toHaveAttribute("aria-labelledby", tueTab.id);
    expect(panel).toContainElement(
      screen.getByRole("button", { name: slotName("2:00 PM") }),
    );
    // pills keep horizontal padding and a 44px minimum width
    expect(
      screen.getByRole("button", { name: slotName("2:00 PM") }),
    ).toHaveClass("px-3", "min-w-11", "h-11");
  });

  it("booking shows a busy label, then moves focus to the result heading", async () => {
    const booking = deferred<InterviewPublic>();
    mocked.book.mockReturnValue(booking.promise);
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: slotName("10:00 AM") }),
    );
    // the summary sits in a polite live region
    expect(
      screen
        .getByText(/Tue, Jan 5 · 10:00 AM - 10:45 AM/)
        .closest("[aria-live]"),
    ).toHaveAttribute("aria-live", "polite");
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm interview" }),
    );
    const busyButton = screen.getByRole("button", { name: "Booking…" });
    expect(busyButton).toBeDisabled();
    expect(busyButton.closest("[aria-busy]")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await act(async () => {
      booking.resolve(
        interview({
          status: "booked",
          scheduled_start: SLOT_A,
          available_slots: [],
        }),
      );
    });
    const result = await screen.findByRole("heading", {
      name: /^Tue, Jan 5(, 2027)?$/,
    });
    await waitFor(() => expect(result).toHaveFocus());
    const status = result.closest('[role="status"]');
    expect(status).not.toBeNull();
    expect(status).toHaveTextContent("10:00 AM - 10:45 AM");
    expect(
      screen.getByText(/invite was emailed to you and Dana Kowalska/),
    ).toBeInTheDocument();
    // the Art. 13 "Confirming sends..." line is for picking only
    expect(
      screen.queryByText(/Confirming sends a calendar invite/),
    ).not.toBeInTheDocument();
  });

  it("reschedule keeps the current time visible, says Moving, then the moved line", async () => {
    mocked.get.mockResolvedValue(
      interview({
        status: "booked",
        scheduled_start: SLOT_A,
        available_slots: [SLOT_B, SLOT_C],
      }),
    );
    const moving = deferred<InterviewPublic>();
    mocked.reschedule.mockReturnValue(moving.promise);
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Reschedule" }),
    );
    expect(
      screen.getByRole("heading", { name: "Choose a new time" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Current: Tue, Jan 5 · 10:00 AM - 10:45 AM/),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: slotName("2:00 PM") }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm new time" }),
    );
    expect(screen.getByRole("button", { name: "Moving…" })).toBeDisabled();
    await act(async () => {
      moving.resolve(
        interview({
          status: "booked",
          scheduled_start: SLOT_B,
          available_slots: [SLOT_A, SLOT_C],
        }),
      );
    });
    expect(
      await screen.findByText(
        "Rescheduled - a new invite is on its way to your email",
      ),
    ).toBeInTheDocument();
    const result = screen.getByRole("heading", {
      name: /^Tue, Jan 5(, 2027)?$/,
    });
    await waitFor(() => expect(result).toHaveFocus());
    expect(result.closest('[role="status"]')).toHaveTextContent(
      "2:00 PM - 2:45 PM",
    );
  });

  it("names the visitor's zone and no gap when the interviewer shares it", async () => {
    render(<InterviewBookingPage />);
    const note = await screen.findByTestId("zone-note");
    expect(note).toHaveTextContent("Times in your time zone (Berlin, GMT+1)");
    expect(note).not.toHaveTextContent(/ahead|behind/);
  });

  it("groups the active day's times into Morning and Afternoon", async () => {
    render(<InterviewBookingPage />);
    const morning = await screen.findByRole("group", { name: "Morning" });
    expect(morning).toHaveTextContent("10:00 AM");
    expect(screen.getByRole("group", { name: "Afternoon" })).toHaveTextContent(
      "2:00 PM",
    );
    expect(
      screen.queryByRole("group", { name: "Evening" }),
    ).not.toBeInTheDocument();
  });

  it("says what to do when none of the offered times suit", async () => {
    render(<InterviewBookingPage />);
    expect(await screen.findByTestId("interview-none-suit")).toHaveTextContent(
      "None of these work? Reply to the email from ACME Ganek and they will find another time.",
    );
  });

  it("keeps Confirm inline on a fine pointer", async () => {
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: slotName("2:00 PM") }),
    );
    expect(
      screen.getByRole("button", { name: "Confirm interview" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("interview-confirm-bar"),
    ).not.toBeInTheDocument();
  });

  it("pins the summary and Confirm to the bottom on a touch screen", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(pointer: coarse)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    mocked.book.mockResolvedValue(
      interview({ status: "booked", scheduled_start: SLOT_B }),
    );
    try {
      render(<InterviewBookingPage />);
      await userEvent.click(
        await screen.findByRole("button", { name: slotName("2:00 PM") }),
      );
      const bar = screen.getByTestId("interview-confirm-bar");
      expect(bar).toHaveClass("fixed", "bottom-0", "z-30");
      expect(bar).toHaveTextContent(/2:00 PM - 2:45 PM/);
      // one Confirm only, and it lives in the bar
      expect(
        screen.getAllByRole("button", { name: "Confirm interview" }),
      ).toHaveLength(1);
      await userEvent.click(
        within(bar).getByRole("button", { name: "Confirm interview" }),
      );
      await waitFor(() =>
        expect(mocked.book).toHaveBeenCalledWith(
          "iv-tok",
          SLOT_B,
          "Europe/Berlin",
          browserHour12(),
        ),
      );
      expect(
        await screen.findByRole("heading", { name: "You're booked in" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("interview-confirm-bar"),
      ).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("books the selected slot", async () => {
    mocked.book.mockResolvedValue(
      interview({
        status: "booked",
        scheduled_start: SLOT_B,
        location: "https://meet.example/x",
      }),
    );
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: slotName("2:00 PM") }),
    );
    expect(screen.getByText(/2:00 PM - 2:45 PM/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm interview" }),
    );
    await waitFor(() =>
      expect(mocked.book).toHaveBeenCalledWith(
        "iv-tok",
        SLOT_B,
        "Europe/Berlin",
        browserHour12(),
      ),
    );
    expect(
      await screen.findByRole("heading", { name: "You're booked in" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Join" })).toHaveAttribute(
      "href",
      "https://meet.example/x",
    );
    const download = screen.getByRole("link", { name: "Add to calendar" });
    expect(download).toHaveAttribute(
      "href",
      "/api/v1/public/interviews/iv-tok/invite.ics",
    );
    expect(download).toHaveAttribute("download");
    expect(screen.queryByText(/Google/)).not.toBeInTheDocument();
  });

  it("recovers when the slot was just taken at confirm time", async () => {
    mocked.book.mockRejectedValueOnce(new ApiError(409, "slot-taken"));
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: slotName("10:00 AM") }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm interview" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/just taken/i);
    // initial load + select re-check + post-conflict reload
    await waitFor(() => expect(mocked.get).toHaveBeenCalledTimes(3));
  });

  it("re-checks on select and greys a just-taken slot", async () => {
    mocked.get
      .mockResolvedValueOnce(
        withSlots(["2026-08-12T08:00:00Z", "2026-08-12T09:00:00Z"]),
      )
      .mockResolvedValueOnce(withSlots(["2026-08-12T09:00:00Z"]));
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: slotName("10:00 AM") }),
    ); // 08:00Z in Berlin (CEST)
    expect(await screen.findByText(/just taken/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /confirm interview/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps the booked state when a stale re-check GET resolves after booking succeeds", async () => {
    const staleGet = deferred<InterviewPublic>();
    mocked.get
      .mockResolvedValueOnce(interview()) // initial mount load
      .mockImplementationOnce(() => staleGet.promise); // re-check GET from selecting the slot - left pending
    mocked.book.mockResolvedValue(
      interview({
        status: "booked",
        scheduled_start: SLOT_A,
        location: "https://meet.example/x",
      }),
    );
    render(<InterviewBookingPage />);
    // clicking the slot fires the (still-pending) re-check GET, then confirm
    // races ahead of it and books successfully.
    await userEvent.click(
      await screen.findByRole("button", { name: slotName("10:00 AM") }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm interview" }),
    );
    expect(
      await screen.findByRole("heading", { name: "You're booked in" }),
    ).toBeInTheDocument();

    // the stale re-check GET - started before booking - resolves last, with
    // a pre-booking snapshot. It must not be allowed to revert the UI.
    await act(async () => {
      staleGet.resolve(interview());
      await staleGet.promise;
    });
    expect(
      screen.getByRole("heading", { name: "You're booked in" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /pick a time/i }),
    ).not.toBeInTheDocument();
  });

  it("disables the day strip while a booking write is in flight", async () => {
    const bookDeferred = deferred<InterviewPublic>();
    mocked.book.mockImplementationOnce(() => bookDeferred.promise);
    render(<InterviewBookingPage />);

    await userEvent.click(
      await screen.findByRole("button", { name: slotName("10:00 AM") }),
    ); // select SLOT_A
    const getCallsBeforeConfirm = mocked.get.mock.calls.length;
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm interview" }),
    ); // book() now in flight

    // While the book POST is in flight, day-tab and time-pill controls must
    // be disabled - a fresh selection here would bump requestSeq past this
    // write's, causing its own (about-to-land) response to be discarded.
    const otherTime = screen.getByRole("button", { name: slotName("2:00 PM") });
    const otherDay = screen.getByRole("tab", { name: /wed/i });
    expect(otherTime).toBeDisabled();
    expect(otherDay).toBeDisabled();
    await userEvent.click(otherTime);
    await userEvent.click(otherDay);
    expect(mocked.get).toHaveBeenCalledTimes(getCallsBeforeConfirm); // no new re-check GET fired
    expect(
      screen.getByRole("button", { name: slotName("10:00 AM") }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(otherDay).toHaveAttribute("aria-selected", "false"); // active day unchanged

    // the in-flight booking still lands normally once it resolves
    await act(async () => {
      bookDeferred.resolve(
        interview({
          status: "booked",
          scheduled_start: SLOT_A,
          location: "https://meet.example/x",
        }),
      );
      await bookDeferred.promise;
    });
    expect(
      await screen.findByRole("heading", { name: "You're booked in" }),
    ).toBeInTheDocument();
  });

  it("reschedules from the booked state", async () => {
    mocked.get.mockResolvedValue(
      interview({
        status: "booked",
        scheduled_start: SLOT_A,
        location: "https://meet.example/x",
      }),
    );
    mocked.reschedule.mockResolvedValue(
      interview({
        status: "booked",
        scheduled_start: SLOT_C,
        location: "https://meet.example/x",
      }),
    );
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Reschedule" }),
    );
    await userEvent.click(await screen.findByRole("tab", { name: /wed/i }));
    await userEvent.click(
      screen.getByRole("button", { name: slotName("11:30 AM") }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm new time" }),
    );
    await waitFor(() =>
      expect(mocked.reschedule).toHaveBeenCalledWith(
        "iv-tok",
        SLOT_C,
        "Europe/Berlin",
        browserHour12(),
      ),
    );
  });

  it("cancels only after the two-step confirm", async () => {
    mocked.get.mockResolvedValue(
      interview({ status: "booked", scheduled_start: SLOT_A }),
    );
    mocked.cancel.mockResolvedValue(
      interview({ status: "cancelled", cancelled_by: "candidate" }),
    );
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Cancel interview" }),
    );
    expect(mocked.cancel).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, cancel" }));
    await waitFor(() => expect(mocked.cancel).toHaveBeenCalledWith("iv-tok"));
    expect(
      await screen.findByRole("heading", {
        name: "You cancelled this interview",
      }),
    ).toBeInTheDocument();
  });

  it("the confirm is its own row with Keep it first and focused", async () => {
    mocked.get.mockResolvedValue(
      interview({ status: "booked", scheduled_start: SLOT_A }),
    );
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Cancel interview" }),
    );
    const group = screen.getByRole("group", { name: "Cancel this interview?" });
    expect(group).toHaveTextContent("Dana Kowalska will be told");
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Keep it",
      "Yes, cancel",
    ]);
    expect(buttons[0]).toHaveFocus();
    expect(
      screen.queryByRole("button", { name: "Cancel interview" }),
    ).toBeNull();
    for (const button of buttons)
      expect(button).toHaveClass("h-10", "pointer-coarse:min-h-11");
    await userEvent.click(buttons[0]);
    expect(
      screen.queryByRole("group", { name: "Cancel this interview?" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Cancel interview" }),
    ).toHaveClass("h-10", "pointer-coarse:min-h-11");
    expect(screen.getByRole("button", { name: "Reschedule" })).toHaveClass(
      "pointer-coarse:min-h-11",
    );
    expect(mocked.cancel).not.toHaveBeenCalled();
  });

  it("renders the cancelled state", async () => {
    mocked.get.mockResolvedValue(
      interview({ status: "cancelled", available_slots: [] }),
    );
    render(<InterviewBookingPage />);
    expect(
      await screen.findByRole("heading", {
        name: "This interview was cancelled",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/ACME Ganek will send you a fresh link/),
    ).toBeInTheDocument();
  });

  it("a team cancel keeps the fresh-link copy", async () => {
    mocked.get.mockResolvedValue(
      interview({
        status: "cancelled",
        cancelled_by: "team",
        available_slots: [],
      }),
    );
    render(<InterviewBookingPage />);
    expect(
      await screen.findByRole("heading", {
        name: "This interview was cancelled",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/You cancelled/)).toBeNull();
  });

  it("the candidate's own cancel says so and names who was told", async () => {
    mocked.get.mockResolvedValue(
      interview({
        status: "cancelled",
        cancelled_by: "candidate",
        available_slots: [],
      }),
    );
    render(<InterviewBookingPage />);
    expect(
      await screen.findByRole("heading", {
        name: "You cancelled this interview",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Dana Kowalska has been told. Remove it from your calendar if it's still there.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/fresh link/)).toBeNull();
  });

  it("renders the invalid state on 404", async () => {
    mocked.get.mockRejectedValue(new ApiError(404, "Interview not found"));
    render(<InterviewBookingPage />);
    expect(
      await screen.findByRole("heading", { name: /isn't valid anymore/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
  });

  it("offers fresh links from the invalid state, company-neutral", async () => {
    mocked.get.mockRejectedValue(new ApiError(404, "Interview not found"));
    const requestLinks = vi.mocked(publicApplications.requestLinks);
    requestLinks.mockResolvedValue({ status: "received" });
    const user = userEvent.setup();
    render(<InterviewBookingPage />);
    await screen.findByRole("heading", { name: /isn't valid anymore/ });
    expect(screen.queryByText(/hiring team/)).not.toBeInTheDocument();
    await user.type(
      screen.getByLabelText("Email you applied with"),
      "marta@example.com",
    );
    await user.click(
      screen.getByRole("button", { name: "Email me fresh links" }),
    );
    expect(requestLinks).toHaveBeenCalledWith("iv-tok", "marta@example.com");
    expect(await screen.findByRole("status")).toHaveTextContent(
      "If we have an application from that address, we've emailed your links.",
    );
  });

  it("says so plainly when the fresh-links request is rate limited", async () => {
    mocked.get.mockRejectedValue(new ApiError(404, "Interview not found"));
    vi.mocked(publicApplications.requestLinks).mockRejectedValue(
      new ApiError(429, "Too Many Requests"),
    );
    const user = userEvent.setup();
    render(<InterviewBookingPage />);
    await user.type(
      await screen.findByLabelText("Email you applied with"),
      "m@example.com",
    );
    await user.click(
      screen.getByRole("button", { name: "Email me fresh links" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many tries",
    );
  });

  it("no open times names the company and the interviewer, links status, promises no email", async () => {
    mocked.get.mockResolvedValue(
      interview({ available_slots: [], status_token: "st-tok" }),
    );
    render(<InterviewBookingPage />);
    const box = await screen.findByTestId("interview-no-slots");
    expect(box).toHaveTextContent(
      "Dana Kowalska has no open times right now. Reply to the email from ACME Ganek and they'll suggest a time.",
    );
    expect(box).not.toHaveTextContent(/we'll email you|check back/i);
    expect(
      screen.getByRole("link", { name: "See your application status" }),
    ).toHaveAttribute("href", "/application/st-tok");
  });

  it("no open times: its own heading, one card, no invite line and no meeting link", async () => {
    mocked.get.mockResolvedValue(
      interview({
        available_slots: [],
        status_token: "st-tok",
        location: "https://meet.example/x",
      }),
    );
    render(<InterviewBookingPage />);
    expect(
      await screen.findByRole("heading", { name: "No times open yet" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /Pick a time/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Confirming sends a calendar invite/),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/meet\.example/)).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("interview-video-call"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "See your application status" }),
    ).toHaveAttribute("href", "/application/st-tok");
    // the message is not a grey box nested inside the card
    const box = screen.getByTestId("interview-no-slots");
    expect(box.className).not.toMatch(/border|bg-/);
  });

  it("no open times without a known application shows no status link", async () => {
    mocked.get.mockResolvedValue(interview({ available_slots: [] }));
    render(<InterviewBookingPage />);
    await screen.findByTestId("interview-no-slots");
    expect(
      screen.queryByRole("link", { name: "See your application status" }),
    ).not.toBeInTheDocument();
  });

  it("shows the reschedule footer only once booked, at readable size", async () => {
    const { unmount } = render(<InterviewBookingPage />);
    await screen.findByRole("heading", { name: "Pick a time, Marta" });
    expect(screen.getByRole("main")).toHaveClass("candidate-focus");
    expect(
      screen.queryByText(/Reschedule or cancel from this page/),
    ).not.toBeInTheDocument();
    unmount();
    mocked.get.mockResolvedValue(
      interview({ status: "booked", scheduled_start: SLOT_A }),
    );
    render(<InterviewBookingPage />);
    await screen.findByRole("heading", { name: "You're booked in" });
    const footer = screen.getByText(/Reschedule or cancel from this page/);
    expect(footer).toHaveClass("text-13", "text-g500");
    expect(footer).not.toHaveClass("font-mono");
    expect(footer).toHaveTextContent(/until the interview starts/);
  });

  it("booked leads with the time card and shows the meeting link once", async () => {
    mocked.get.mockResolvedValue(
      interview({
        status: "booked",
        scheduled_start: SLOT_A,
        location: "https://meet.example/x",
      }),
    );
    render(<InterviewBookingPage />);
    const card = await screen.findByTestId("interview-time");
    // the first card on the page is the time, not the interviewer panel
    expect(document.querySelector(".card")).toBe(card);
    expect(card).toHaveTextContent("Tue, Jan 5");
    expect(card).toHaveTextContent("10:00 AM - 10:45 AM");
    expect(card).toHaveTextContent("Berlin, GMT+1");
    expect(card).toHaveTextContent("With Dana Kowalska · 45 minutes");
    expect(
      screen.getAllByRole("link", { name: /meet\.example|Join/ }),
    ).toHaveLength(1);
    expect(screen.queryByText(/your local time/)).not.toBeInTheDocument();
    // days ahead: the calendar file is the primary action, Join secondary
    expect(screen.getByRole("link", { name: "Add to calendar" })).toHaveClass(
      "bg-brand",
    );
    expect(screen.getByRole("link", { name: "Join" })).not.toHaveClass(
      "bg-brand",
    );
  });

  it("from 15 minutes before the start Join is the primary action", async () => {
    const soon = new Date(Date.now() + 10 * 60_000).toISOString();
    mocked.get.mockResolvedValue(
      interview({
        status: "booked",
        scheduled_start: soon,
        location: "https://meet.example/x",
      }),
    );
    render(<InterviewBookingPage />);
    expect(await screen.findByRole("link", { name: "Join" })).toHaveClass(
      "bg-brand",
    );
    expect(
      screen.getByRole("link", { name: "Add to calendar" }),
    ).not.toHaveClass("bg-brand");
    expect(
      screen.getByRole("button", { name: "Reschedule" }),
    ).toBeInTheDocument();
  });

  it("a started interview says Happening now and offers only the join link", async () => {
    mocked.get.mockResolvedValue(
      interview({
        status: "booked",
        scheduled_start: new Date(Date.now() - 5 * 60_000).toISOString(),
        location: "https://meet.example/x",
        started: true,
      }),
    );
    render(<InterviewBookingPage />);
    expect(
      await screen.findByRole("heading", { name: "Happening now" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Join" })).toHaveAttribute(
      "href",
      "https://meet.example/x",
    );
    expect(
      screen.queryByRole("button", { name: "Reschedule" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel interview" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Add to calendar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Reschedule or cancel from this page/),
    ).not.toBeInTheDocument();
  });

  it("Cancel interview focuses Keep it, and a done cancel focuses the cancelled heading", async () => {
    mocked.get.mockResolvedValue(
      interview({ status: "booked", scheduled_start: SLOT_A }),
    );
    mocked.cancel.mockResolvedValue(
      interview({
        status: "cancelled",
        available_slots: [],
        status_token: "st-tok",
      }),
    );
    const user = userEvent.setup();
    render(<InterviewBookingPage />);
    await user.click(
      await screen.findByRole("button", { name: "Cancel interview" }),
    );
    expect(screen.getByRole("button", { name: "Keep it" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Yes, cancel" }));
    const heading = await screen.findByRole("heading", {
      name: "This interview was cancelled",
    });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("the cancelled state links to the application status", async () => {
    mocked.get.mockResolvedValue(
      interview({
        status: "cancelled",
        available_slots: [],
        status_token: "st-tok",
      }),
    );
    render(<InterviewBookingPage />);
    expect(
      await screen.findByRole("link", { name: "See your application status" }),
    ).toHaveAttribute("href", "/application/st-tok");
  });

  it("the invalid card sits in the shared top-aligned frame", async () => {
    mocked.get.mockRejectedValue(new ApiError(404, "Interview not found"));
    render(<InterviewBookingPage />);
    const card = await screen.findByTestId("interview-invalid");
    const body = screen.getByTestId("interview-body");
    expect(body).toContainElement(card);
    expect(body.className).toContain("max-w-[760px]");
    expect(body.parentElement?.className).not.toContain("items-center");
  });

  it("colours the initials with the foreground", async () => {
    mocked.get.mockResolvedValue(
      interview({ location: "https://meet.example/x" }),
    );
    render(<InterviewBookingPage />);
    await screen.findByTestId("interview-video-call");
    // brand text on the brand tint was 4.23:1 in dark; see the contrast suite
    expect(screen.getByText("DK")).toHaveClass("text-foreground");
    expect(screen.getByText("DK")).not.toHaveClass("text-brand-text");
  });

  it("the active day chip shows its count at full strength, separated by weight", async () => {
    render(<InterviewBookingPage />);
    const tueTab = await screen.findByRole("tab", { name: /tue.*2/i });
    const counts = screen.getAllByTestId("interview-day-count");
    const active = counts.find((el) => tueTab.contains(el))!;
    const idle = counts.find((el) => !tueTab.contains(el))!;
    expect(active.className).not.toMatch(/opacity/);
    expect(active).toHaveClass("font-normal");
    expect(tueTab.querySelector("span")).toHaveClass("font-semibold");
    expect(tueTab.innerHTML).not.toMatch(/opacity-/);
    // inactive chips sit on the surface, where the dimmed count still reads
    expect(idle).toHaveClass("opacity-70");
  });
});

describe("InterviewBookingPage loading and errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(interview());
  });

  it("the skeleton uses the loaded page's frame, so nothing jumps on load", async () => {
    const pending = deferred<InterviewPublic>();
    mocked.get.mockImplementationOnce(() => pending.promise);
    render(<InterviewBookingPage />);
    expect(screen.getByLabelText("Loading your interview")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    const body = screen.getByTestId("interview-body");
    const bodyClass = body.className;
    const frameClass = body.parentElement?.className;

    await act(async () => pending.resolve(interview()));
    await screen.findByRole("heading", { name: "Pick a time, Marta" });
    // same nodes, same 760px top-aligned column: only the content filled in
    expect(screen.getByTestId("interview-body")).toBe(body);
    expect(body.className).toBe(bodyClass);
    expect(body.parentElement?.className).toBe(frameClass);
    expect(body.className).toContain("max-w-[760px]");
    expect(frameClass).not.toContain("items-center");
  });

  it("a 500 shows the calm error block with Retry, and Retry refetches", async () => {
    mocked.get.mockRejectedValueOnce(
      new ApiError(500, "Internal Server Error"),
    );
    render(<InterviewBookingPage />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "We couldn't load your interview right now.",
    );
    expect(screen.queryByText(/Internal Server Error/)).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole("heading", { name: "Pick a time, Marta" }),
    ).toBeInTheDocument();
    expect(mocked.get).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("already-booked reloads into the booked state and says so", async () => {
    mocked.book.mockRejectedValueOnce(new ApiError(409, "already-booked"));
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: slotName("10:00 AM") }),
    );
    mocked.get.mockResolvedValue(
      interview({ status: "booked", scheduled_start: SLOT_B }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm interview" }),
    );
    expect(
      await screen.findByRole("heading", { name: "You're booked in" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "You already booked this interview.",
    );
    expect(screen.queryByText("already-booked")).toBeNull();
  });

  it("not-booked on reschedule reloads the latest state", async () => {
    mocked.get.mockResolvedValue(
      interview({ status: "booked", scheduled_start: SLOT_A }),
    );
    mocked.reschedule.mockRejectedValueOnce(new ApiError(409, "not-booked"));
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Reschedule" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: slotName("2:00 PM") }),
    );
    mocked.get.mockResolvedValue(
      interview({ status: "cancelled", available_slots: [] }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm new time" }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "This interview was cancelled",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("not-booked")).toBeNull();
  });

  it("a failed cancel shows plain copy next to the control", async () => {
    mocked.get.mockResolvedValue(
      interview({ status: "booked", scheduled_start: SLOT_A }),
    );
    mocked.cancel.mockRejectedValueOnce(
      new ApiError(500, "Internal Server Error"),
    );
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Cancel interview" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Yes, cancel" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't cancel just now. Try again in a moment.",
    );
    expect(screen.queryByText(/Internal Server Error/)).toBeNull();
  });
});

describe("past interview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const PAST = "2026-12-07T09:00:00+00:00"; // Mon 10:00 Berlin

  it("renders the past state without reschedule, cancel or meeting link", async () => {
    mocked.get.mockResolvedValue(
      interview({
        status: "booked",
        completed: true,
        scheduled_start: PAST,
        available_slots: [],
        location: "https://meet.example.com/abc",
        status_token: "st-tok",
      }),
    );
    render(<InterviewBookingPage />);
    expect(
      await screen.findByRole("heading", {
        name: /^Your interview took place on Mon, Dec 7(, 2026)?$/,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "See your application status" }),
    ).toHaveAttribute("href", "/application/st-tok");
    expect(
      screen.queryByRole("button", { name: "Reschedule" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel interview" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Open link" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/meet\.example\.com/)).not.toBeInTheDocument();
    expect(screen.queryByText("You're booked in")).not.toBeInTheDocument();
    // no promise the tool cannot keep: the status page is where news shows
    expect(
      screen.getByText(
        "Your application status page shows any update from ACME Ganek.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/will be in touch/)).not.toBeInTheDocument();
  });

  it("a cancel that hits an already-happened interview reloads into the past state", async () => {
    const user = userEvent.setup();
    mocked.get.mockResolvedValueOnce(
      interview({
        status: "booked",
        scheduled_start: SLOT_A,
        available_slots: [],
      }),
    );
    render(<InterviewBookingPage />);
    await user.click(
      await screen.findByRole("button", { name: "Cancel interview" }),
    );
    mocked.cancel.mockRejectedValueOnce(new ApiError(409, "already-happened"));
    mocked.get.mockResolvedValueOnce(
      interview({
        status: "booked",
        completed: true,
        scheduled_start: SLOT_A,
        available_slots: [],
        status_token: "st-tok",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Yes, cancel" }));
    expect(
      await screen.findByRole("heading", {
        name: /^Your interview took place on Tue, Jan 5(, 2027)?$/,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("InterviewBookingPage company identity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.title = "Ganek";
  });

  it("shows the company logo when the branding page has one", async () => {
    mocked.get.mockResolvedValue(
      interview({ logo_url: "https://cdn.example/acme.png" }),
    );
    render(<InterviewBookingPage />);
    const logo = await screen.findByTestId("company-logo");
    expect(logo).toHaveAttribute("src", "https://cdn.example/acme.png");
    expect(screen.queryByTestId("company-letter")).not.toBeInTheDocument();
  });

  it("falls back to the letter tile without a logo", async () => {
    mocked.get.mockResolvedValue(interview());
    render(<InterviewBookingPage />);
    expect(await screen.findByTestId("company-letter")).toHaveTextContent("A");
    expect(screen.queryByTestId("company-logo")).not.toBeInTheDocument();
  });

  // the notice URL is server-resolved and mode-aware: /c/<slug>/privacy on a
  // multi-company instance, /privacy on a single-company one
  it.each([
    ["multi", "https://ganek.test/c/acme/privacy"],
    ["single", "https://careers.acme.test/privacy"],
  ])(
    "links the privacy notice in every state (%s mode)",
    async (_mode, href) => {
      const states: Partial<InterviewPublic>[] = [
        { status: "pending" },
        { status: "booked", scheduled_start: SLOT_A },
        {
          status: "booked",
          scheduled_start: SLOT_A,
          completed: true,
          available_slots: [],
        },
        { status: "cancelled", available_slots: [] },
      ];
      for (const state of states) {
        mocked.get.mockResolvedValue(
          interview({ ...state, privacy_url: href }),
        );
        const view = render(<InterviewBookingPage />);
        expect(
          await screen.findByRole("link", {
            name: "How ACME Ganek handles your data",
          }),
        ).toHaveAttribute("href", href);
        view.unmount();
      }
    },
  );

  it("shows no privacy line on an invalid link, where the company is unknown", async () => {
    mocked.get.mockRejectedValue(new ApiError(404, "Interview not found"));
    render(<InterviewBookingPage />);
    await screen.findByTestId("interview-invalid");
    expect(
      screen.queryByRole("link", { name: /handles your data/ }),
    ).toBeNull();
  });

  it("names the tab Interview link when the company is unknown", async () => {
    mocked.get.mockRejectedValue(new ApiError(404, "Interview not found"));
    render(<InterviewBookingPage />);
    await screen.findByTestId("interview-invalid");
    await waitFor(() => expect(document.title).toBe("Interview link"));
  });

  it("names the company in the tab title", async () => {
    mocked.get.mockResolvedValue(interview());
    render(<InterviewBookingPage />);
    await waitFor(() =>
      expect(document.title).toBe("Interview with ACME Ganek"),
    );
  });

  it("passes the branding page's corner radius to the frame", async () => {
    mocked.get.mockResolvedValue(interview({ brand_radius: "round" }));
    render(<InterviewBookingPage />);
    await screen.findByTestId("company-letter");
    const frame = screen.getByTestId("interview-body")
      .parentElement as HTMLElement;
    expect(frame.style.getPropertyValue("--radius-lg")).toBe("18px");
  });

  it("gives a one-word interviewer name one initial", async () => {
    mocked.get.mockResolvedValue(interview({ interviewer_display: "Erika" }));
    render(<InterviewBookingPage />);
    expect(await screen.findByText("E")).toHaveClass("text-foreground");
    expect(screen.queryByText("ER")).not.toBeInTheDocument();
  });
});
