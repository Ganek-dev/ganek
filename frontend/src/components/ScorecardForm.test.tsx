import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { hasScorecardDraft, ScorecardForm } from "./ScorecardForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const criteria = [
  { id: "c1", label: "Communication", hint: "Clear and concise" },
  { id: "c2", label: "Problem solving", hint: "" },
];

describe("ScorecardForm", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("submits ratings, recommendation and a trimmed comment; not assessed is omitted", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<ScorecardForm criteria={criteria} onSubmit={onSubmit} submitLabel="Submit scorecard" />);

    const first = screen.getByRole("radiogroup", { name: "Communication" });
    await userEvent.click(within(first).getByLabelText("3 of 4"));
    expect(within(screen.getByRole("radiogroup", { name: "Problem solving" })).getByLabelText("Not assessed")).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Strong yes" }));
    await userEvent.type(screen.getByLabelText(/Notes for the hiring team/), "  Great  ");
    await userEvent.click(screen.getByRole("button", { name: "Submit scorecard" }));

    expect(onSubmit).toHaveBeenCalledWith({
      ratings: { c1: 3 },
      recommendation: "strong_yes",
      comment: "Great",
    });
  });

  it("sends a null comment when blank and lets a rating go back to not assessed", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<ScorecardForm criteria={criteria} onSubmit={onSubmit} submitLabel="Go" />);
    const group = screen.getByRole("radiogroup", { name: "Communication" });
    await userEvent.click(within(group).getByLabelText("2 of 4"));
    await userEvent.click(within(group).getByLabelText("Not assessed"));
    await userEvent.click(screen.getByRole("button", { name: "No" }));
    await userEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(onSubmit).toHaveBeenCalledWith({ ratings: {}, recommendation: "no", comment: null });
  });

  it("keeps submit enabled and explains a missing recommendation at the group", async () => {
    const onSubmit = vi.fn();
    render(<ScorecardForm criteria={criteria} onSubmit={onSubmit} submitLabel="Submit scorecard" />);
    const submit = screen.getByRole("button", { name: "Submit scorecard" });
    expect(submit).toBeEnabled();
    expect(screen.getByText("(required)")).toBeInTheDocument();
    await userEvent.click(submit);
    expect(onSubmit).not.toHaveBeenCalled();
    const group = screen.getByRole("group", { name: "Recommendation (required)" });
    expect(group).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Pick a recommendation to submit");
    expect(group).toHaveAccessibleDescription("Pick a recommendation to submit");
    const yes = screen.getByRole("button", { name: "Yes" });
    await userEvent.click(yes);
    expect(yes).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Pick a recommendation to submit")).not.toBeInTheDocument();
  });

  it("says Submitting on the button while the request runs", async () => {
    let finish: () => void = () => {};
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<ScorecardForm criteria={criteria} onSubmit={onSubmit} submitLabel="Submit scorecard" />);
    await userEvent.click(screen.getByRole("button", { name: "Yes" }));
    await userEvent.click(screen.getByRole("button", { name: "Submit scorecard" }));
    expect(screen.getByRole("button", { name: "Submitting" })).toBeDisabled();
    finish();
    expect(await screen.findByRole("button", { name: "Submit scorecard" })).toBeEnabled();
  });

  it("labels the comment, caps it at 4000 and counts from 3500", async () => {
    render(
      <ScorecardForm
        criteria={criteria}
        initial={{ ratings: {}, recommendation: "yes", comment: "x".repeat(3499) }}
        onSubmit={vi.fn()}
        submitLabel="Save"
      />,
    );
    const box = screen.getByLabelText("Notes for the hiring team (optional)");
    expect(box).toHaveAttribute("maxlength", "4000");
    expect(box).toHaveAccessibleDescription(/The candidate never does/);
    expect(screen.queryByText(/of 4000 characters/)).not.toBeInTheDocument();
    await userEvent.type(box, "y");
    expect(screen.getByText("3500 of 4000 characters")).toBeInTheDocument();
  });

  it("prefills from initial", () => {
    render(
      <ScorecardForm
        criteria={criteria}
        initial={{ ratings: { c2: 4 }, recommendation: "yes", comment: "Solid" }}
        onSubmit={vi.fn()}
        submitLabel="Save"
      />,
    );
    expect(
      within(screen.getByRole("radiogroup", { name: "Problem solving" })).getByLabelText("4 of 4"),
    ).toBeChecked();
    expect(screen.getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText(/Notes for the hiring team/)).toHaveValue("Solid");
  });

  it("keeps the typed input and shows the error when submit fails", async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error("Edit window closed"));
    render(<ScorecardForm criteria={criteria} onSubmit={onSubmit} submitLabel="Save" />);
    await userEvent.click(screen.getByRole("button", { name: "Yes" }));
    await userEvent.type(screen.getByLabelText(/Notes for the hiring team/), "keep me");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Edit window closed");
    expect(screen.getByLabelText(/Notes for the hiring team/)).toHaveValue("keep me");
    expect(screen.getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "true");
  });

  it("offers the decline link only with a handler and calls it", async () => {
    const onDecline = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <ScorecardForm criteria={criteria} onSubmit={vi.fn()} submitLabel="Save" />,
    );
    expect(screen.queryByText("I did not assess this candidate")).not.toBeInTheDocument();
    rerender(
      <ScorecardForm criteria={criteria} onSubmit={vi.fn()} onDecline={onDecline} submitLabel="Save" />,
    );
    await userEvent.click(screen.getByText("I did not assess this candidate"));
    expect(onDecline).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onDecline).toHaveBeenCalled();
  });

  it("asks before declining; Keep scorecard sends nothing and keeps the work", async () => {
    const onDecline = vi.fn().mockResolvedValue(undefined);
    const onSubmit = vi.fn();
    render(
      <ScorecardForm
        criteria={criteria}
        onSubmit={onSubmit}
        onDecline={onDecline}
        declinePrompt="Tell Erika you can't assess Ada?"
        submitLabel="Save"
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Strong yes" }));
    const decline = screen.getByRole("button", { name: "I did not assess this candidate" });
    expect(decline).toHaveClass("h-11");
    await userEvent.click(decline);
    const ask = screen.getByRole("group", { name: "Tell Erika you can't assess Ada?" });
    const keep = within(ask).getByRole("button", { name: "Keep scorecard" });
    expect(keep).toHaveFocus();
    await userEvent.click(keep);
    expect(onDecline).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: /can't assess/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "I did not assess this candidate" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Strong yes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("keeps typed work across a remount and clears it after a successful submit", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const first = render(
      <ScorecardForm criteria={criteria} onSubmit={onSubmit} submitLabel="Save" draftKey="a1:new" />,
    );
    await userEvent.click(
      within(screen.getByRole("radiogroup", { name: "Communication" })).getByLabelText("2 of 4"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Strong no" }));
    await userEvent.type(screen.getByLabelText(/Notes for the hiring team/), "half written");
    first.unmount();
    expect(hasScorecardDraft("a1:new")).toBe(true);

    render(
      <ScorecardForm criteria={criteria} onSubmit={onSubmit} submitLabel="Save" draftKey="a1:new" />,
    );
    expect(
      within(screen.getByRole("radiogroup", { name: "Communication" })).getByLabelText("2 of 4"),
    ).toBeChecked();
    expect(screen.getByRole("button", { name: "Strong no" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText(/Notes for the hiring team/)).toHaveValue("half written");

    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledWith({
      ratings: { c1: 2 },
      recommendation: "strong_no",
      comment: "half written",
    });
    expect(hasScorecardDraft("a1:new")).toBe(false);
  });

  it("keeps the draft when submit fails", async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error("Network down"));
    render(
      <ScorecardForm criteria={criteria} onSubmit={onSubmit} submitLabel="Save" draftKey="a1:new" />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Yes" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Network down");
    expect(hasScorecardDraft("a1:new")).toBe(true);
  });

  it("stores nothing while the form matches its starting values", async () => {
    render(
      <ScorecardForm
        criteria={criteria}
        initial={{ ratings: {}, recommendation: "yes", comment: null }}
        onSubmit={vi.fn()}
        submitLabel="Save"
        draftKey="a1:edit"
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "No" }));
    expect(hasScorecardDraft("a1:edit")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(hasScorecardDraft("a1:edit")).toBe(false);
  });

  it("Cancel drops the draft and sends nothing", async () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    render(
      <ScorecardForm
        criteria={criteria}
        onSubmit={onSubmit}
        onCancel={onCancel}
        submitLabel="Save"
        draftKey="a1:edit"
      />,
    );
    await userEvent.type(screen.getByLabelText(/Notes for the hiring team/), "never mind");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(hasScorecardDraft("a1:edit")).toBe(false);
  });

  it("ignores a malformed stored draft", () => {
    window.sessionStorage.setItem(
      "ganek.scorecard-draft.a1:new",
      JSON.stringify({ ratings: { c1: 9 }, recommendation: "maybe", comment: 4 }),
    );
    render(
      <ScorecardForm criteria={criteria} onSubmit={vi.fn()} submitLabel="Save" draftKey="a1:new" />,
    );
    expect(
      within(screen.getByRole("radiogroup", { name: "Communication" })).getByLabelText(
        "Not assessed",
      ),
    ).toBeChecked();
    expect(screen.getByLabelText(/Notes for the hiring team/)).toHaveValue("");
    expect(screen.getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "false");
  });
});

describe("ScorecardForm anchored scale", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("shows one legend and the picked cell's anchor word under its row", async () => {
    render(<ScorecardForm criteria={criteria} onSubmit={vi.fn()} submitLabel="Submit scorecard" />);
    expect(screen.getByTestId("rating-legend")).toHaveTextContent(
      "1 no evidence - 2 some - 3 solid - 4 strong",
    );
    expect(screen.getByTestId("anchor-c1")).toHaveTextContent("");
    await userEvent.click(
      within(screen.getByRole("radiogroup", { name: "Communication" })).getByLabelText("3 of 4"),
    );
    expect(screen.getByTestId("anchor-c1")).toHaveTextContent("solid");
    expect(screen.getByTestId("anchor-c2")).toHaveTextContent("");
  });

  it("counts rated criteria next to submit as rows are rated or cleared", async () => {
    render(<ScorecardForm criteria={criteria} onSubmit={vi.fn()} submitLabel="Submit scorecard" />);
    expect(screen.getByText("0 of 2 criteria rated")).toBeInTheDocument();
    const first = screen.getByRole("radiogroup", { name: "Communication" });
    await userEvent.click(within(first).getByLabelText("1 of 4"));
    expect(screen.getByText("1 of 2 criteria rated")).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByRole("radiogroup", { name: "Problem solving" })).getByLabelText("4 of 4"),
    );
    expect(screen.getByText("2 of 2 criteria rated")).toBeInTheDocument();
    await userEvent.click(within(first).getByLabelText("Not assessed"));
    expect(screen.getByText("1 of 2 criteria rated")).toBeInTheDocument();
  });

  it("styles Not assessed as a cell with a hidden native radio", () => {
    render(<ScorecardForm criteria={criteria} onSubmit={vi.fn()} submitLabel="Submit scorecard" />);
    const radio = within(screen.getByRole("radiogroup", { name: "Communication" })).getByLabelText(
      "Not assessed",
    );
    expect(radio).toHaveClass("sr-only");
    const cell = radio.closest("label");
    expect(cell).toHaveClass("bg-inverse", "h-11", "sm:h-8");
  });

  it("makes cells, recommendations and submit 44px tall below sm", () => {
    render(<ScorecardForm criteria={criteria} onSubmit={vi.fn()} submitLabel="Submit scorecard" />);
    const cell = within(screen.getByRole("radiogroup", { name: "Communication" }))
      .getByLabelText("2 of 4")
      .closest("label");
    expect(cell).toHaveClass("h-11", "w-11", "sm:h-8", "sm:w-8");
    expect(screen.getByRole("button", { name: "Yes" })).toHaveClass("h-11", "sm:h-8");
    expect(screen.getByRole("button", { name: "Submit scorecard" })).toHaveClass("h-11", "sm:h-8");
  });
});
