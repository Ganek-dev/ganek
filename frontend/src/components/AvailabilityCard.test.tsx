import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import { AvailabilityCard } from "./AvailabilityCard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({
  api: { availability: { get: vi.fn(), set: vi.fn() } },
}));
const mocked = vi.mocked(api.availability);

const DEFAULTS = {
  timezone: "",
  is_default: true,
  location: "",
  days: Object.fromEntries(
    ["mon", "tue", "wed", "thu", "fri"].map((d) => [d, { start: "09:00", end: "17:00" }]),
  ),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocked.get.mockResolvedValue(DEFAULTS);
});

describe("AvailabilityCard", () => {
  it("renders seven day rows with weekend toggled off by default", async () => {
    render(<AvailabilityCard />);
    expect(await screen.findByText(/using default hours/i)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /monday/i })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /saturday/i })).not.toBeChecked();
  });

  it("saves the edited schedule with the browser timezone", async () => {
    mocked.set.mockResolvedValue({ ...DEFAULTS, is_default: false, timezone: "UTC" });
    render(<AvailabilityCard />);
    await screen.findByText(/using default hours/i);
    await userEvent.click(screen.getByRole("checkbox", { name: /friday/i })); // off
    await userEvent.click(screen.getByRole("button", { name: /save availability/i }));
    await waitFor(() => expect(mocked.set).toHaveBeenCalledTimes(1));
    const body = mocked.set.mock.calls[0][0];
    expect(body.days.fri).toBeUndefined();
    expect(body.days.mon).toEqual({ start: "09:00", end: "17:00" });
    expect(body.timezone).toBeTruthy(); // Intl zone of the test env
  });

  it("disables Save and warns when an enabled day's start is not before its end", async () => {
    render(<AvailabilityCard />);
    await screen.findByText(/using default hours/i);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /monday start/i }), "17:00");
    expect(await screen.findByText(/start must be before end/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save availability/i })).toBeDisabled();
    expect(mocked.set).not.toHaveBeenCalled();
  });
});

describe("AvailabilityCard time zone", () => {
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // a stored zone that is never the test machine's own
  const savedZone =
    browserZone === "Pacific/Chatham" ? "Pacific/Marquesas" : "Pacific/Chatham";

  it("keeps the saved zone on Save and says the browser is elsewhere", async () => {
    mocked.get.mockResolvedValue({
      ...DEFAULTS,
      is_default: false,
      timezone: savedZone,
    });
    mocked.set.mockResolvedValue({
      ...DEFAULTS,
      is_default: false,
      timezone: savedZone,
    });
    render(<AvailabilityCard />);
    expect(
      await screen.findByText(
        `Your hours are in ${savedZone}. You are in ${browserZone} now.`,
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /friday/i }));
    await userEvent.click(
      screen.getByRole("button", { name: /save availability/i }),
    );
    await waitFor(() => expect(mocked.set).toHaveBeenCalledTimes(1));
    expect(mocked.set.mock.calls[0][0].timezone).toBe(savedZone);
  });

  it("saves the browser zone only after Use is chosen, and Keep undoes it", async () => {
    mocked.get.mockResolvedValue({
      ...DEFAULTS,
      is_default: false,
      timezone: savedZone,
    });
    mocked.set.mockResolvedValue({
      ...DEFAULTS,
      is_default: false,
      timezone: browserZone,
    });
    render(<AvailabilityCard />);
    await userEvent.click(
      await screen.findByRole("button", { name: `Use ${browserZone}` }),
    );
    expect(
      screen.getByText(`Saving moves your hours to ${browserZone}.`),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: `Keep ${savedZone}` }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: `Use ${browserZone}` }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: /save availability/i }),
    );
    await waitFor(() => expect(mocked.set).toHaveBeenCalledTimes(1));
    expect(mocked.set.mock.calls[0][0].timezone).toBe(browserZone);
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(screen.queryByText(/You are in/)).not.toBeInTheDocument();
  });

  it("shows no notice when the saved zone is the browser's", async () => {
    mocked.get.mockResolvedValue({
      ...DEFAULTS,
      is_default: false,
      timezone: browserZone,
    });
    render(<AvailabilityCard />);
    await screen.findByRole("button", { name: /save availability/i });
    expect(screen.queryByText(/You are in/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Use / }),
    ).not.toBeInTheDocument();
  });
});

describe("AvailabilityCard editing aids", () => {
  it("announces an invalid window and ties it to Save", async () => {
    render(<AvailabilityCard />);
    await screen.findByText(/using default hours/i);
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: /monday start/i }),
      "17:00",
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/start must be before end/i);
    expect(
      screen.getByRole("button", { name: /save availability/i }),
    ).toHaveAttribute("aria-describedby", alert.id);
  });

  it("applies the first checked day's hours to every checked day", async () => {
    mocked.set.mockResolvedValue({
      ...DEFAULTS,
      is_default: false,
      timezone: "UTC",
    });
    render(<AvailabilityCard />);
    await screen.findByText(/using default hours/i);
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: /monday start/i }),
      "08:00",
    );
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: /monday end/i }),
      "16:00",
    );
    await userEvent.click(
      screen.getByRole("button", {
        name: "Apply Monday hours to all checked days",
      }),
    );
    expect(screen.getByRole("combobox", { name: /friday start/i })).toHaveValue(
      "08:00",
    );
    expect(screen.getByRole("combobox", { name: /friday end/i })).toHaveValue(
      "16:00",
    );
    expect(
      screen.getByRole("combobox", { name: /saturday start/i }),
    ).toBeDisabled();
    await userEvent.click(
      screen.getByRole("button", { name: /save availability/i }),
    );
    await waitFor(() => expect(mocked.set).toHaveBeenCalledTimes(1));
    const body = mocked.set.mock.calls[0][0];
    expect(body.days.wed).toEqual({ start: "08:00", end: "16:00" });
    expect(body.days.sat).toBeUndefined();
  });

  it("warns before leaving with unsaved edits, not after Save", async () => {
    mocked.set.mockResolvedValue({
      ...DEFAULTS,
      is_default: false,
      timezone: "UTC",
    });
    render(<AvailabilityCard />);
    await screen.findByText(/using default hours/i);
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    await userEvent.click(screen.getByRole("checkbox", { name: /friday/i }));
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
    mocked.set.mockResolvedValue({
      ...DEFAULTS,
      is_default: false,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      days: {
        mon: { start: "09:00", end: "17:00" },
        tue: { start: "09:00", end: "17:00" },
        wed: { start: "09:00", end: "17:00" },
        thu: { start: "09:00", end: "17:00" },
      },
    });
    await userEvent.click(
      screen.getByRole("button", { name: /save availability/i }),
    );
    await screen.findByText("Saved.");
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});

describe("AvailabilityCard location", () => {
  it("saves the default location with the week", async () => {
    mocked.set.mockResolvedValue({ ...DEFAULTS, is_default: false, timezone: "UTC" });
    render(<AvailabilityCard />);
    const where = await screen.findByLabelText("Where your interviews happen");
    await userEvent.type(where, "https://teams.example/room-2");
    await userEvent.click(screen.getByRole("button", { name: "Save availability" }));
    await waitFor(() => expect(mocked.set).toHaveBeenCalledTimes(1));
    expect(mocked.set.mock.calls[0][0]).toMatchObject({ location: "https://teams.example/room-2" });
  });

  it("shows the saved location", async () => {
    mocked.get.mockResolvedValue({ ...DEFAULTS, location: "Room 2" });
    render(<AvailabilityCard />);
    expect(await screen.findByLabelText("Where your interviews happen")).toHaveValue("Room 2");
  });
});

describe("AvailabilityCard in German", () => {
  beforeEach(() => window.localStorage.setItem("ganek.admin.locale", "de"));
  afterEach(() => window.localStorage.clear());

  it("renders the week, the location and the save in German", async () => {
    mocked.set.mockResolvedValue({ ...DEFAULTS, is_default: false, timezone: "UTC" });
    render(
      <LocaleProvider>
        <AvailabilityCard />
      </LocaleProvider>,
    );
    expect(await screen.findByText("Standardzeiten: Mo-Fr 9:00-17:00.")).toBeInTheDocument();
    expect(screen.getByText("Verfügbarkeit für Interviews")).toBeInTheDocument();
    expect(screen.getByText(/Ihre Zeitzone/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Montag" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Sonntag" })).not.toBeChecked();
    expect(screen.getByText("Mo")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Freitag Ende" })).toHaveValue("17:00");
    expect(screen.getByLabelText("Wo Ihre Interviews stattfinden")).toHaveAttribute(
      "placeholder",
      "Ein Teams- oder Zoom-Link oder ein Raum",
    );
    await userEvent.click(screen.getByRole("button", { name: "Verfügbarkeit speichern" }));
    expect(await screen.findByText("Gespeichert.")).toBeInTheDocument();
  });

  it("names the invalid day in German", async () => {
    render(
      <LocaleProvider>
        <AvailabilityCard />
      </LocaleProvider>,
    );
    await screen.findByText("Standardzeiten: Mo-Fr 9:00-17:00.");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Dienstag Beginn" }), "18:00");
    expect(
      await screen.findByText("Dienstag: Der Beginn muss vor dem Ende liegen."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Verfügbarkeit speichern" })).toBeDisabled();
  });

  it("falls back to the German load error", async () => {
    mocked.get.mockRejectedValue("offline");
    render(
      <LocaleProvider>
        <AvailabilityCard />
      </LocaleProvider>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Verfügbarkeit konnte nicht geladen werden",
    );
  });
});
