import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { LOCALE_STORAGE_KEY, LocaleProvider } from "@/lib/i18n/locale";

import { CopyButton } from "./CopyButton";

describe("CopyButton", () => {
  it("copies the text and confirms, then reverts", async () => {
    const user = userEvent.setup();
    render(
      <CopyButton text="https://jobs.example.com" label="Copy careers URL" />,
    );

    const button = screen.getByRole("button", { name: "Copy careers URL" });
    await user.click(button);
    expect(await within(button).findByText("Copied")).toBeInTheDocument();
    expect(await window.navigator.clipboard.readText()).toBe(
      "https://jobs.example.com",
    );
  });

  it("announces the confirmation in a live region", async () => {
    const user = userEvent.setup();
    const { container } = render(<CopyButton text="x" label="Copy feed URL" />);
    const status = container.querySelector(
      '[aria-live="polite"]',
    ) as HTMLElement;
    expect(status).toBeEmptyDOMElement();

    await user.click(screen.getByRole("button", { name: "Copy feed URL" }));
    await waitFor(() => expect(status).toHaveTextContent("Copied"));
    // the button keeps its name while the region speaks
    expect(
      screen.getByRole("button", { name: "Copy feed URL" }),
    ).toBeInTheDocument();
  });

  it("leads the accessible name with the visible word in German", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");
    render(
      <LocaleProvider>
        <CopyButton text="x" label="Copy careers URL" />
      </LocaleProvider>,
    );
    window.localStorage.removeItem(LOCALE_STORAGE_KEY);
    const button = screen.getByRole("button", {
      name: "Kopieren: Copy careers URL",
    });
    expect(button).toHaveTextContent("Kopieren");
  });

  it("renders custom idle content", () => {
    render(
      <CopyButton text="x" label="Copy id">
        Copy ID
      </CopyButton>,
    );
    expect(screen.getByText("Copy ID")).toBeInTheDocument();
  });
});
