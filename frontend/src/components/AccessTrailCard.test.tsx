import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, applications, type AccessEntry } from "@/lib/api";

import { AccessTrailCard } from "./AccessTrailCard";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    applications: { ...original.applications, accessLog: vi.fn() },
  };
});

const mocked = vi.mocked(applications);
const NOW = new Date("2026-10-24T12:00:00Z");

function entry(overrides: Partial<AccessEntry>): AccessEntry {
  return {
    id: "e1",
    action: "view",
    actor_email: "erika@acme.example",
    actor_label: "Erika",
    api_key_name: null,
    created_at: "2026-10-24T11:00:00Z",
    ...overrides,
  };
}

describe("AccessTrailCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders nothing while nobody has looked yet", async () => {
    mocked.accessLog.mockResolvedValue([]);
    const { container } = render(<AccessTrailCard applicationId="a1" now={NOW} />);
    await vi.waitFor(() => expect(mocked.accessLog).toHaveBeenCalledWith("a1"));
    expect(container).toBeEmptyDOMElement();
  });

  it("groups what each person opened under their name, newest first", async () => {
    mocked.accessLog.mockResolvedValue([
      entry({ id: "e1", action: "dsar_export", created_at: "2026-10-24T11:55:00Z" }),
      entry({ id: "e2", action: "cv_download", actor_label: "Jonas", actor_email: "jonas@acme.example" }),
      entry({ id: "e3", action: "view", actor_email: null, actor_label: null, api_key_name: "ATS sync" }),
      entry({ id: "e4", action: "view", created_at: "2026-10-24T09:00:00Z" }),
    ]);
    render(<AccessTrailCard applicationId="a1" now={NOW} />);
    expect(await screen.findByRole("heading", { name: "Access" })).toBeInTheDocument();
    expect(screen.getByText(/3 people · last 5m ago/)).toBeInTheDocument();
    const erika = screen.getByText("Erika").closest("li")!;
    const rows = within(erika).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("exported the data bundle");
    expect(rows[0]).toHaveTextContent("5m ago");
    expect(rows[1]).toHaveTextContent("opened the profile");
    expect(rows[1]).toHaveTextContent("3h ago");
    expect(screen.getByText("Jonas").closest("li")).toHaveTextContent("opened the CV");
    expect(screen.getByText("API key ATS sync").closest("li")).toHaveTextContent(
      "opened the profile",
    );
  });

  it("is collapsed until the reader opens it", async () => {
    mocked.accessLog.mockResolvedValue([entry({})]);
    render(<AccessTrailCard applicationId="a1" now={NOW} />);
    const heading = await screen.findByRole("heading", { name: "Access" });
    expect(heading.closest("details")).not.toHaveAttribute("open");
    expect(screen.getByText(/1 person/)).toBeInTheDocument();
  });

  it("stays hidden for a member (403)", async () => {
    mocked.accessLog.mockRejectedValue(new ApiError(403, "Admin role required"));
    const { container } = render(<AccessTrailCard applicationId="a1" now={NOW} />);
    await vi.waitFor(() => expect(mocked.accessLog).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
