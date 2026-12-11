import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { companyApi, type CompanyAdmin } from "@/lib/api";

import HiringSettingsPage from "./page";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/hiring",
  useRouter: () => ({ push }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    companyApi: { get: vi.fn(), updateBranding: vi.fn(), updateSettings: vi.fn() },
  };
});

const mocked = vi.mocked(companyApi);

function card(name: string) {
  return within(screen.getByRole("region", { name }));
}

function makeCompany(settings: CompanyAdmin["settings"] = {}): CompanyAdmin {
  return {
    screening_questions: [],
    slug: "acmelabs",
    mode: "single" as const,
    smtp_configured: true,
    name: "Acme Labs",
    description: "",
    logo_url: null,
    website: null,
    socials: {},
    theme: {},
    settings,
  };
}

describe("HiringSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(makeCompany());
    mocked.updateSettings.mockResolvedValue(makeCompany({ quiz_expired_reissue: "auto" }));
  });

  it("confirms saves on the shared save row, one per card", async () => {
    render(<HiringSettingsPage />);
    await screen.findByRole("radio", { name: /Ask the team first/ });
    expect(screen.getAllByTestId("save-status").length).toBeGreaterThan(1);
  });

  it("defaults to manual when no setting is stored", async () => {
    render(<HiringSettingsPage />);
    expect(await screen.findByRole("radio", { name: /Ask the team first/ })).toBeChecked();
  });

  it("hydrates a stored auto setting", async () => {
    mocked.get.mockResolvedValue(makeCompany({ quiz_expired_reissue: "auto" }));
    render(<HiringSettingsPage />);
    expect(await screen.findByRole("radio", { name: /Re-issue automatically/ })).toBeChecked();
  });

  it("picks without saving, then saves auto, and manual as null (reset to default)", async () => {
    render(<HiringSettingsPage />);
    await screen.findByRole("radio", { name: /Ask the team first/, checked: true });
    await userEvent.click(screen.getByRole("radio", { name: /Re-issue automatically/ }));
    expect(mocked.updateSettings).not.toHaveBeenCalled();
    const links = card("Expired assessment links");
    expect(links.getByText("Unsaved changes")).toBeInTheDocument();
    await userEvent.click(links.getByRole("button", { name: "Save link re-issue" }));
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({ quiz_expired_reissue: "auto" }),
    );
    expect(await links.findByRole("status")).toHaveTextContent("Saved");
    expect(links.getByRole("button", { name: "Save link re-issue" })).toBeDisabled();
    await userEvent.click(screen.getByRole("radio", { name: /Ask the team first/ }));
    await userEvent.click(links.getByRole("button", { name: "Save link re-issue" }));
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({ quiz_expired_reissue: null }),
    );
  });

  it("keeps the pick and shows the error in its card when saving fails", async () => {
    mocked.updateSettings.mockRejectedValue(new Error("boom"));
    render(<HiringSettingsPage />);
    await screen.findByRole("radio", { name: /Ask the team first/, checked: true });
    await userEvent.click(screen.getByRole("radio", { name: /Re-issue automatically/ }));
    const links = card("Expired assessment links");
    await userEvent.click(links.getByRole("button", { name: "Save link re-issue" }));
    expect(await links.findByRole("alert")).toHaveTextContent("boom");
    expect(screen.getByRole("radio", { name: /Re-issue automatically/ })).toBeChecked();
    expect(links.getByText("Unsaved changes")).toBeInTheDocument();
  });

  it("Discard puts the stored choice back", async () => {
    render(<HiringSettingsPage />);
    await screen.findByRole("radio", { name: /Ask the team first/, checked: true });
    await userEvent.click(screen.getByRole("radio", { name: /Re-issue automatically/ }));
    const links = card("Expired assessment links");
    await userEvent.click(links.getByRole("button", { name: "Discard link re-issue changes" }));
    expect(screen.getByRole("radio", { name: /Ask the team first/ })).toBeChecked();
    expect(links.queryByText("Unsaved changes")).not.toBeInTheDocument();
  });

  it("moves the re-issue pick with the arrow keys from one tab stop", async () => {
    const user = userEvent.setup();
    render(<HiringSettingsPage />);
    const manual = await screen.findByRole("radio", { name: /Ask the team first/, checked: true });
    const auto = screen.getByRole("radio", { name: /Re-issue automatically/ });
    // native radios sharing one name: the browser keeps only the checked one
    // in the Tab order
    expect(manual).toHaveAttribute("type", "radio");
    expect(auto.getAttribute("name")).toBe(manual.getAttribute("name"));
    manual.focus();
    await user.keyboard("{ArrowDown}");
    expect(auto).toBeChecked();
    expect(auto).toHaveFocus();
    expect(card("Expired assessment links").getByText("Unsaved changes")).toBeInTheDocument();
    await user.keyboard("{ArrowUp}");
    expect(manual).toBeChecked();
  });

  it("heads every card with one h2 card title", async () => {
    render(<HiringSettingsPage />);
    await screen.findByRole("radio", { name: /Ask the team first/, checked: true });
    const titles = screen.getAllByRole("heading", { level: 2 });
    expect(titles.length).toBeGreaterThanOrEqual(5);
    for (const heading of titles) expect(heading).toHaveClass("card-title");
    for (const region of screen.getAllByRole("region")) {
      expect(within(region).getAllByRole("heading", { level: 2 })).toHaveLength(1);
    }
  });

  it("says the re-issue choice applies to every job", async () => {
    render(<HiringSettingsPage />);
    expect(await screen.findByRole("radiogroup")).toHaveAccessibleDescription(
      "Applies to every job from the next expired link.",
    );
  });

  it("renders both options while loading, so the card keeps its height", () => {
    mocked.get.mockReturnValue(new Promise(() => {}));
    render(<HiringSettingsPage />);
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    for (const radio of radios) expect(radio).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save default scorecard" })).toBeDisabled();
  });
});

describe("HiringSettingsPage default screening questions", () => {
  const PERMIT = {
    id: "sq_0000aa01",
    type: "yes_no" as const,
    prompt: "Can you work in Germany?",
    options: null,
    preferred: "yes",
    required: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue({ ...makeCompany(), screening_questions: [PERMIT] });
    mocked.updateSettings.mockResolvedValue({ ...makeCompany(), screening_questions: [] });
  });

  it("loads the company set into the editor and explains the copy rule", async () => {
    render(<HiringSettingsPage />);
    expect(await screen.findByLabelText("Prompt")).toHaveValue("Can you work in Germany?");
    expect(
      screen.getByText("New jobs start with these. Existing jobs keep their own list."),
    ).toBeInTheDocument();
  });

  it("saves the edited set as the whole list", async () => {
    render(<HiringSettingsPage />);
    await screen.findByLabelText("Prompt");
    const questions = card("Default screening questions");
    expect(questions.getByRole("button", { name: "Save default questions" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
    expect(questions.getByText("Unsaved changes")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save default questions" }));
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({ screening_questions: [] }),
    );
    expect(await questions.findByRole("status")).toHaveTextContent("Saved");
    expect(questions.queryByText("Unsaved changes")).not.toBeInTheDocument();
  });

  it("Discard restores the stored list", async () => {
    render(<HiringSettingsPage />);
    await screen.findByLabelText("Prompt");
    await userEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
    expect(screen.queryByLabelText("Prompt")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Discard default questions changes" }),
    );
    expect(screen.getByLabelText("Prompt")).toHaveValue("Can you work in Germany?");
    expect(screen.getByRole("button", { name: "Save default questions" })).toBeDisabled();
  });

  it("does not send a set the server would refuse", async () => {
    render(<HiringSettingsPage />);
    const prompt = await screen.findByLabelText("Prompt");
    await userEvent.clear(prompt);
    await userEvent.click(screen.getByRole("button", { name: "Save default questions" }));
    expect(mocked.updateSettings).not.toHaveBeenCalled();
    // said once, at the field, and focus goes there
    expect(card("Default screening questions").getAllByRole("alert").map((el) => el.textContent)).toEqual([
      "Add a prompt",
    ]);
    expect(screen.getByLabelText("Prompt")).toHaveFocus();
  });
});

describe("HiringSettingsPage default scorecard", () => {
  const CRIT = { id: "aaaaaaaa", label: "Problem solving", hint: "" };

  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue({ ...makeCompany(), scorecard_template: [CRIT] });
    mocked.updateSettings.mockResolvedValue({ ...makeCompany(), scorecard_template: [CRIT] });
  });

  it("loads the company template and saves the whole list with ids intact", async () => {
    render(<HiringSettingsPage />);
    expect(await screen.findByLabelText("Criterion label")).toHaveValue("Problem solving");
    await userEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    await userEvent.type(screen.getAllByLabelText("Criterion label")[1]!, "Design");
    await userEvent.click(screen.getByRole("button", { name: "Save default scorecard" }));
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({
        scorecard_template: [CRIT, { id: "", label: "Design", hint: "" }],
      }),
    );
    expect(await card("Default scorecard").findByRole("status")).toHaveTextContent("Saved");
  });

  it("asks before leaving the page with an unsaved card", async () => {
    render(
      <>
        <a href="/admin/branding">Branding</a>
        <HiringSettingsPage />
      </>,
    );
    await screen.findByLabelText("Criterion label");
    await userEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    await userEvent.click(screen.getByRole("link", { name: "Branding" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Leave without saving?");
    await userEvent.click(screen.getByRole("button", { name: "Leave without saving" }));
    expect(push).toHaveBeenCalledWith("/admin/branding");
  });

  it("lets a clean page go without asking", async () => {
    render(
      <>
        <a href="/admin/branding">Branding</a>
        <HiringSettingsPage />
      </>,
    );
    await screen.findByLabelText("Criterion label");
    const reached = vi.fn((event: MouseEvent) => event.preventDefault());
    document.addEventListener("click", reached);
    await userEvent.click(screen.getByRole("link", { name: "Branding" }));
    document.removeEventListener("click", reached);
    expect(reached).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("explains the copy rule and shows the empty hint", async () => {
    mocked.get.mockResolvedValue({ ...makeCompany(), scorecard_template: [] });
    render(<HiringSettingsPage />);
    expect(await screen.findByText("No criteria yet.")).toBeInTheDocument();
  });
});

describe("HiringSettingsPage blank scorecard label", () => {
  it("blocks the save until the label is filled in", async () => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue({ ...makeCompany(), scorecard_template: [] });
    mocked.updateSettings.mockResolvedValue({ ...makeCompany(), scorecard_template: [] });
    render(<HiringSettingsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Add criterion" }));
    await userEvent.click(screen.getByRole("button", { name: "Save default scorecard" }));
    expect(mocked.updateSettings).not.toHaveBeenCalled();
    expect(screen.getByText("Label is required")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Criterion label"), "Design");
    await userEvent.click(screen.getByRole("button", { name: "Save default scorecard" }));
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({
        scorecard_template: [{ id: "", label: "Design", hint: "" }],
      }),
    );
  });
});

describe("HiringSettingsPage pipeline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.get.mockResolvedValue(makeCompany());
    mocked.updateSettings.mockResolvedValue(makeCompany());
  });

  it("shows the decision window, saves a new value and sends the default as null", async () => {
    const user = userEvent.setup();
    mocked.get.mockResolvedValue(makeCompany({ decision_window_days: 21 }));
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Decision expected within");
    await waitFor(() => expect(input).toHaveValue(21));
    await user.clear(input);
    await user.type(input, "10{Enter}");
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({ decision_window_days: 10 }),
    );
    await user.clear(input);
    await user.type(input, "14");
    await user.click(screen.getByRole("button", { name: "Save decision window" }));
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenLastCalledWith({ decision_window_days: null }),
    );
  });

  it("does not save the decision window on blur, only on Save", async () => {
    const user = userEvent.setup();
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Decision expected within");
    await waitFor(() => expect(input).toHaveValue(14));
    await user.clear(input);
    await user.type(input, "5");
    await user.tab();
    expect(mocked.updateSettings).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save decision window" }));
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({ decision_window_days: 5 }),
    );
  });

  it("says a new window applies to new applicants only", async () => {
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Decision expected within");
    expect(input).toHaveAccessibleDescription(
      expect.stringContaining(
        "Applies to people who apply from now on. Applicants already waiting keep their date.",
      ),
    );
  });

  it("rejects a decision window outside 1 to 90 without a request", async () => {
    const user = userEvent.setup();
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Decision expected within");
    await waitFor(() => expect(input).toHaveValue(14));
    await user.clear(input);
    await user.type(input, "91");
    await user.click(screen.getByRole("button", { name: "Save decision window" }));
    expect(await screen.findByText("Enter a whole number from 1 to 90.")).toBeInTheDocument();
    expect(mocked.updateSettings).not.toHaveBeenCalled();
  });

  it("shows the stage limit from settings and saves a new value", async () => {
    const user = userEvent.setup();
    mocked.updateSettings.mockResolvedValue(makeCompany({ stage_limit_days: 14 }));
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Flag a candidate as overdue after");
    expect(input).toHaveValue(7);
    await waitFor(() => expect(input).toBeEnabled());
    await user.clear(input);
    await user.type(input, "14");
    await user.tab();
    expect(mocked.updateSettings).not.toHaveBeenCalled();
    const pipeline = card("Pipeline");
    expect(pipeline.getByText("Unsaved changes")).toBeInTheDocument();
    await user.click(pipeline.getByRole("button", { name: "Save overdue threshold" }));
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({ stage_limit_days: 14 }),
    );
    expect(await pipeline.findByRole("status")).toHaveTextContent("Saved");
    expect(pipeline.getByRole("button", { name: "Save overdue threshold" })).toBeDisabled();
  });

  it("says the overdue threshold applies at once to every job", async () => {
    render(<HiringSettingsPage />);
    expect(await screen.findByLabelText("Flag a candidate as overdue after")).toHaveAccessibleDescription(
      expect.stringContaining("Applies right away to all jobs and current applicants."),
    );
  });

  it("Discard puts the stored threshold back", async () => {
    const user = userEvent.setup();
    mocked.get.mockResolvedValue(makeCompany({ stage_limit_days: 10 }));
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Flag a candidate as overdue after");
    await waitFor(() => expect(input).toHaveValue(10));
    await user.clear(input);
    await user.type(input, "3");
    await user.click(screen.getByRole("button", { name: "Discard overdue threshold changes" }));
    expect(input).toHaveValue(10);
    expect(card("Pipeline").queryByText("Unsaved changes")).not.toBeInTheDocument();
  });

  it("hydrates a stored stage limit and keeps Save off while nothing changed", async () => {
    mocked.get.mockResolvedValue(makeCompany({ stage_limit_days: 10 }));
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Flag a candidate as overdue after");
    await waitFor(() => expect(input).toHaveValue(10));
    expect(screen.getByRole("button", { name: "Save overdue threshold" })).toBeDisabled();
  });

  it("saves on Enter", async () => {
    const user = userEvent.setup();
    mocked.updateSettings.mockResolvedValue(makeCompany({ stage_limit_days: 3 }));
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Flag a candidate as overdue after");
    await waitFor(() => expect(input).toBeEnabled());
    await user.clear(input);
    await user.type(input, "3{Enter}");
    await waitFor(() =>
      expect(mocked.updateSettings).toHaveBeenCalledWith({ stage_limit_days: 3 }),
    );
  });

  it("rejects 0 and 61 inline without a request", async () => {
    const user = userEvent.setup();
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Flag a candidate as overdue after");
    await waitFor(() => expect(input).toBeEnabled());
    const save = screen.getByRole("button", { name: "Save overdue threshold" });
    await user.clear(input);
    await user.type(input, "0");
    await user.click(save);
    expect(await screen.findByText("Enter a whole number from 1 to 60.")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "61");
    await user.click(save);
    expect(screen.getByText("Enter a whole number from 1 to 60.")).toBeInTheDocument();
    expect(mocked.updateSettings).not.toHaveBeenCalled();
  });

  it("keeps the typed value and shows the error when the save fails", async () => {
    const user = userEvent.setup();
    mocked.updateSettings.mockRejectedValue(new Error("Boom"));
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Flag a candidate as overdue after");
    await waitFor(() => expect(input).toBeEnabled());
    await user.clear(input);
    await user.type(input, "20{Enter}");
    expect(await card("Pipeline").findByRole("alert")).toHaveTextContent("Boom");
    expect(input).toHaveValue(20);
  });

  it("clears a stale save error when the next value is out of range", async () => {
    const user = userEvent.setup();
    mocked.updateSettings.mockRejectedValue(new Error("Boom"));
    render(<HiringSettingsPage />);
    const input = await screen.findByLabelText("Flag a candidate as overdue after");
    await waitFor(() => expect(input).toBeEnabled());
    await user.clear(input);
    await user.type(input, "20{Enter}");
    expect(await card("Pipeline").findByRole("alert")).toHaveTextContent("Boom");
    await user.clear(input);
    await user.type(input, "0{Enter}");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(input).toHaveAccessibleDescription(/Enter a whole number from 1 to 60\./);
  });
});
