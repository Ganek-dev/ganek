// A candidate in New York booking a Berlin interviewer: the page must read in
// the candidate's own clock (AM/PM under en-US), name both zones and send the
// browser zone with the booking. TZ is pinned before any import runs.
process.env.TZ = "America/New_York";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { publicInterviews, type InterviewPublic } from "@/lib/api";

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
  };
});

const mocked = vi.mocked(publicInterviews);

// Berlin 09:00 and 15:00 in January = 03:00 and 09:00 in New York (EST)
const EARLY = "2027-01-05T08:00:00+00:00";
const LATER = "2027-01-05T14:00:00+00:00";
// 23:00 Berlin = 17:00 New York: an evening slot for the candidate
const EVENING = "2027-01-05T22:00:00+00:00";

function interview(overrides: Partial<InterviewPublic> = {}): InterviewPublic {
  return {
    company_name: "ACME Ganek",
    brand_primary: "#3b82f6",
    logo_url: null,
    job_title: "Backend Engineer",
    candidate_first_name: "Marta",
    title: "Hiring manager interview",
    description: "",
    duration_minutes: 45,
    timezone: "Europe/Berlin",
    status: "pending",
    interviewer_display: "Erika Mustermann",
    available_slots: [EARLY, LATER, EVENING],
    scheduled_start: null,
    location: "",
    completed: false,
    status_token: null,
    ...overrides,
  };
}

describe("interview page for a candidate abroad", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(interview());
  });

  it("shows AM/PM pills in the candidate's clock, grouped by part of day", async () => {
    render(<InterviewBookingPage />);
    const morning = await screen.findByRole("group", { name: "Morning" });
    expect(morning).toHaveTextContent("9:00 AM");
    expect(morning).not.toHaveTextContent("3:00 AM");
    expect(screen.getByRole("group", { name: "Evening" })).toHaveTextContent(
      "5:00 PM",
    );
    expect(
      screen.queryByRole("group", { name: "Afternoon" }),
    ).not.toBeInTheDocument();
  });

  it("sets a 03:00 slot apart under a muted Early group", async () => {
    render(<InterviewBookingPage />);
    const early = await screen.findByRole("group", { name: "Early" });
    expect(early).toHaveTextContent("3:00 AM");
    expect(early).toHaveAttribute("data-night", "true");
    // grouping only: the night slot is still offered and bookable
    expect(screen.getByRole("button", { name: /, 3:00 AM to / })).toBeEnabled();
    expect(
      screen.queryByRole("group", { name: "Late" }),
    ).not.toBeInTheDocument();
  });

  it("names New York and Berlin's offset in one plain line", async () => {
    render(<InterviewBookingPage />);
    const note = await screen.findByTestId("zone-note");
    expect(note).toHaveTextContent("Times in your time zone (New York, EST)");
    expect(note).toHaveTextContent("Erika is in Berlin (6h ahead)");
    expect(note).not.toHaveTextContent("America/New_York");
  });

  it("sends the browser zone with the booking", async () => {
    mocked.book.mockResolvedValue(
      interview({ status: "booked", scheduled_start: LATER }),
    );
    render(<InterviewBookingPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: /, 9:00 AM to / }),
    );
    expect(screen.getByText(/9:00 AM - 9:45 AM/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm interview" }),
    );
    await waitFor(() =>
      expect(mocked.book).toHaveBeenCalledWith(
        "iv-tok",
        LATER,
        "America/New_York",
        true,
      ),
    );
    await screen.findByRole("heading", { name: "You're booked in" });
    // the booked card reads 9:00 AM New York, with the same zone name as the note
    const card = screen.getByTestId("interview-time");
    expect(card).toHaveTextContent("9:00 AM - 9:45 AM");
    expect(card).toHaveTextContent("New York, EST");
  });

  it("repeats the interviewer's zone gap on the booked card", async () => {
    mocked.get.mockResolvedValue(
      interview({ status: "booked", scheduled_start: LATER }),
    );
    render(<InterviewBookingPage />);
    const gap = await screen.findByTestId("booked-zone-gap");
    expect(gap).toHaveTextContent("Erika is in Berlin (6h ahead)");
  });

  it("shows the year for a booking in another year", async () => {
    const nextYear = new Date().getFullYear() + 1;
    const start = `${nextYear}-01-05T14:00:00+00:00`;
    mocked.get.mockResolvedValue(
      interview({ status: "booked", scheduled_start: start }),
    );
    render(<InterviewBookingPage />);
    const card = await screen.findByTestId("interview-time");
    expect(card).toHaveTextContent(`Jan 5, ${nextYear}`);
  });
});
