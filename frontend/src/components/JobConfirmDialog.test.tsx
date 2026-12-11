import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { JobConfirmDialog, applicantsLine } from "./JobConfirmDialog";

describe("JobConfirmDialog", () => {
  it("stays closed without a request", () => {
    render(<JobConfirmDialog request={null} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names the job, states what Close does and starts focus on Cancel", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <JobConfirmDialog
        request={{ kind: "close", title: "Backend Engineer", applicants: 1 }}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Close Backend Engineer?" });
    expect(dialog).toHaveTextContent(
      "Stops new applications and removes it from the careers page and Google Jobs. The 1 applicant stays in your pipeline.",
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    // no corner X: its name would read as the action itself
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();

    // Enter on the default focus cancels, it never confirms
    await userEvent.keyboard("{Enter}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("confirms Delete only from its own button and cancels on Escape", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <JobConfirmDialog
        request={{ kind: "delete", title: "Old draft" }}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByRole("dialog", { name: "Delete draft Old draft?" })).toHaveTextContent(
      "This cannot be undone.",
    );
    await userEvent.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Delete draft" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("uses the shared small Buttons: secondary Cancel, primary Close, danger Delete", () => {
    const { rerender } = render(
      <JobConfirmDialog
        request={{ kind: "close", title: "Backend Engineer", applicants: 0 }}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toHaveAttribute("data-variant", "secondary");
    expect(cancel).toHaveAttribute("data-size", "sm");
    expect(screen.getByRole("button", { name: "Close job" })).toHaveAttribute(
      "data-variant",
      "primary",
    );
    rerender(
      <JobConfirmDialog
        request={{ kind: "delete", title: "Backend Engineer", applicants: 0 }}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Delete draft" })).toHaveAttribute(
      "data-variant",
      "danger",
    );
  });

  it("words the applicants line by count", () => {
    expect(applicantsLine(null)).toBe("Applicants stay in your pipeline.");
    expect(applicantsLine(undefined)).toBe("Applicants stay in your pipeline.");
    expect(applicantsLine(0)).toBe("");
    expect(applicantsLine(1)).toBe("The 1 applicant stays in your pipeline.");
    expect(applicantsLine(12)).toBe("The 12 applicants stay in your pipeline.");
  });
});
