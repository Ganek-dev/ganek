import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { joinedHome, useJoinedWelcome } from "@/lib/joined";

import { JoinedWelcome } from "./JoinedWelcome";

describe("JoinedWelcome", () => {
  it("names the company and the role and gives an admin Team and Branding", () => {
    render(<JoinedWelcome role="admin" company="ACME Ganek" onDismiss={() => {}} />);
    const box = screen.getByRole("status");
    expect(box).toHaveTextContent("You joined ACME Ganek as Admin.");
    expect(screen.getByRole("link", { name: "Team" })).toHaveAttribute("href", "/admin/team");
    expect(screen.getByRole("link", { name: "Branding" })).toHaveAttribute(
      "href",
      "/admin/branding",
    );
    expect(screen.queryByRole("link", { name: "Jobs" })).not.toBeInTheDocument();
  });

  it("points a member at Jobs", () => {
    render(<JoinedWelcome role="member" company="ACME Ganek" onDismiss={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent("You joined ACME Ganek as Member.");
    expect(screen.getByRole("link", { name: "Jobs" })).toHaveAttribute("href", "/admin/jobs");
    expect(screen.queryByRole("link", { name: "Team" })).not.toBeInTheDocument();
  });

  it("tells a reviewer that requests arrive by email, with no staff links", () => {
    render(<JoinedWelcome role="reviewer" company="ACME Ganek" onDismiss={() => {}} />);
    const box = screen.getByRole("status");
    expect(box).toHaveTextContent("You joined ACME Ganek as Reviewer.");
    expect(box).toHaveTextContent(/you get an email/);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("still says the role while the company name is unknown", () => {
    render(<JoinedWelcome role="member" company={null} onDismiss={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent("You joined the team as Member.");
  });

  it("calls onDismiss from its close button", async () => {
    const onDismiss = vi.fn();
    render(<JoinedWelcome role="member" company="ACME Ganek" onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole("button", { name: "Dismiss welcome" }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});

describe("useJoinedWelcome", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("builds the landing path with the flag", () => {
    expect(joinedHome("/admin")).toBe("/admin?joined=1");
    expect(joinedHome("/review")).toBe("/review?joined=1");
  });

  it("shows once for ?joined=1 and drops the flag from the URL", () => {
    window.history.replaceState(null, "", "/admin?joined=1&selected=x#top");
    const { result } = renderHook(() => useJoinedWelcome("/admin"));
    expect(result.current.show).toBe(true);
    expect(window.location.search).toBe("?selected=x");
    expect(window.location.hash).toBe("#top");
    act(() => result.current.dismiss());
    expect(result.current.show).toBe(false);
  });

  it("shows nothing without the flag", () => {
    window.history.replaceState(null, "", "/admin");
    const { result } = renderHook(() => useJoinedWelcome("/admin"));
    expect(result.current.show).toBe(false);
  });

  it("ends when the user moves to another page", () => {
    window.history.replaceState(null, "", "/admin?joined=1");
    const { result, rerender } = renderHook(({ path }) => useJoinedWelcome(path), {
      initialProps: { path: "/admin" },
    });
    expect(result.current.show).toBe(true);
    rerender({ path: "/admin/team" });
    expect(result.current.show).toBe(false);
    rerender({ path: "/admin" });
    expect(result.current.show).toBe(false);
  });
});
