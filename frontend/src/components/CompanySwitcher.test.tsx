import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, type CompanySeat } from "@/lib/api";

import { CompanyChip, CompanySwitcher, homeFor, switchErrorKey } from "./CompanySwitcher";

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: { ...original.api, companies: vi.fn(), switchCompany: vi.fn() },
  };
});

const mockedApi = vi.mocked(api);

const ACME: CompanySeat = {
  company_id: "c1",
  name: "Acme",
  slug: "acme",
  role: "admin",
  active: true,
};
const GLOBEX: CompanySeat = {
  company_id: "c2",
  name: "Globex",
  slug: "globex",
  role: "reviewer",
  active: false,
};

describe("CompanySwitcher", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the fallback for a single-seat user", async () => {
    mockedApi.companies.mockResolvedValue([ACME]);
    render(<CompanySwitcher fallback={<span>Acme plain</span>} />);
    await waitFor(() => expect(mockedApi.companies).toHaveBeenCalled());
    expect(screen.getByText("Acme plain")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Company/ })).not.toBeInTheDocument();
  });

  it("lists every seat with its role, the active one selected", async () => {
    mockedApi.companies.mockResolvedValue([ACME, GLOBEX]);
    render(<CompanySwitcher fallback={<span>Acme plain</span>} />);
    const trigger = await screen.findByRole("button", { name: "Company: Acme" });
    expect(trigger).toHaveTextContent("Acme");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument(); // not a native select
    await userEvent.click(trigger);
    const menu = within(await screen.findByRole("menu", { name: "Company: Acme" }));
    expect(menu.getByRole("menuitemradio", { name: "Acme (Admin)" })).toBeChecked();
    expect(menu.getByRole("menuitemradio", { name: "Globex (Reviewer)" })).not.toBeChecked();
    expect(screen.queryByText("Acme plain")).not.toBeInTheDocument();
  });

  it("does not switch on arrow keys, only on Enter", async () => {
    mockedApi.companies.mockResolvedValue([ACME, GLOBEX]);
    mockedApi.switchCompany.mockResolvedValue({
      id: "u1",
      company_id: "c2",
      email: "max@acme.dev",
      role: "reviewer",
      has_password: true,
    });
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<CompanySwitcher navigate={navigate} />);
    (await screen.findByRole("button", { name: "Company: Acme" })).focus();
    await user.keyboard("{ArrowDown}"); // opens the menu on the first seat
    await screen.findByRole("menu");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitemradio", { name: "Globex (Reviewer)" })).toHaveFocus();
    expect(mockedApi.switchCompany).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");
    expect(mockedApi.switchCompany).toHaveBeenCalledWith("c2");
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/review"));
  });

  it("asks nothing when the active company is picked again", async () => {
    mockedApi.companies.mockResolvedValue([ACME, GLOBEX]);
    render(<CompanySwitcher />);
    await userEvent.click(await screen.findByRole("button", { name: "Company: Acme" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Acme (Admin)" }));
    expect(mockedApi.switchCompany).not.toHaveBeenCalled();
  });

  it("switches and hard-navigates to the new seat's home", async () => {
    mockedApi.companies.mockResolvedValue([ACME, GLOBEX]);
    mockedApi.switchCompany.mockResolvedValue({
      id: "u1",
      company_id: "c2",
      email: "max@acme.dev",
      role: "reviewer",
      has_password: true,
    });
    const navigate = vi.fn();
    render(<CompanySwitcher navigate={navigate} />);
    await userEvent.click(await screen.findByRole("button", { name: "Company: Acme" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Globex (Reviewer)" }));
    expect(mockedApi.switchCompany).toHaveBeenCalledWith("c2");
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/review"));
  });

  it("says a refused switch in plain words, never the server's sentence", async () => {
    mockedApi.companies.mockResolvedValue([ACME, GLOBEX]);
    mockedApi.switchCompany.mockRejectedValue(new ApiError(403, "Account suspended: unpaid"));
    const navigate = vi.fn();
    render(<CompanySwitcher navigate={navigate} />);
    const trigger = await screen.findByRole("button", { name: "Company: Acme" });
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Globex (Reviewer)" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "That company's workspace is suspended. Ask its admin or whoever runs this Ganek instance.",
    );
    expect(alert).not.toHaveTextContent(/unpaid|Account suspended/);
    expect(navigate).not.toHaveBeenCalled();
    expect(trigger).not.toBeDisabled();
  });

  it("maps every refusal to catalog copy", () => {
    expect(switchErrorKey(new ApiError(403, "Account suspended: unpaid"))).toBe("switcher.suspended");
    expect(switchErrorKey(new ApiError(404, "Company not found"))).toBe("switcher.noAccess");
    expect(switchErrorKey(new ApiError(500, "boom"))).toBe("switcher.failed");
    expect(switchErrorKey(new TypeError("Failed to fetch"))).toBe("switcher.failed");
  });

  it("shows the logo on the chip, or the first letter without one", () => {
    const { container, rerender } = render(<CompanyChip name="Acme" logoUrl="https://cdn.test/a.png" />);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://cdn.test/a.png");
    expect(container.querySelector("img")).toHaveAttribute("alt", "");
    rerender(<CompanyChip name="Acme" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("AAcme");
  });

  it("stays hidden and asks nothing while impersonating", () => {
    render(<CompanySwitcher impersonating fallback={<span>Acme plain</span>} />);
    expect(mockedApi.companies).not.toHaveBeenCalled();
    expect(screen.getByText("Acme plain")).toBeInTheDocument();
  });

  it("falls back quietly when the seat list fails", async () => {
    mockedApi.companies.mockRejectedValue(new ApiError(500, "boom"));
    render(<CompanySwitcher fallback={<span>Acme plain</span>} />);
    await waitFor(() => expect(mockedApi.companies).toHaveBeenCalled());
    expect(screen.getByText("Acme plain")).toBeInTheDocument();
  });

  it("sends admins and members to /admin, reviewers to /review", () => {
    expect(homeFor("admin")).toBe("/admin");
    expect(homeFor("member")).toBe("/admin");
    expect(homeFor("reviewer")).toBe("/review");
  });
});
