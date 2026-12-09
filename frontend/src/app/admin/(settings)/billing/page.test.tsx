import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { billingApi, companyApi, type BillingOut, type PlanOut } from "@/lib/api";
import { LocaleProvider } from "@/lib/i18n/locale";

import BillingSettingsPage from "./page";

let search = "";
const replace = vi.fn();
// next/navigation hands out one router for the page's lifetime
const router = { replace };

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/billing",
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(search),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    companyApi: { ...original.companyApi, plan: vi.fn() },
    billingApi: { get: vi.fn(), checkout: vi.fn(), portal: vi.fn(), startTrial: vi.fn() },
  };
});

const mockedCompany = vi.mocked(companyApi);
const mockedBilling = vi.mocked(billingApi);

function makePlan(over: Partial<PlanOut> = {}): PlanOut {
  return {
    plan: "free",
    billing_enabled: true,
    limits: { max_live_jobs: 1 },
    live_jobs: 1,
    over_limit: false,
    upgrade_url: "http://localhost:3000/admin/billing",
    ...over,
  };
}

function makeBilling(over: Partial<BillingOut> = {}): BillingOut {
  return {
    plan: "free",
    status: null,
    current_period_end: null,
    can_manage: false,
    trial_ends_at: null,
    can_start_trial: false,
    ...over,
  };
}

const assign = vi.fn();

describe("BillingSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search = "";
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, assign },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it("speaks German with German dates when the admin language is German", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    mockedCompany.plan.mockResolvedValue(
      makePlan({ plan: "starter", limits: { max_live_jobs: 5 }, live_jobs: 2 }),
    );
    mockedBilling.get.mockResolvedValue(
      makeBilling({
        plan: "starter",
        status: "past_due",
        current_period_end: "2027-01-15T12:00:00Z",
        can_manage: true,
      }),
    );
    render(
      <LocaleProvider>
        <BillingSettingsPage />
      </LocaleProvider>,
    );

    expect(await screen.findByText("Aktueller Tarif")).toBeInTheDocument();
    expect(screen.getByText("2 von 5 Stellen live")).toBeInTheDocument();
    expect(screen.getByTestId("billing-status")).toHaveTextContent(
      "Abo: Zahlung fehlgeschlagen - Stripe versucht die Karte erneut, verlängert sich am 15.1.2027",
    );
    expect(screen.getByRole("button", { name: "Abrechnung verwalten" })).toBeEnabled();
    expect(screen.queryByText(/Manage billing|Current plan/)).toBeNull();
  });

  it("shows the trial end as a German date with the German days left", async () => {
    window.localStorage.setItem("ganek.admin.locale", "de");
    const ends = new Date(Date.now() + 3 * 86_400_000 - 60_000).toISOString();
    mockedCompany.plan.mockResolvedValue(
      makePlan({ limits: { max_live_jobs: null }, trial_ends_at: ends }),
    );
    mockedBilling.get.mockResolvedValue(makeBilling({ trial_ends_at: ends }));
    render(
      <LocaleProvider>
        <BillingSettingsPage />
      </LocaleProvider>,
    );

    const trial = await screen.findByTestId("billing-trial");
    expect(trial).toHaveTextContent(
      `noch 3 Tage, endet am ${new Date(ends).toLocaleDateString("de-DE")}.`,
    );
    expect(screen.getByTestId("billing-plan")).toHaveTextContent("Team-Testphase");
    expect(screen.getByRole("button", { name: "Team wählen" })).toBeInTheDocument();
  });

  it("opens Stripe Checkout for the chosen plan and interval", async () => {
    mockedCompany.plan.mockResolvedValue(makePlan());
    mockedBilling.get.mockResolvedValue(makeBilling());
    mockedBilling.checkout.mockResolvedValue({ url: "https://checkout.stripe.test/s" });
    const user = userEvent.setup();
    render(<BillingSettingsPage />);

    expect(await screen.findByTestId("billing-plan")).toHaveTextContent("Free");
    expect(screen.getByText("1 of 1 live job")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Yearly"));
    await user.click(screen.getByRole("button", { name: "Choose Team" }));

    expect(mockedBilling.checkout).toHaveBeenCalledWith("team", "year");
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.stripe.test/s"));
    expect(screen.queryByRole("button", { name: "Manage billing" })).toBeNull();
  });

  it("starts the Team trial once and then shows the days left", async () => {
    const ends = new Date(Date.now() + 14 * 86_400_000 - 60_000).toISOString();
    mockedCompany.plan
      .mockResolvedValueOnce(makePlan())
      .mockResolvedValue(makePlan({ limits: { max_live_jobs: null }, trial_ends_at: ends }));
    mockedBilling.get
      .mockResolvedValueOnce(makeBilling({ can_start_trial: true }))
      .mockResolvedValue(makeBilling({ trial_ends_at: ends, can_start_trial: false }));
    mockedBilling.startTrial.mockResolvedValue(
      makeBilling({ trial_ends_at: ends, can_start_trial: false }),
    );
    const user = userEvent.setup();
    render(<BillingSettingsPage />);

    await user.click(await screen.findByRole("button", { name: "Start 14-day Team trial" }));

    expect(mockedBilling.startTrial).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("billing-trial")).toHaveTextContent("14 days left");
    expect(screen.getByTestId("billing-plan")).toHaveTextContent("Team trial");
    expect(screen.queryByRole("button", { name: "Start 14-day Team trial" })).toBeNull();
    // the trial is no card: upgrading stays a separate choice
    expect(screen.getByRole("button", { name: "Choose Team" })).toBeInTheDocument();
  });

  it("hides the trial button once the trial was used", async () => {
    mockedCompany.plan.mockResolvedValue(makePlan());
    mockedBilling.get.mockResolvedValue(makeBilling({ can_start_trial: false }));
    render(<BillingSettingsPage />);

    expect(await screen.findByTestId("billing-plan")).toHaveTextContent("Free");
    expect(screen.queryByRole("button", { name: "Start 14-day Team trial" })).toBeNull();
    expect(screen.queryByTestId("billing-trial")).toBeNull();
  });

  it("shows the refusal when the server says the trial was used", async () => {
    mockedCompany.plan.mockResolvedValue(makePlan());
    mockedBilling.get.mockResolvedValue(makeBilling({ can_start_trial: true }));
    mockedBilling.startTrial.mockRejectedValue(
      new Error("This company has already used its Team trial."),
    );
    const user = userEvent.setup();
    render(<BillingSettingsPage />);

    await user.click(await screen.findByRole("button", { name: "Start 14-day Team trial" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already used its Team trial");
  });

  it("sends a paying company to the Stripe portal", async () => {
    mockedCompany.plan.mockResolvedValue(
      makePlan({ plan: "starter", limits: { max_live_jobs: 5 }, live_jobs: 2 }),
    );
    mockedBilling.get.mockResolvedValue(
      makeBilling({
        plan: "starter",
        status: "past_due",
        current_period_end: "2026-12-08T00:00:00Z",
        can_manage: true,
      }),
    );
    mockedBilling.portal.mockResolvedValue({ url: "https://billing.stripe.test/p" });
    const user = userEvent.setup();
    render(<BillingSettingsPage />);

    expect(await screen.findByTestId("billing-plan")).toHaveTextContent("Starter");
    expect(screen.getByTestId("billing-status")).toHaveTextContent(
      "Payment failed - Stripe retries the card",
    );
    expect(screen.queryByRole("button", { name: "Choose Team" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Manage billing" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://billing.stripe.test/p"));
  });

  it("calls out a failed payment with a button that opens the portal", async () => {
    mockedCompany.plan.mockResolvedValue(makePlan({ plan: "team", limits: { max_live_jobs: null } }));
    mockedBilling.get.mockResolvedValue(
      makeBilling({ plan: "team", status: "past_due", can_manage: true }),
    );
    mockedBilling.portal.mockResolvedValue({ url: "https://billing.stripe.test/card" });
    const user = userEvent.setup();
    render(<BillingSettingsPage />);

    const callout = await screen.findByTestId("billing-past-due");
    expect(callout).toHaveTextContent("The last payment failed");
    await user.click(screen.getByRole("button", { name: "Update card" }));
    expect(mockedBilling.portal).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://billing.stripe.test/card"));
  });

  it("shows no failed-payment callout while the subscription is active", async () => {
    mockedCompany.plan.mockResolvedValue(makePlan({ plan: "starter", limits: { max_live_jobs: 5 } }));
    mockedBilling.get.mockResolvedValue(
      makeBilling({ plan: "starter", status: "active", can_manage: true }),
    );
    render(<BillingSettingsPage />);

    expect(await screen.findByTestId("billing-plan")).toHaveTextContent("Starter");
    expect(screen.queryByTestId("billing-past-due")).toBeNull();
    expect(screen.queryByRole("button", { name: "Update card" })).toBeNull();
  });

  it("says why Manage billing is disabled when no Stripe customer exists", async () => {
    mockedCompany.plan.mockResolvedValue(makePlan({ plan: "team", limits: { max_live_jobs: null } }));
    mockedBilling.get.mockResolvedValue(makeBilling({ plan: "team", can_manage: false }));
    render(<BillingSettingsPage />);

    const manage = await screen.findByRole("button", { name: "Manage billing" });
    expect(manage).toBeDisabled();
    expect(manage).toHaveAccessibleDescription(/No Stripe billing account is linked/);
  });

  it("drops the trial label once no trial day is left", async () => {
    const ended = new Date(Date.now() - 60_000).toISOString();
    mockedCompany.plan.mockResolvedValue(makePlan());
    mockedBilling.get.mockResolvedValue(makeBilling({ trial_ends_at: ended }));
    render(<BillingSettingsPage />);

    expect(await screen.findByTestId("billing-plan")).toHaveTextContent("Free");
    expect(screen.getByTestId("billing-plan")).not.toHaveTextContent("Team trial");
    expect(screen.queryByTestId("billing-trial")).toBeNull();
  });

  it("offers one primary choice when upgrading", async () => {
    mockedCompany.plan.mockResolvedValue(makePlan());
    mockedBilling.get.mockResolvedValue(makeBilling());
    render(<BillingSettingsPage />);

    expect(await screen.findByRole("button", { name: "Choose Team" })).toHaveClass("bg-accent");
    expect(screen.getByRole("button", { name: "Choose Starter" })).not.toHaveClass("bg-accent");
  });

  it("shows the Checkout error and stays on the page", async () => {
    mockedCompany.plan.mockResolvedValue(makePlan());
    mockedBilling.get.mockResolvedValue(makeBilling());
    mockedBilling.checkout.mockRejectedValue(new Error("This company already has a subscription."));
    const user = userEvent.setup();
    render(<BillingSettingsPage />);

    await user.click(await screen.findByRole("button", { name: "Choose Starter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already has a subscription");
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Choose Starter" })).toBeEnabled();
  });

  it("sends the visitor to Branding when the instance has no Stripe", async () => {
    mockedCompany.plan.mockResolvedValue(makePlan({ billing_enabled: false }));
    render(<BillingSettingsPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin/branding"));
    expect(mockedBilling.get).not.toHaveBeenCalled();
    expect(screen.queryByText(/not enabled/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("polls the plan after Checkout until the webhook upgraded it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    search = "checkout=success";
    let upgraded = false; // the webhook lands between two polls
    mockedCompany.plan.mockImplementation(async () =>
      upgraded ? makePlan({ plan: "team", limits: { max_live_jobs: null } }) : makePlan(),
    );
    mockedBilling.get.mockResolvedValue(makeBilling());
    render(<BillingSettingsPage />);

    expect(await screen.findByTestId("billing-waiting")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(screen.getByTestId("billing-plan")).toHaveTextContent("Free");
    expect(screen.getByTestId("billing-waiting")).toBeInTheDocument();
    upgraded = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(screen.getByTestId("billing-plan")).toHaveTextContent("Team");
    expect(screen.queryByTestId("billing-waiting")).toBeNull();
  });

  it("stops polling and says so when the webhook is slow", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    search = "checkout=success";
    mockedCompany.plan.mockResolvedValue(makePlan());
    mockedBilling.get.mockResolvedValue(makeBilling());
    render(<BillingSettingsPage />);

    await screen.findByTestId("billing-waiting");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000 * 15);
    });
    expect(screen.getByTestId("billing-slow")).toBeInTheDocument();
    const calls = mockedCompany.plan.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(mockedCompany.plan.mock.calls.length).toBe(calls);
  });
});
