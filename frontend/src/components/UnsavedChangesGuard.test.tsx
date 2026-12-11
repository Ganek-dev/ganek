import Link from "next/link";

import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { UnsavedChangesGuard } from "./UnsavedChangesGuard";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

function Page({ dirty }: { dirty: boolean }) {
  return (
    <>
      <Link href="/admin/jobs?status=draft#top">Jobs</Link>
      <Link href="/admin/questionnaires" target="_blank" rel="noopener noreferrer">
        Build one
      </Link>
      <a href="https://example.com/docs">Docs</a>
      <a href="#section">Jump</a>
      <UnsavedChangesGuard isDirty={() => dirty} />
    </>
  );
}

/** Clicks and reports whether the guard held the click back. jsdom cannot
 * navigate, so a bubble listener cancels whatever got through. */
async function clickThrough(name: string, init?: MouseEventInit): Promise<boolean> {
  const reached = vi.fn((event: MouseEvent) => event.preventDefault());
  document.addEventListener("click", reached);
  try {
    if (init) fireEvent.click(screen.getByRole("link", { name }), init);
    else await userEvent.click(screen.getByRole("link", { name }));
  } finally {
    document.removeEventListener("click", reached);
  }
  return reached.mock.calls.length === 0;
}

describe("UnsavedChangesGuard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("holds an in-app link back while dirty and leaves on confirm", async () => {
    render(<Page dirty />);
    expect(await clickThrough("Jobs")).toBe(true);
    expect(screen.getByRole("dialog")).toHaveTextContent("Leave without saving?");
    const leave = screen.getByRole("button", { name: "Leave without saving" });
    expect(leave).toHaveAttribute("data-variant", "primary");
    expect(leave).toHaveAttribute("data-size", "sm");
    await userEvent.click(screen.getByRole("button", { name: "Leave without saving" }));
    expect(push).toHaveBeenCalledWith("/admin/jobs?status=draft#top");
  });

  it("Escape keeps the user on the form", async () => {
    render(<Page dirty />);
    await clickThrough("Jobs");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("lets every link through while clean", async () => {
    render(<Page dirty={false} />);
    expect(await clickThrough("Jobs")).toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ignores links that keep this tab on the form", async () => {
    render(<Page dirty />);
    expect(await clickThrough("Build one")).toBe(false);
    expect(await clickThrough("Jump")).toBe(false);
    expect(await clickThrough("Jobs", { metaKey: true })).toBe(false);
    expect(await clickThrough("Jobs", { ctrlKey: true })).toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("leaves an outside link to the browser prompt", async () => {
    render(<Page dirty />);
    expect(await clickThrough("Docs")).toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks the browser to confirm a reload or tab close only while dirty", () => {
    const { rerender } = render(<Page dirty />);
    const dirtyUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirtyUnload);
    expect(dirtyUnload.defaultPrevented).toBe(true);

    rerender(<Page dirty={false} />);
    const cleanUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(cleanUnload);
    expect(cleanUnload.defaultPrevented).toBe(false);
  });

  it("speaks the screen's language when given labels", async () => {
    render(
      <>
        <Link href="/admin/hiring">Einstellungen</Link>
        <UnsavedChangesGuard
          isDirty={() => true}
          labels={{
            title: "Ohne Speichern verlassen?",
            body: "Ihre Änderungen sind noch nicht gespeichert.",
            stay: "Weiter bearbeiten",
            leave: "Ohne Speichern verlassen",
          }}
        />
      </>,
    );
    await clickThrough("Einstellungen");
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Ohne Speichern verlassen?");
    expect(dialog).toHaveTextContent("Ihre Änderungen sind noch nicht gespeichert.");
    expect(screen.getByRole("button", { name: "Weiter bearbeiten" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Ohne Speichern verlassen" }));
    expect(push).toHaveBeenCalledWith("/admin/hiring");
  });
});
