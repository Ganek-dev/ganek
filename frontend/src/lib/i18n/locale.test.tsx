import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dateLocale,
  isTranslatedAdminPage,
  LOCALE_STORAGE_KEY,
  LocaleProvider,
  readPreferredLocale,
  readStoredLocale,
  useLocale,
} from "./locale";

function Probe() {
  const { locale, setLocale, t } = useLocale();
  return (
    <button type="button" onClick={() => setLocale(locale === "en" ? "de" : "en")}>
      {t("shell.signOut")}
    </button>
  );
}

describe("LocaleProvider", () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    document.documentElement.lang = "";
  });

  it("defaults to English and switches, storing the choice and leaving the html lang alone", async () => {
    document.documentElement.lang = "en";
    render(
      <LocaleProvider>
        <Probe />
      </LocaleProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.getByRole("button", { name: "Abmelden" })).toBeInTheDocument();
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
    // pages are English until translated: the provider never claims the whole document
    expect(document.documentElement.lang).toBe("en");
  });

  it("knows which admin pages are translated", () => {
    expect(isTranslatedAdminPage("/admin/account")).toBe(true);
    expect(isTranslatedAdminPage("/admin/privacy/")).toBe(true);
    expect(isTranslatedAdminPage("/admin")).toBe(false);
    expect(isTranslatedAdminPage("/admin/jobs")).toBe(false);
    expect(isTranslatedAdminPage("/admin/team")).toBe(true);
    expect(isTranslatedAdminPage("/admin/emails")).toBe(true);
    expect(isTranslatedAdminPage("/admin/billing")).toBe(true);
    expect(isTranslatedAdminPage("/admin/hiring")).toBe(false);
  });

  it("starts from a stored locale and ignores an unknown one", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");
    expect(readStoredLocale()).toBe("de");
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "xx");
    expect(readStoredLocale()).toBe("en");
  });

  it("falls back to English when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readStoredLocale()).toBe("en");
  });

  it("renders English outside a provider", () => {
    render(<Probe />);
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });
});

describe("dateLocale", () => {
  it("is day-first English by default and the admin language otherwise", () => {
    expect(dateLocale("en")).toBe("en-GB");
    expect(dateLocale("de")).toBe("de-DE");
  });
});

describe("readPreferredLocale", () => {
  afterEach(() => {
    window.localStorage.clear();
    delete (navigator as { languages?: unknown }).languages;
  });

  function browser(languages: string[]) {
    Object.defineProperty(navigator, "languages", { value: languages, configurable: true });
  }

  it("prefers the stored choice over the browser language", () => {
    browser(["de-DE"]);
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "en");
    expect(readPreferredLocale()).toBe("en");
  });

  it("takes the first browser language we have when nothing is stored", () => {
    browser(["fr-FR", "de-AT", "en"]);
    expect(readPreferredLocale()).toBe("de");
  });

  it("falls back to English for a browser language we do not have", () => {
    browser(["fr-FR"]);
    expect(readPreferredLocale()).toBe("en");
  });

  it("still reads the browser language when storage throws", () => {
    browser(["de"]);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readPreferredLocale()).toBe("de");
    vi.restoreAllMocks();
  });
});
