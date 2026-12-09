import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SecretRevealBanner } from "./SecretRevealBanner";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const SECRET = "gk_live_0123456789abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ";

function renderBanner(onAcknowledge = vi.fn()) {
  render(
    <SecretRevealBanner
      title="Zapier is ready."
      secret={SECRET}
      copyLabel="Copy API key"
      onAcknowledge={onAcknowledge}
    />,
  );
  return onAcknowledge;
}

function leaveIsBlocked(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("SecretRevealBanner", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the whole secret, wrapped and selectable, and takes focus", () => {
    renderBanner();
    const value = screen.getByTestId("secret-value");
    expect(value).toHaveTextContent(SECRET);
    expect(value.className).toContain("break-all");
    expect(value.className).toContain("select-all");
    expect(value.className).not.toContain("truncate");
    expect(screen.getByTestId("secret-banner")).toHaveFocus();
  });

  it("says so when the clipboard refuses the copy", async () => {
    const user = userEvent.setup();
    renderBanner();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /copy api key/i }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Copy failed - select the key and copy it.",
      ),
    );
  });

  it("warns on leave until the secret is acknowledged", async () => {
    const user = userEvent.setup();
    const onAcknowledge = renderBanner();
    expect(leaveIsBlocked()).toBe(true);
    await user.click(screen.getByRole("button", { name: "I have stored it" }));
    expect(onAcknowledge).toHaveBeenCalledTimes(1);
  });
});

describe("SecretRevealBanner unmounted", () => {
  it("stops warning once the banner is gone", () => {
    const { unmount } = render(
      <SecretRevealBanner title="t" secret="s" copyLabel="Copy" onAcknowledge={() => {}} />,
    );
    expect(leaveIsBlocked()).toBe(true);
    unmount();
    expect(leaveIsBlocked()).toBe(false);
  });
});
