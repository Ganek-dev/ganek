import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, webhooks, type WebhookEndpoint } from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import { TEST_REFRESH_MS, WEBHOOKS_DOCS_URL, WebhooksCard } from "./WebhooksCard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    webhooks: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      rotateSecret: vi.fn(),
      remove: vi.fn(),
      test: vi.fn(),
      deliveries: vi.fn(),
      redeliver: vi.fn(),
    },
  };
});

const mocked = vi.mocked(webhooks);

const hook: WebhookEndpoint = {
  id: "h1",
  name: "Slack",
  url: "https://hooks.slack.com/services/T0/B0/x",
  events: ["application.created", "stage.changed"],
  is_active: true,
  created_at: "2026-10-20T10:00:00Z",
  last_delivery: {
    id: "d1",
    event: "application.created",
    status: "failed",
    attempts: 5,
    last_error: "HTTP 500",
    response_status: 500,
    created_at: "2026-10-23T09:00:00Z",
    delivered_at: null,
  },
};

describe("WebhooksCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.list.mockResolvedValue([hook]);
  });

  it("lists endpoints with their events and last delivery, sends a test, removes", async () => {
    mocked.test.mockResolvedValue({ ...hook.last_delivery!, id: "d2", event: "stage.changed", status: "queued", attempts: 0, last_error: null, response_status: null });
    mocked.remove.mockResolvedValue(undefined);
    render(<WebhooksCard />);
    const row = (await screen.findByText("Slack")).closest("li") as HTMLElement;
    expect(within(row).getByText("https://hooks.slack.com/services/T0/B0/x")).toBeInTheDocument();
    expect(within(row).getByText("application.created")).toBeInTheDocument();
    expect(within(row).getByText(/failed/)).toHaveTextContent("HTTP 500");

    await userEvent.click(within(row).getByRole("button", { name: "Send test to Slack" }));
    await waitFor(() => expect(mocked.test).toHaveBeenCalledWith("h1"));
    expect(await screen.findByText(/sample stage\.changed delivery queued/i)).toBeInTheDocument();

    await userEvent.click(within(row).getByRole("button", { name: "Remove Slack" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove webhook" }));
    await waitFor(() => expect(mocked.remove).toHaveBeenCalledWith("h1"));
  });

  it("moves focus into the remove confirm and Keep hands it back", async () => {
    render(<WebhooksCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Slack" }));
    const group = screen.getByRole("group", { name: "Remove Slack?" });
    expect(document.activeElement).toBe(within(group).getByRole("button", { name: "Remove webhook" }));
    await userEvent.click(within(group).getByRole("button", { name: "Keep" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove Slack" }));
  });

  it("re-reads the list after a test and retires the queued notice", async () => {
    mocked.test.mockResolvedValue({ ...hook.last_delivery!, id: "d5", event: "ping", status: "queued", attempts: 0, last_error: null, response_status: null });
    render(<WebhooksCard />);
    const button = await screen.findByRole("button", { name: "Send test to Slack" });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      fireEvent.click(button);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(screen.getByText(/test delivery queued/i)).toBeInTheDocument();
      mocked.list.mockResolvedValue([
        {
          ...hook,
          last_delivery: { ...hook.last_delivery!, id: "d5", event: "ping", status: "delivered", last_error: null },
        },
      ]);
      await act(async () => {
        vi.advanceTimersByTime(TEST_REFRESH_MS);
        await Promise.resolve();
        await Promise.resolve();
      });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(screen.queryByText(/test delivery queued/i)).not.toBeInTheDocument());
    expect(screen.getByText(/ping delivered/)).toBeInTheDocument();
  });

  it("opens the add form on demand and Cancel closes it again", async () => {
    render(<WebhooksCard />);
    await screen.findByText("Slack");
    expect(screen.queryByLabelText("Endpoint URL")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add webhook" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Webhook name"));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Endpoint URL")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add webhook" }));
  });

  it("keeps the plain test wording for a ping delivery", async () => {
    mocked.test.mockResolvedValue({ ...hook.last_delivery!, id: "d3", event: "ping", status: "queued", attempts: 0, last_error: null, response_status: null });
    render(<WebhooksCard />);
    const row = (await screen.findByText("Slack")).closest("li") as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: "Send test to Slack" }));
    expect(await screen.findByText(/test delivery queued/i)).toBeInTheDocument();
  });

  it("creates an endpoint from name, url and events and shows the secret once", async () => {
    mocked.create.mockResolvedValue({
      ...hook,
      id: "h2",
      name: "Zapier",
      url: "https://hooks.zapier.com/x",
      events: ["quiz.completed"],
      last_delivery: null,
      secret: "whsec_SECRETSECRETSECRETSECRET",
    });
    render(<WebhooksCard />);
    await screen.findByText("Slack");
    await userEvent.click(screen.getByRole("button", { name: "Add webhook" }));
    await userEvent.type(screen.getByLabelText("Webhook name"), "Zapier");
    await userEvent.type(screen.getByLabelText("Endpoint URL"), "https://hooks.zapier.com/x");
    // all three events start checked; keep only quiz.completed
    await userEvent.click(screen.getByLabelText("application.created"));
    await userEvent.click(screen.getByLabelText("stage.changed"));
    await userEvent.click(screen.getByRole("button", { name: "Add webhook" }));

    expect(mocked.create).toHaveBeenCalledWith({
      name: "Zapier",
      url: "https://hooks.zapier.com/x",
      events: ["quiz.completed"],
    });
    expect(await screen.findByText("whsec_SECRETSECRETSECRETSECRET")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy signing secret" })).toBeInTheDocument();
  });

  it("stops an http URL in the client with an inline error", async () => {
    render(<WebhooksCard />);
    await screen.findByText("Slack");
    await userEvent.click(screen.getByRole("button", { name: "Add webhook" }));
    await userEvent.type(screen.getByLabelText("Webhook name"), "Local");
    await userEvent.type(screen.getByLabelText("Endpoint URL"), "http://hooks.example.com/x");
    await userEvent.click(screen.getByRole("button", { name: "Add webhook" }));
    const input = screen.getByLabelText("Endpoint URL");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(
      "Use an https:// address, for example https://hooks.example.com/ganek.",
    );
    expect(input).toHaveFocus();
    expect(mocked.create).not.toHaveBeenCalled();
    await userEvent.type(input, "y");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("maps the server's private-address 422 to the URL field", async () => {
    mocked.create.mockRejectedValueOnce(
      new ApiError(422, "Value error, Webhook URLs must point at a public address"),
    );
    render(<WebhooksCard />);
    await screen.findByText("Slack");
    await userEvent.click(screen.getByRole("button", { name: "Add webhook" }));
    await userEvent.type(screen.getByLabelText("Webhook name"), "Internal");
    await userEvent.type(screen.getByLabelText("Endpoint URL"), "https://10.0.0.5/x");
    await userEvent.click(screen.getByRole("button", { name: "Add webhook" }));
    const input = screen.getByLabelText("Endpoint URL");
    await waitFor(() =>
      expect(input).toHaveAccessibleDescription(
        "Use a public address. Local and private networks cannot be reached.",
      ),
    );
    expect(screen.queryByText(/Value error/)).not.toBeInTheDocument();
  });

  it("edits an endpoint from a pre-filled form", async () => {
    mocked.update.mockResolvedValue({ ...hook, name: "Slack alerts" });
    render(<WebhooksCard />);
    const row = (await screen.findByText("Slack")).closest("li") as HTMLElement;
    await userEvent.click(
      within(row).getByRole("button", { name: "Edit Slack" }),
    );

    const form = screen.getByRole("form", { name: "Edit Slack" });
    expect(within(form).getByLabelText("Webhook name")).toHaveValue("Slack");
    expect(within(form).getByLabelText("Endpoint URL")).toHaveValue(hook.url);
    expect(within(form).getByLabelText("application.created")).toBeChecked();
    expect(within(form).getByLabelText("stage.changed")).toBeChecked();
    expect(within(form).getByLabelText("quiz.completed")).not.toBeChecked();

    const nameInput = within(form).getByLabelText("Webhook name");
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Slack alerts");
    await userEvent.click(within(form).getByLabelText("quiz.completed"));
    await userEvent.click(
      within(form).getByRole("button", { name: "Save changes" }),
    );

    expect(mocked.update).toHaveBeenCalledWith("h1", {
      name: "Slack alerts",
      url: hook.url,
      events: ["application.created", "stage.changed", "quiz.completed"],
    });
    expect(mocked.create).not.toHaveBeenCalled();
    expect(
      await screen.findByText("Slack alerts is updated."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: "Edit Slack" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the https check when editing", async () => {
    render(<WebhooksCard />);
    const row = (await screen.findByText("Slack")).closest("li") as HTMLElement;
    await userEvent.click(
      within(row).getByRole("button", { name: "Edit Slack" }),
    );
    const urlInput = screen.getByLabelText("Endpoint URL");
    await userEvent.clear(urlInput);
    await userEvent.type(urlInput, "http://hooks.example.com/x");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(mocked.update).not.toHaveBeenCalled();
    expect(screen.getByText(/Use an https:\/\/ address/)).toBeInTheDocument();
  });

  it("rotates the signing secret after a confirm and shows the new one once", async () => {
    mocked.rotateSecret.mockResolvedValue({
      ...hook,
      secret: "whsec_ROTATEDROTATED",
    });
    render(<WebhooksCard />);
    const row = (await screen.findByText("Slack")).closest("li") as HTMLElement;
    await userEvent.click(
      within(row).getByRole("button", {
        name: "Rotate the signing secret of Slack",
      }),
    );
    const group = screen.getByRole("group", {
      name: /Rotate the secret of Slack\?/,
    });
    expect(group).toHaveTextContent("Rotate now");
    expect(document.activeElement).toBe(
      within(group).getByRole("button", { name: "Rotate now" }),
    );
    expect(mocked.rotateSecret).not.toHaveBeenCalled();

    await userEvent.click(within(group).getByRole("button", { name: "Keep" }));
    expect(document.activeElement).toBe(
      within(row).getByRole("button", {
        name: "Rotate the signing secret of Slack",
      }),
    );

    await userEvent.click(
      within(row).getByRole("button", {
        name: "Rotate the signing secret of Slack",
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Rotate now" }));
    expect(mocked.rotateSecret).toHaveBeenCalledWith("h1");
    expect(await screen.findByText("whsec_ROTATEDROTATED")).toBeInTheDocument();
    expect(
      screen.getByText(/New signing secret for Slack/),
    ).toBeInTheDocument();
  });
});

describe("WebhooksCard delivery history", () => {
  const delivered = {
    ...hook.last_delivery!,
    id: "d0",
    event: "stage.changed",
    status: "delivered" as const,
    attempts: 1,
    last_error: null,
    response_status: 200,
    created_at: "2026-10-22T09:00:00Z",
    delivered_at: "2026-10-22T09:00:02Z",
  };
  const queued = {
    ...hook.last_delivery!,
    id: "d9",
    status: "queued" as const,
    attempts: 0,
    last_error: null,
    response_status: null,
    created_at: "2026-10-24T09:00:00Z",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocked.list.mockResolvedValue([hook]);
    mocked.deliveries.mockResolvedValue([queued, hook.last_delivery!, delivered]);
  });

  it("links the payload and signature docs and shows a verify example", async () => {
    render(<WebhooksCard />);
    const link = await screen.findByRole("link", { name: /payload and signature docs/i });
    expect(link).toHaveAttribute("href", WEBHOOKS_DOCS_URL);
    expect(WEBHOOKS_DOCS_URL).toBe("https://ganek.dev/api-embed/#webhooks");
    expect(screen.getByText("Check the signature")).toBeInTheDocument();
    expect(screen.getByText(/hmac\.compare_digest/)).toBeInTheDocument();
  });

  it("opens the history newest first with icon and word per status, not colour alone", async () => {
    render(<WebhooksCard />);
    const toggle = await screen.findByRole("button", { name: "Delivery history of Slack" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(mocked.deliveries).toHaveBeenCalledWith("h1"));
    const region = screen.getByRole("region", { name: "Delivery history of Slack" });
    const rows = await within(region).findAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent(/queued.*no response.*application\.created/);
    expect(rows[1]).toHaveTextContent(/failed.*HTTP 500.*application\.created.*HTTP 500/);
    expect(rows[2]).toHaveTextContent(/delivered.*HTTP 200.*stage\.changed/);
    expect(rows[1].querySelector('[data-status-icon="failed"]')).not.toBeNull();
    expect(within(rows[1]).getByText("failed")).toBeInTheDocument();
    expect(rows[2].querySelector('[data-status-icon="delivered"]')).not.toBeNull();
    // a delivery still in flight cannot be redelivered yet
    expect(within(rows[0]).queryByRole("button")).toBeNull();
    expect(within(rows[1]).getByRole("button", { name: /^Redeliver application\.created from / })).toBeInTheDocument();
  });

  it("redelivers one delivery and says it is queued again", async () => {
    mocked.redeliver.mockResolvedValue({ ...queued, id: "d10", event: "stage.changed" });
    render(<WebhooksCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Delivery history of Slack" }));
    const region = screen.getByRole("region", { name: "Delivery history of Slack" });
    const rows = await within(region).findAllByRole("listitem");
    await userEvent.click(within(rows[2]).getByRole("button", { name: /^Redeliver stage\.changed/ }));
    await waitFor(() => expect(mocked.redeliver).toHaveBeenCalledWith("h1", "d0"));
    expect(
      await screen.findByText("stage.changed is queued again; the worker posts it within seconds."),
    ).toBeInTheDocument();
    await waitFor(() => expect(mocked.deliveries.mock.calls.length).toBeGreaterThan(1));
  });

  it("says plainly when redeliveries are rate-limited", async () => {
    mocked.redeliver.mockRejectedValue(new ApiError(429, "Too many requests - please slow down"));
    render(<WebhooksCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Delivery history of Slack" }));
    const region = screen.getByRole("region", { name: "Delivery history of Slack" });
    const rows = await within(region).findAllByRole("listitem");
    await userEvent.click(within(rows[1]).getByRole("button", { name: /^Redeliver/ }));
    expect(await within(region).findByRole("alert")).toHaveTextContent(
      "Too many redeliveries. Wait a minute and try again.",
    );
  });

  it("shows an empty history", async () => {
    mocked.deliveries.mockResolvedValue([]);
    render(<WebhooksCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Delivery history of Slack" }));
    expect(await screen.findByText("No deliveries yet.")).toBeInTheDocument();
  });
});

describe("WebhooksCard in German", () => {
  const renderGerman = () =>
    render(
      <LocaleProvider>
        <WebhooksCard />
      </LocaleProvider>,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("ganek.admin.locale", "de");
    mocked.list.mockResolvedValue([hook]);
  });
  afterEach(() => window.localStorage.clear());

  it("renders the form, the endpoint row and the last delivery in German", async () => {
    renderGerman();
    const row = (await screen.findByText("Slack")).closest("li") as HTMLElement;
    const card = screen.getByTestId("webhooks-card");
    expect(card).toHaveTextContent("Prüfen Sie den Header X-Ganek-Signature");
    expect(within(card).getByText("X-Ganek-Signature")).toHaveClass("font-mono");
    await userEvent.click(screen.getByRole("button", { name: "Webhook hinzufügen" }));
    expect(screen.getByLabelText("Name des Webhooks")).toBeInTheDocument();
    expect(screen.getByLabelText("Endpunkt-URL")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Ereignisse" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Webhook hinzufügen" })).toBeInTheDocument();
    // event names are code and stay as they are; the status and the date are German
    expect(within(row).getByText(/fehlgeschlagen/)).toHaveTextContent(
      /application\.created fehlgeschlagen \(HTTP 500\) · 23\. Okt\./,
    );
    expect(within(row).getByRole("button", { name: "Test an Slack senden" })).toHaveTextContent(
      "Test senden",
    );
    await userEvent.click(within(row).getByRole("button", { name: "Slack entfernen" }));
    expect(screen.getByRole("group", { name: "Slack entfernen?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Webhook entfernen" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Behalten" })).toBeInTheDocument();
  });

  it("shows the German queued notice and the empty state", async () => {
    mocked.test.mockResolvedValue({
      ...hook.last_delivery!,
      id: "d4",
      event: "stage.changed",
      status: "queued",
      attempts: 0,
      last_error: null,
      response_status: null,
    });
    const { unmount } = renderGerman();
    const row = (await screen.findByText("Slack")).closest("li") as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: "Test an Slack senden" }));
    expect(
      await screen.findByText(
        "Beispielzustellung für stage.changed eingereiht; der Worker sendet sie in wenigen Sekunden.",
      ),
    ).toBeInTheDocument();
    unmount();

    mocked.list.mockResolvedValue([]);
    renderGerman();
    expect(await screen.findByText("Noch keine Webhooks.")).toBeInTheDocument();
  });
});

describe("WebhooksCard while loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mocked.list.mockReturnValue(new Promise<never>(() => {}));
  });

  afterEach(() => window.localStorage.clear());

  it("a first visit reserves the one-line empty state", () => {
    render(<WebhooksCard />);
    const skeleton = screen.getByTestId("webhooks-card").querySelector('[aria-busy="true"]');
    expect(skeleton).toHaveStyle({ height: "18px" });
  });

  it("holds the list height of the last visit", () => {
    window.localStorage.setItem("ganek.reserve.developers-webhooks.l", "140");
    render(<WebhooksCard />);
    const skeleton = screen.getByTestId("webhooks-card").querySelector('[aria-busy="true"]');
    expect(skeleton).toHaveStyle({ height: "140px" });
  });
});
