import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiKeys, type ApiKey } from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import { ApiKeysCard } from "./ApiKeysCard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    apiKeys: {
      ...original.apiKeys,
      list: vi.fn(),
      create: vi.fn(),
      revoke: vi.fn(),
      rotate: vi.fn(),
    },
  };
});

const mocked = vi.mocked(apiKeys);

describe("ApiKeysCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("links the API docs", async () => {
    mocked.list.mockResolvedValue([]);
    render(<ApiKeysCard />);
    expect(await screen.findByRole("link", { name: /api docs/i })).toHaveAttribute(
      "href",
      "https://ganek.dev/api-embed/#api-keys",
    );
  });

  it("tells admins that read keys also fetch CVs", async () => {
    mocked.list.mockResolvedValue([]);
    render(<ApiKeysCard />);
    await vi.waitFor(() => expect(mocked.list).toHaveBeenCalled());
    expect(screen.getByTestId("api-keys-card")).toHaveTextContent(
      "lists applicants, exports and fetches CVs",
    );
  });

  const live: ApiKey = {
    id: "k9",
    name: "HRIS sync",
    prefix: "gk_live_ef56",
    scope: "read",
    created_at: "2026-10-01T10:00:00Z",
    last_used_at: null,
    revoked_at: null,
  };

  it("moves focus into the revoke confirm and Keep hands it back", async () => {
    mocked.list.mockResolvedValue([live]);
    render(<ApiKeysCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Revoke HRIS sync" }));
    const group = screen.getByRole("group", { name: "Revoke HRIS sync?" });
    const confirm = within(group).getByRole("button", { name: "Revoke key" });
    expect(document.activeElement).toBe(confirm);

    await userEvent.click(within(group).getByRole("button", { name: "Keep" }));
    expect(screen.queryByRole("group", { name: "Revoke HRIS sync?" })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Revoke HRIS sync" }));
  });

  it("keeps the create form closed until New key, and Cancel closes it again", async () => {
    mocked.list.mockResolvedValue([]);
    render(<ApiKeysCard />);
    await screen.findByText("No keys yet.");
    expect(screen.queryByLabelText("Key name")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create key" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "New key" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Key name"));
    await userEvent.type(screen.getByLabelText("Key name"), "Draft");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Key name")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "New key" }));

    await userEvent.click(screen.getByRole("button", { name: "New key" }));
    expect(screen.getByLabelText("Key name")).toHaveValue("");
  });

  it("shows a rejected name next to the field, not as a raw server message", async () => {
    mocked.list.mockResolvedValue([]);
    mocked.create.mockRejectedValueOnce(
      new ApiError(422, "String should have at most 100 characters", [
        { loc: ["body", "name"], msg: "String should have at most 100 characters" },
      ]),
    );
    render(<ApiKeysCard />);
    await userEvent.click(await screen.findByRole("button", { name: "New key" }));
    await userEvent.type(screen.getByLabelText("Key name"), "Zapier");
    await userEvent.click(screen.getByRole("button", { name: "Create key" }));
    const input = screen.getByLabelText("Key name");
    await vi.waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
    expect(input).toHaveAccessibleDescription("Give the key a name of up to 100 characters.");
    expect(screen.queryByText("String should have at most 100 characters")).not.toBeInTheDocument();
  });

  it("rotates a key, shows the new secret once and states the 24 hour overlap", async () => {
    const stops = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    mocked.list.mockResolvedValueOnce([live]).mockResolvedValue([
      { ...live, id: "k10", prefix: "gk_new_12345" },
      { ...live, revoked_at: stops },
    ]);
    mocked.rotate.mockResolvedValue({
      ...live,
      id: "k10",
      prefix: "gk_new_12345",
      secret: "gk_new_SECRETSECRET",
    });
    render(<ApiKeysCard />);
    expect(
      await screen.findByText(/old one keeps working for 24 hours/),
    ).toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole("button", { name: "Rotate HRIS sync" }),
    );

    expect(mocked.rotate).toHaveBeenCalledWith("k9");
    expect(await screen.findByText("gk_new_SECRETSECRET")).toBeInTheDocument();
    expect(
      screen.getByText(/old key keeps working for 24 hours, then stops/),
    ).toBeInTheDocument();
    // both keys listed during the overlap: the old one is not struck through
    const oldRow = (await screen.findByText(/old key, stops/)).closest(
      "li",
    ) as HTMLElement;
    expect(within(oldRow).getByText("gk_live_ef56")).toBeInTheDocument();
    expect(within(oldRow).getByText("HRIS sync")).not.toHaveClass(
      "line-through",
    );
    expect(
      within(oldRow).queryByRole("button", { name: "Rotate HRIS sync" }),
    ).toBeNull();
    expect(
      within(oldRow).getByRole("button", { name: "Revoke HRIS sync" }),
    ).toBeInTheDocument();
    const newRow = screen
      .getByText("gk_new_12345")
      .closest("li") as HTMLElement;
    expect(
      within(newRow).getByRole("button", { name: "Rotate HRIS sync" }),
    ).toBeInTheDocument();
  });

  it("strikes a key through once its overlap has ended", async () => {
    mocked.list.mockResolvedValue([
      { ...live, revoked_at: "2026-10-02T10:00:00Z" },
    ]);
    render(<ApiKeysCard />);
    expect(await screen.findByText("HRIS sync")).toHaveClass("line-through");
    expect(screen.getByText(/revoked/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Rotate HRIS sync" }),
    ).toBeNull();
  });
});

describe("ApiKeysCard in German", () => {
  const keys: ApiKey[] = [
    {
      id: "k1",
      name: "Zapier",
      prefix: "gk_live_ab12",
      scope: "read",
      created_at: "2026-10-01T10:00:00Z",
      last_used_at: null,
      revoked_at: null,
    },
    {
      id: "k2",
      name: "Old script",
      prefix: "gk_live_cd34",
      scope: "write",
      created_at: "2026-09-01T10:00:00Z",
      last_used_at: "2026-09-10T10:00:00Z",
      revoked_at: "2026-10-05T10:00:00Z",
    },
  ];

  const renderGerman = () =>
    render(
      <LocaleProvider>
        <ApiKeysCard />
      </LocaleProvider>,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("ganek.admin.locale", "de");
  });
  afterEach(() => window.localStorage.clear());

  it("renders the form, the list and German dates", async () => {
    mocked.list.mockResolvedValue(keys);
    renderGerman();
    const card = screen.getByTestId("api-keys-card");
    expect(within(card).getByText("API-Schlüssel")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Neuer Schlüssel" }));
    expect(card).toHaveTextContent("read listet Bewerbungen auf");
    expect(within(card).getByText("write", { selector: "p > span" })).toHaveClass("font-mono");
    expect(screen.getByLabelText("Name des Schlüssels")).toBeInTheDocument();
    expect(screen.getByLabelText("Berechtigung")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Schlüssel erstellen" })).toBeInTheDocument();
    expect(await screen.findByText("zuletzt verwendet: nie")).toBeInTheDocument();
    expect(screen.getByText("widerrufen am 5. Okt.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Zapier widerrufen" }));
    expect(screen.getByRole("group", { name: "Zapier widerrufen?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Schlüssel widerrufen" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Behalten" })).toBeInTheDocument();
  });

  it("shows the German empty state and the one-time secret", async () => {
    mocked.list.mockResolvedValue([]);
    mocked.create.mockResolvedValue({ ...keys[0], secret: "gk_live_SECRET" });
    renderGerman();
    expect(await screen.findByText("Noch keine Schlüssel.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Neuer Schlüssel" }));
    await userEvent.type(screen.getByLabelText("Name des Schlüssels"), "Zapier");
    await userEvent.click(screen.getByRole("button", { name: "Schlüssel erstellen" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Zapier ist bereit. Kopieren Sie den Schlüssel jetzt",
    );
    expect(screen.getByRole("button", { name: "API-Schlüssel kopieren" })).toHaveTextContent(
      "Kopieren",
    );
    await userEvent.click(screen.getByRole("button", { name: "Ich habe ihn gespeichert" }));
    expect(screen.queryByText("gk_live_SECRET")).not.toBeInTheDocument();
  });
});

describe("ApiKeysCard while loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mocked.list.mockReturnValue(new Promise<never>(() => {}));
  });

  afterEach(() => window.localStorage.clear());

  it("a first visit reserves the one-line empty state", () => {
    render(<ApiKeysCard />);
    const skeleton = screen.getByTestId("api-keys-card").querySelector('[aria-busy="true"]');
    expect(skeleton).toHaveStyle({ height: "18px" });
  });

  it("holds the list height of the last visit", () => {
    window.localStorage.setItem("ganek.reserve.developers-api-keys.l", "92");
    render(<ApiKeysCard />);
    const skeleton = screen.getByTestId("api-keys-card").querySelector('[aria-busy="true"]');
    expect(skeleton).toHaveStyle({ height: "92px" });
  });
});
