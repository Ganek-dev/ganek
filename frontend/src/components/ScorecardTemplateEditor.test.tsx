import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { ScorecardCriterion } from "@/lib/api";

import { ScorecardTemplateEditor, hasBlankLabel } from "./ScorecardTemplateEditor";

const A: ScorecardCriterion = { id: "aaaaaaaa", label: "Problem solving", hint: "Breaks work down" };
const B: ScorecardCriterion = { id: "bbbbbbbb", label: "Communication", hint: "" };
const HINT = "Rate candidates against the criteria you add here.";

function last(onChange: ReturnType<typeof vi.fn>): ScorecardCriterion[] {
  return onChange.mock.calls.at(-1)![0] as ScorecardCriterion[];
}

describe("ScorecardTemplateEditor", () => {
  it("shows the empty hint when there are no criteria", () => {
    render(<ScorecardTemplateEditor value={[]} onChange={vi.fn()} emptyHint={HINT} />);
    expect(screen.getByText(HINT)).toBeInTheDocument();
  });

  it("add appends a criterion with an empty id", async () => {
    const onChange = vi.fn();
    render(<ScorecardTemplateEditor value={[A]} onChange={onChange} emptyHint={HINT} />);
    await userEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    expect(last(onChange)).toEqual([A, { id: "", label: "", hint: "" }]);
  });

  it("remove drops the row and keeps the other ids", async () => {
    const onChange = vi.fn();
    render(<ScorecardTemplateEditor value={[A, B]} onChange={onChange} emptyHint={HINT} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove criterion 1" }));
    expect(last(onChange)).toEqual([B]);
  });

  it("move down swaps and round-trips ids", async () => {
    const onChange = vi.fn();
    render(<ScorecardTemplateEditor value={[A, B]} onChange={onChange} emptyHint={HINT} />);
    await userEvent.click(screen.getByRole("button", { name: "Move criterion 1 down" }));
    expect(last(onChange)).toEqual([B, A]);
  });

  it("disables the first Move up and the last Move down", () => {
    render(<ScorecardTemplateEditor value={[A, B]} onChange={vi.fn()} emptyHint={HINT} />);
    expect(screen.getByRole("button", { name: "Move criterion 1 up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move criterion 2 down" })).toBeDisabled();
  });

  it("numbers every row in a visible header with its actions", () => {
    render(<ScorecardTemplateEditor value={[A, B]} onChange={vi.fn()} emptyHint={HINT} />);
    const row = screen.getByRole("group", { name: "Criterion 2" });
    expect(within(row).getByText("Criterion 2")).toBeVisible();
    expect(within(row).getByRole("button", { name: "Move criterion 2 up" })).toBeEnabled();
    expect(within(row).getByRole("button", { name: "Remove criterion 2" })).toBeInTheDocument();
    // the actions sit in the header, so the fields take the full row width
    const label = within(row).getByLabelText("Criterion label");
    expect(label.closest("label")!.parentElement!.className).not.toMatch(/\bflex\b/);
  });

  it("gives icon buttons a 36px target below sm", () => {
    render(<ScorecardTemplateEditor value={[A]} onChange={vi.fn()} emptyHint={HINT} />);
    const button = screen.getByRole("button", { name: "Remove criterion 1" });
    expect(button.className).toMatch(/(^| )h-9 w-9 /);
    expect(button.className).toMatch(/\bsm:h-7\b/);
  });

  function Host({ initial }: { initial: ScorecardCriterion[] }) {
    const [value, setValue] = useState(initial);
    return <ScorecardTemplateEditor value={value} onChange={setValue} emptyHint={HINT} />;
  }

  it("reorder keeps focus on the moved row", async () => {
    const user = userEvent.setup();
    render(<Host initial={[A, B, { id: "", label: "Ownership", hint: "" }]} />);
    await user.click(screen.getByRole("button", { name: "Move criterion 3 up" }));
    expect(screen.getAllByLabelText("Criterion label").map((el) => (el as HTMLInputElement).value)).toEqual([
      "Problem solving",
      "Ownership",
      "Communication",
    ]);
    expect(screen.getByRole("button", { name: "Move criterion 2 up" })).toHaveFocus();
    await user.keyboard("{Enter}");
    // now first: Move up is disabled, so focus stays in the row on Move down
    expect(screen.getAllByLabelText("Criterion label")[0]).toHaveValue("Ownership");
    expect(screen.getByRole("button", { name: "Move criterion 1 down" })).toHaveFocus();
  });

  it("keeps a typed label with its row through a reorder of unsaved rows", async () => {
    const user = userEvent.setup();
    render(<Host initial={[]} />);
    await user.click(screen.getByRole("button", { name: "Add criterion" }));
    await user.click(screen.getByRole("button", { name: "Add criterion" }));
    await user.type(screen.getAllByLabelText("Criterion label")[1]!, "Second");
    await user.click(screen.getByRole("button", { name: "Move criterion 2 up" }));
    expect(screen.getAllByLabelText("Criterion label")[0]).toHaveValue("Second");
    expect(screen.getByRole("button", { name: "Move criterion 1 down" })).toHaveFocus();
  });

  it("shows a counter near the limit", () => {
    const { rerender } = render(
      <ScorecardTemplateEditor value={[{ ...A, label: "x".repeat(99) }]} onChange={vi.fn()} emptyHint={HINT} />,
    );
    expect(screen.queryByText("99/120")).toBeNull();
    rerender(
      <ScorecardTemplateEditor value={[{ ...A, label: "x".repeat(120) }]} onChange={vi.fn()} emptyHint={HINT} />,
    );
    expect(screen.getByLabelText("Criterion label")).toHaveAccessibleDescription("120/120");
  });

  it("edits label and hint, keeping the id", () => {
    const onChange = vi.fn();
    render(<ScorecardTemplateEditor value={[A]} onChange={onChange} emptyHint={HINT} />);
    fireEvent.change(screen.getByLabelText("Criterion label"), { target: { value: "Design" } });
    expect(last(onChange)).toEqual([{ ...A, label: "Design" }]);
    fireEvent.change(screen.getByLabelText("Criterion hint"), { target: { value: "Tradeoffs" } });
    expect(last(onChange)).toEqual([{ ...A, hint: "Tradeoffs" }]);
  });

  it("disables Add criterion at 20", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => ({ id: `id${i}`, label: `C${i}`, hint: "" }));
    render(<ScorecardTemplateEditor value={twenty} onChange={vi.fn()} emptyHint={HINT} />);
    expect(screen.getByRole("button", { name: "Add criterion" })).toBeDisabled();
  });

  it("rejects a label over 120 characters with an inline error", () => {
    const onChange = vi.fn();
    render(<ScorecardTemplateEditor value={[A]} onChange={onChange} emptyHint={HINT} />);
    fireEvent.change(screen.getByLabelText("Criterion label"), { target: { value: "x".repeat(121) } });
    expect(screen.getByText("Labels can be up to 120 characters")).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Criterion label"), { target: { value: "ok" } });
    expect(screen.queryByText("Labels can be up to 120 characters")).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("marks blank labels only when asked", () => {
    const blank = [A, { id: "", label: "  ", hint: "" }];
    const { rerender } = render(
      <ScorecardTemplateEditor value={blank} onChange={vi.fn()} emptyHint={HINT} />,
    );
    expect(screen.queryByText("Label is required")).not.toBeInTheDocument();
    rerender(<ScorecardTemplateEditor value={blank} onChange={vi.fn()} emptyHint={HINT} showBlank />);
    expect(screen.getAllByText("Label is required")).toHaveLength(1);
  });

  it("hasBlankLabel treats whitespace as blank", () => {
    expect(hasBlankLabel([A, { id: "", label: " ", hint: "" }])).toBe(true);
    expect(hasBlankLabel([A, B])).toBe(false);
  });
});
