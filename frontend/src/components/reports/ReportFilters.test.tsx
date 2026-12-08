import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ReportFilters } from "./ReportFilters";

const jobs = [
  { job_id: "a", title: "Draft role", status: "draft" as const },
  { job_id: "b", title: "Backend", status: "published" as const },
  { job_id: "c", title: "Old role", status: "closed" as const },
];

describe("ReportFilters", () => {
  it("marks the active period", () => {
    render(<ReportFilters period="12m" job={null} jobs={jobs} onChange={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "12 months" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "90 days" })).not.toBeChecked();
  });

  it("reports a period change", async () => {
    const onChange = vi.fn();
    render(<ReportFilters period="90d" job={null} jobs={jobs} onChange={onChange} />);
    await userEvent.click(screen.getByRole("radio", { name: "All time" }));
    expect(onChange).toHaveBeenCalledWith({ period: "all" });
  });

  it("is one Tab stop: only the checked period is in the tab order", () => {
    render(<ReportFilters period="90d" job={null} jobs={jobs} onChange={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "90 days" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: "30 days" })).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("radio", { name: "All time" })).toHaveAttribute("tabindex", "-1");
  });

  it("moves the selection and the focus with the arrow keys, wrapping at the ends", async () => {
    const onChange = vi.fn();
    render(<ReportFilters period="90d" job={null} jobs={jobs} onChange={onChange} />);
    const ninety = screen.getByRole("radio", { name: "90 days" });
    ninety.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith({ period: "12m" });
    expect(screen.getByRole("radio", { name: "12 months" })).toHaveFocus();

    await userEvent.keyboard("{ArrowDown}");
    expect(onChange).toHaveBeenLastCalledWith({ period: "all" });
    expect(screen.getByRole("radio", { name: "All time" })).toHaveFocus();

    await userEvent.keyboard("{ArrowRight}"); // wraps
    expect(onChange).toHaveBeenLastCalledWith({ period: "30d" });
    expect(screen.getByRole("radio", { name: "30 days" })).toHaveFocus();

    await userEvent.keyboard("{ArrowLeft}"); // wraps back
    expect(onChange).toHaveBeenLastCalledWith({ period: "all" });
    expect(screen.getByRole("radio", { name: "All time" })).toHaveFocus();
  });

  it("Home and End jump to the first and last period; Tab leaves the group", async () => {
    const onChange = vi.fn();
    render(<ReportFilters period="90d" job={null} jobs={jobs} onChange={onChange} />);
    screen.getByRole("radio", { name: "90 days" }).focus();
    await userEvent.keyboard("{End}");
    expect(onChange).toHaveBeenLastCalledWith({ period: "all" });
    expect(screen.getByRole("radio", { name: "All time" })).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(onChange).toHaveBeenLastCalledWith({ period: "30d" });
    expect(screen.getByRole("radio", { name: "30 days" })).toHaveFocus();
  });

  it("Tab leaves the group from the checked period without changing it", async () => {
    const onChange = vi.fn();
    render(<ReportFilters period="30d" job={null} jobs={jobs} onChange={onChange} />);
    screen.getByRole("radio", { name: "30 days" }).focus();
    await userEvent.tab();
    expect(screen.getByLabelText("Job")).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not report a change when the arrow lands on the current period", async () => {
    const onChange = vi.fn();
    render(<ReportFilters period="30d" job={null} jobs={jobs} onChange={onChange} />);
    screen.getByRole("radio", { name: "30 days" }).focus();
    await userEvent.keyboard("{Home}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: "30 days" })).toHaveFocus();
  });

  it("lists drafts last and reports a job change", async () => {
    const onChange = vi.fn();
    render(<ReportFilters period="90d" job={null} jobs={jobs} onChange={onChange} />);
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["All jobs", "Backend", "Old role (closed)", "Draft role (draft)"]);
    await userEvent.selectOptions(screen.getByLabelText("Job"), "b");
    expect(onChange).toHaveBeenCalledWith({ job: "b" });
    await userEvent.selectOptions(screen.getByLabelText("Job"), "");
    expect(onChange).toHaveBeenCalledWith({ job: null });
  });
});
