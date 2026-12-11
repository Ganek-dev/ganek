import * as React from "react";

import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Toast, TOAST_MS } from "./Toast";

describe("Toast", () => {
  it("keeps the live region mounted while empty", () => {
    render(<Toast message={null} onDismiss={() => {}} />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("announces the text and runs the action", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const onDismiss = vi.fn();
    render(
      <Toast
        message={{ id: 1, text: "Moved Jane to Screening.", action: { label: "Undo", run } }}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Moved Jane to Screening.");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(run).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("shows an error as an alert with a danger border and the icon", () => {
    render(<Toast message={{ id: 1, tone: "error", text: "Undo failed" }} onDismiss={() => {}} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Undo failed");
    const box = alert.firstElementChild as HTMLElement;
    expect(box.className).toContain("border-danger");
    expect(box.querySelector("svg.text-danger")).not.toBeNull();
    // the polite region stays mounted and empty
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("keeps a pending Undo up when the next message arrives", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <Toast message={{ id: 1, text: "Rejected 3.", action: { label: "Undo", run } }} onDismiss={() => {}} />,
    );
    rerender(<Toast message={{ id: 2, text: "Message sent." }} onDismiss={() => {}} />);
    expect(screen.getByText("Message sent.")).toBeInTheDocument();
    expect(screen.getByText("Rejected 3.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Rejected 3.")).not.toBeInTheDocument();
  });

  it("does not keep an Undo that ran or was dismissed", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const onDismiss = vi.fn();
    const undo = { id: 1, text: "Moved.", action: { label: "Undo", run } };
    const { rerender } = render(<Toast message={undo} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    rerender(<Toast message={{ id: 2, text: "Moved back." }} onDismiss={onDismiss} />);
    expect(screen.queryByText("Moved.")).not.toBeInTheDocument();

    rerender(<Toast message={{ ...undo, id: 3 }} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    rerender(<Toast message={null} onDismiss={onDismiss} />);
    expect(screen.queryByText("Moved.")).not.toBeInTheDocument();
  });

  it("keeps the current Undo when a kept one runs and clears the page toast", async () => {
    let page: (next: Parameters<typeof Toast>[0]["message"]) => void = () => {};
    function Page() {
      const [message, setMessage] = React.useState<Parameters<typeof Toast>[0]["message"]>({
        id: 1,
        text: "Rejected Erika.",
        action: {
          label: "Undo",
          run: async () => {
            setMessage(null);
            await Promise.resolve();
            setMessage({ id: 3, text: "Moved Erika back." });
          },
        },
      });
      page = setMessage;
      return <Toast message={message} onDismiss={() => setMessage(null)} />;
    }
    render(<Page />);
    act(() =>
      page({ id: 2, text: "Rejected Kenji.", action: { label: "Undo", run: async () => {} } }),
    );
    const undos = screen.getAllByRole("button", { name: "Undo" });
    expect(undos).toHaveLength(2);
    await userEvent.click(undos[0]);
    expect(await screen.findByText("Moved Erika back.")).toBeInTheDocument();
    expect(screen.getByText("Rejected Kenji.")).toBeInTheDocument();
    expect(screen.queryByText("Rejected Erika.")).not.toBeInTheDocument();
  });

  it("sits over the content column at md and up", () => {
    const { container } = render(<Toast message={null} onDismiss={() => {}} />);
    expect((container.firstElementChild as HTMLElement).className).toContain("md:left-56");
  });

  describe("timer", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
    afterEach(() => vi.useRealTimers());

    it("dismisses itself after the delay", () => {
      const onDismiss = vi.fn();
      render(<Toast message={{ id: 1, text: "Moved." }} onDismiss={onDismiss} />);
      vi.advanceTimersByTime(TOAST_MS - 1);
      expect(onDismiss).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it("pauses while the pointer is on it", () => {
      const onDismiss = vi.fn();
      render(<Toast message={{ id: 1, text: "Moved." }} onDismiss={onDismiss} />);
      const box = screen.getByText("Moved.").parentElement as HTMLElement;
      // fireEvent, not user-event: user-event would wait on the fake clock
      fireEvent.mouseEnter(box);
      vi.advanceTimersByTime(TOAST_MS * 2);
      expect(onDismiss).not.toHaveBeenCalled();
      fireEvent.mouseLeave(box);
      vi.advanceTimersByTime(TOAST_MS);
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it("keeps an error until it is dismissed", () => {
      const onDismiss = vi.fn();
      render(<Toast message={{ id: 1, tone: "error", text: "Undo failed" }} onDismiss={onDismiss} />);
      vi.advanceTimersByTime(TOAST_MS * 3);
      expect(onDismiss).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("Undo failed");
    });

    it("lets a kept Undo time out on its own", () => {
      const run = vi.fn();
      const { rerender } = render(
        <Toast message={{ id: 1, text: "Moved.", action: { label: "Undo", run } }} onDismiss={() => {}} />,
      );
      rerender(<Toast message={{ id: 2, text: "Saved." }} onDismiss={() => {}} />);
      expect(screen.getByText("Moved.")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(TOAST_MS);
      });
      expect(screen.queryByText("Moved.")).not.toBeInTheDocument();
    });

    it("starts a fresh timer for a new message even if the old one was held", () => {
      const onDismiss = vi.fn();
      const { rerender } = render(<Toast message={{ id: 1, text: "Moved." }} onDismiss={onDismiss} />);
      fireEvent.focus(screen.getByText("Moved.").parentElement as HTMLElement);
      // the held toast is replaced (an Undo became "Restored"); no blur arrives
      rerender(<Toast message={{ id: 2, text: "Restored" }} onDismiss={onDismiss} />);
      vi.advanceTimersByTime(TOAST_MS);
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });
  });
});
