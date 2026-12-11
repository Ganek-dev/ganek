"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { Check, ExternalLink, Loader2, TriangleAlert } from "lucide-react";

import { BrandingPreview, BrandingPreviewCompact } from "@/components/BrandingPreview";
import { CopyButton } from "@/components/CopyButton";
import { CustomDomainCard } from "@/components/CustomDomainCard";
import { TOAST_MS } from "@/components/Toast";
import { UnsavedChangesGuard } from "@/components/UnsavedChangesGuard";
import { HERO_STATEMENT_CHAR_LIMIT } from "@/components/careers";
import { companyApi, type CompanyAdmin } from "@/lib/api";
import { careersDisplay, careersUrl } from "@/lib/careers";
import { dateLocale, richText, useLocale } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";
import {
  AA_NON_TEXT,
  AA_TEXT,
  DEFAULT_BRAND,
  SURFACE_DARK,
  SURFACE_LIGHT,
  brandForeground,
  contrastRatio,
  darkFill,
  normalizeHex,
  readableOn,
  type BrandRadius,
} from "@/lib/brand";

/** Branding settings, handoff screen 10. Two kinds of card: the Theme card
 * (brand color with a contrast readout that tests what candidates see,
 * suggested colors, corner radius) waits for its own Save, disabled until
 * something changed, with a Reset link and a leave warning (the same rule
 * as the job form, decision 2026-12-08). Logo and domain apply at once:
 * logo Remove offers Undo for a few seconds before the server hears of
 * it, domain Remove asks first and names what breaks (CustomDomainCard).
 *
 * The live candidate-surface preview (components/BrandingPreview.tsx) is
 * built from the real careers pieces: sticky in the side column on desktop,
 * a compact light / dark strip inside the Theme card on phones.
 *
 * Admin copy reads the catalog (board card "Admin UI multi-language"); the
 * preview's own sample copy (job titles, "Apply for this position") stays
 * English because it shows what candidates see, and candidate pages are not
 * translated yet. */

const RADIUS_OPTIONS: { value: BrandRadius; label: MessageKey }[] = [
  { value: "sharp", label: "branding.radiusSharp" },
  { value: "default", label: "branding.radiusDefault" },
  { value: "round", label: "branding.radiusRound" },
];

/** Suggested brand colors. Every one passes all three readout rows: button
 * text at AA (4.5:1) and the button fill at 3:1 against both the light and
 * the dark candidate surface. Picked from the Tailwind 600-700 ramps and
 * checked with the same helpers the readout uses; a swatch that fails one
 * row must not be offered. */
const SWATCHES: { hex: string; label: MessageKey }[] = [
  { hex: "#2563eb", label: "branding.swatchBlue" },
  { hex: "#0f766e", label: "branding.swatchTeal" },
  { hex: "#15803d", label: "branding.swatchGreen" },
  { hex: "#c2410c", label: "branding.swatchOrange" },
  { hex: "#7c3aed", label: "branding.swatchPurple" },
  { hex: "#db2777", label: "branding.swatchPink" },
];

/** How long "Logo removed - Undo" stays up before the server hears of it. */
const LOGO_UNDO_MS = TOAST_MS;

const hintCls = "text-[12.5px] leading-[18px] text-g500";

/** "7.1:1", floored to one decimal so a value never reads as passing a
 * threshold it misses (4.48 prints 4.4:1, not 4.5:1). */
function formatRatio(ratio: number, intlLocale: string): string {
  const floored = Math.floor(ratio * 10) / 10;
  return `${floored.toLocaleString(intlLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}:1`;
}

function Swatch({ hex }: { hex: string }) {
  return (
    <span className="inline-flex items-center gap-1 align-middle font-mono">
      <span
        aria-hidden
        className="inline-block h-3 w-3 rounded-sm border border-edge"
        style={{ background: hex }}
      />
      {hex}
    </span>
  );
}

function ReadoutRow({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li
      className={`flex items-start gap-1.5 ${
        ok ? "text-g700" : "text-amber-700 dark:text-amber-300"
      }`}
    >
      {ok ? (
        <Check aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
      ) : (
        <TriangleAlert aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      )}
      <span>{children}</span>
    </li>
  );
}

interface Theme {
  color: string;
  radius: BrandRadius;
}

function themeOf(company: CompanyAdmin): Theme {
  return {
    color: company.theme.primary_color ?? DEFAULT_BRAND,
    radius: company.theme.radius ?? "default",
  };
}

export default function BrandingPage() {
  const { t, locale } = useLocale();
  const [company, setCompany] = useState<CompanyAdmin | null>(null);
  // what the server has, so Save and the leave warning know when the card
  // is back at its starting values
  const [saved, setSaved] = useState<Theme>({ color: DEFAULT_BRAND, radius: "default" });
  const [color, setColor] = useState<string>(DEFAULT_BRAND);
  const [radius, setRadius] = useState<BrandRadius>("default");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [themeError, setThemeError] = useState<string | null>(null);
  const [themeNotice, setThemeNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  // a logo taken off the card but not yet off the server
  const [pendingLogo, setPendingLogo] = useState<string | null>(null);
  const removalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const colorId = useId();
  const radiusId = useId();

  useEffect(() => {
    companyApi
      .get()
      .then((data) => {
        setCompany(data);
        const theme = themeOf(data);
        setSaved(theme);
        setColor(theme.color);
        setRadius(theme.radius);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : t("branding.loadFailed")),
      );
    // load once on mount; a language switch only re-labels what is on screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // leaving the page commits a removal still in its Undo window
  useEffect(
    () => () => {
      if (removalTimer.current !== null) {
        clearTimeout(removalTimer.current);
        removalTimer.current = null;
        void companyApi.removeLogo().catch(() => {
          // the next visit shows the logo again; nothing else to do here
        });
      }
    },
    [],
  );

  const normalizedColor = normalizeHex(color);
  const validColor = normalizedColor !== null;
  const previewColor = normalizedColor ?? DEFAULT_BRAND;
  const foreground = brandForeground(previewColor);
  // the same helpers brandStyle() feeds to candidate pages, so the readout
  // reports what candidates get, not a check of the fill alone; the default
  // brand has its own light fill on dark surfaces (lib/brand.ts darkFill)
  const fillOnDark = darkFill(previewColor);
  const textContrast = Math.min(
    contrastRatio(previewColor, foreground) ?? 0,
    contrastRatio(fillOnDark, brandForeground(fillOnDark)) ?? 0,
  );
  const textOk = textContrast >= AA_TEXT;
  const linkLight = readableOn(previewColor, SURFACE_LIGHT);
  const linkDark = readableOn(previewColor, SURFACE_DARK);
  const fillLight = contrastRatio(previewColor, SURFACE_LIGHT) ?? 0;
  const fillDark = contrastRatio(fillOnDark, SURFACE_DARK) ?? 0;
  const intlLocale = dateLocale(locale);
  const fillLabel = (ratio: number) =>
    ratio >= AA_NON_TEXT
      ? formatRatio(ratio, intlLocale)
      : `${formatRatio(ratio, intlLocale)} - ${t("branding.tooLow")}`;

  // dirty compares normalized colors, so "#E4572E" blurred to "#e4572e" is
  // not a change; a half-typed value is one until it is put back
  const dirty =
    (normalizedColor ?? color) !== (normalizeHex(saved.color) ?? saved.color) ||
    radius !== saved.radius;
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  // read at the moment of leaving, so a card put back to its saved values
  // never prompts
  const isDirty = useCallback(() => dirtyRef.current, []);
  // nothing stored yet: the owner sees the default theme and can keep it,
  // which stores the choice so the setup checklist ticks the branding step
  const themeUnset =
    company !== null && !company.theme.primary_color && !company.theme.radius;

  function changeColor(next: string) {
    setColor(next);
    setThemeNotice(null);
    setThemeError(null);
  }

  function changeRadius(next: BrandRadius) {
    setRadius(next);
    setThemeNotice(null);
    setThemeError(null);
  }

  function reset() {
    setColor(saved.color);
    setRadius(saved.radius);
    setThemeNotice(null);
    setThemeError(null);
  }

  async function save() {
    if (normalizedColor === null) return;
    await storeTheme(
      {
        primary_color: normalizedColor === DEFAULT_BRAND ? null : normalizedColor,
        radius: radius === "default" ? null : radius,
      },
      "branding.saved",
    );
  }

  /** "Keep default": an explicit "default" radius is a stored choice that
   * looks exactly like no choice on candidate pages. */
  async function keepDefault() {
    await storeTheme({ primary_color: null, radius: "default" }, "branding.keptDefault");
  }

  async function storeTheme(
    patch: { primary_color: string | null; radius: BrandRadius | null },
    doneKey: MessageKey,
  ) {
    setThemeError(null);
    setThemeNotice(null);
    setBusy(true);
    try {
      const updated = await companyApi.updateBranding(patch);
      setCompany(updated);
      const theme = themeOf(updated);
      setSaved(theme);
      setColor(theme.color);
      setRadius(theme.radius);
      setThemeNotice(t(doneKey));
    } catch (err) {
      setThemeError(err instanceof Error ? err.message : t("branding.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function uploadLogo(file: File) {
    setError(null);
    setNotice(null);
    if (file.size > 2 * 1024 * 1024) {
      setError(t("branding.logoTooLarge"));
      return;
    }
    // a new logo replaces the one still in its Undo window: the upload
    // overwrites it on the server, so the removal has nothing left to do
    if (removalTimer.current !== null) {
      clearTimeout(removalTimer.current);
      removalTimer.current = null;
      setPendingLogo(null);
    }
    setLogoBusy(true);
    try {
      setCompany(await companyApi.uploadLogo(file));
      setNotice(t("branding.logoUpdated"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("branding.logoUploadFailed"));
    } finally {
      setLogoBusy(false);
    }
  }

  /** Remove takes the logo off the card at once and tells the server after
   * the Undo window; Undo inside it costs nothing because nothing was sent. */
  function removeLogo() {
    if (company === null || company.logo_url === null) return;
    const url = company.logo_url;
    setError(null);
    setNotice(null);
    setCompany({ ...company, logo_url: null });
    setPendingLogo(url);
    removalTimer.current = setTimeout(() => {
      removalTimer.current = null;
      void commitLogoRemoval(url);
    }, LOGO_UNDO_MS);
  }

  async function commitLogoRemoval(url: string) {
    setLogoBusy(true);
    try {
      setCompany(await companyApi.removeLogo());
      setPendingLogo(null);
    } catch (err) {
      // the logo is still on the server, so it comes back on the card
      setPendingLogo(null);
      setCompany((current) => (current === null ? current : { ...current, logo_url: url }));
      setError(err instanceof Error ? err.message : t("branding.logoRemoveFailed"));
    } finally {
      setLogoBusy(false);
    }
  }

  function undoLogoRemoval() {
    if (removalTimer.current !== null) {
      clearTimeout(removalTimer.current);
      removalTimer.current = null;
    }
    const url = pendingLogo;
    setPendingLogo(null);
    if (url !== null) {
      setCompany((current) => (current === null ? current : { ...current, logo_url: url }));
    }
  }

  if (company === null) {
    return (
      <section className="space-y-4">
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : (
          <div aria-busy="true" className="space-y-2">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-lg bg-muted-fill" />
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <UnsavedChangesGuard
        isDirty={isDirty}
        labels={{
          title: t("unsaved.title"),
          body: t("unsaved.body"),
          stay: t("unsaved.stay"),
          leave: t("unsaved.leave"),
        }}
      />
      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
          {notice}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <div className="card space-y-3 p-4">
            <div className="flex items-center gap-4">
              {company.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element -- served by our own API, host unknown at build time
                <img
                  src={company.logo_url}
                  alt={t("branding.logoAlt")}
                  className="h-12 w-12 shrink-0 rounded-lg border border-edge bg-surface object-contain"
                />
              ) : (
                <div
                  aria-hidden
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-lg font-bold"
                  style={{ background: previewColor, color: foreground }}
                >
                  {company.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h2 className="card-title">{t("branding.logo")}</h2>
                <p className={hintCls}>{t("branding.logoHint")}</p>
                <p className="text-[11.5px] leading-4 text-g500">{t("branding.logoHintMore")}</p>
              </div>
              {company.logo_url ? (
                <button
                  type="button"
                  disabled={logoBusy}
                  onClick={removeLogo}
                  className="inline-flex h-8 items-center rounded-md px-2 text-[13px] font-medium text-red-600 hover:bg-muted-fill disabled:opacity-50 dark:text-red-400"
                >
                  {t("branding.remove")}
                </button>
              ) : null}
              <label
                aria-busy={logoBusy || undefined}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
              >
                {logoBusy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
                {company.logo_url ? t("branding.replace") : t("branding.upload")}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg"
                  disabled={logoBusy}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) uploadLogo(file);
                  }}
                  className="sr-only"
                />
              </label>
            </div>
            {pendingLogo !== null ? (
              <p role="status" className="flex flex-wrap items-center gap-2 text-[13px] text-g700">
                <span>{t("branding.logoRemoved")}</span>
                <button
                  type="button"
                  onClick={undoLogoRemoval}
                  className="font-semibold text-accent-text underline-offset-2 hover:underline"
                >
                  {t("branding.undo")}
                </button>
              </p>
            ) : null}
          </div>

          {company.description.trim().length > HERO_STATEMENT_CHAR_LIMIT ? (
            <p role="note" className={`card p-4 ${hintCls}`}>
              {t("branding.headlineHint", {
                count: company.description.trim().length,
                limit: HERO_STATEMENT_CHAR_LIMIT,
              })}
            </p>
          ) : null}

          <div className="card space-y-4 p-4">
            <div>
              <h2 className="card-title">{t("branding.theme")}</h2>
              <p className={hintCls}>{t("branding.themeHint")}</p>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor={colorId} className="text-[13px] font-medium text-g700">
                  {t("branding.color")}
                </label>
                <p className={hintCls}>{t("branding.colorHint")}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="color"
                  aria-label={t("branding.colorPicker")}
                  value={previewColor}
                  onChange={(event) => changeColor(event.target.value)}
                  className="h-9 w-12 cursor-pointer rounded-md border border-edge bg-transparent p-1"
                />
                <input
                  id={colorId}
                  type="text"
                  value={color}
                  onChange={(event) => changeColor(event.target.value)}
                  onBlur={() => {
                    if (normalizedColor !== null && normalizedColor !== color) {
                      setColor(normalizedColor);
                    }
                  }}
                  spellCheck={false}
                  autoCapitalize="none"
                  className="h-9 w-28 rounded-md border border-edge bg-transparent px-3 font-mono text-[13px] outline-none focus:border-g400"
                />
                {validColor ? null : (
                  <span className="inline-flex h-6 items-center rounded-full border border-edge bg-muted-fill px-2 text-[11.5px] font-medium text-g500">
                    {t("branding.enterHex")}
                  </span>
                )}
              </div>
              <div
                role="group"
                aria-label={t("branding.swatches")}
                className="flex flex-wrap items-center gap-2"
              >
                {SWATCHES.map((swatch) => {
                  const selected = normalizedColor === swatch.hex;
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      aria-label={`${t(swatch.label)} ${swatch.hex}`}
                      aria-pressed={selected}
                      onClick={() => changeColor(swatch.hex)}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-md border border-edge ${
                        selected ? "ring-2 ring-foreground ring-offset-2 ring-offset-surface" : ""
                      }`}
                      style={{ background: swatch.hex }}
                    >
                      {selected ? <Check aria-hidden className="h-3.5 w-3.5 text-white" /> : null}
                    </button>
                  );
                })}
              </div>
              <ul aria-label={t("branding.readout")} className="space-y-1.5 text-[12.5px] leading-[18px]">
                <ReadoutRow ok={textOk}>
                  {t(textOk ? "branding.buttonTextOk" : "branding.buttonTextLow", {
                    ratio: formatRatio(textContrast, intlLocale),
                  })}
                </ReadoutRow>
                <ReadoutRow ok>
                  {richText(t("branding.linkColours"), {
                    light: <Swatch hex={linkLight} />,
                    dark: <Swatch hex={linkDark} />,
                  })}
                </ReadoutRow>
                <ReadoutRow ok={fillLight >= AA_NON_TEXT && fillDark >= AA_NON_TEXT}>
                  {t("branding.buttonStandsOut", {
                    light: fillLabel(fillLight),
                    dark: fillLabel(fillDark),
                  })}
                </ReadoutRow>
              </ul>
              <div className="lg:hidden">
                <BrandingPreviewCompact color={previewColor} radius={radius} />
              </div>
            </div>

            <div className="space-y-2">
              <p id={radiusId} className="text-[13px] font-medium text-g700">
                {t("branding.radius")}
              </p>
              {/* native radios styled as a segmented control: one tab stop,
                  arrow keys move the selection (the browser's radio group) */}
              <div
                role="radiogroup"
                aria-labelledby={radiusId}
                className="inline-flex rounded-md border border-edge p-0.5"
              >
                {RADIUS_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className={`inline-flex h-7 cursor-pointer items-center rounded-[6px] px-3 text-[12.5px] font-medium ${
                      radius === option.value
                        ? "bg-inverse text-inverse-foreground"
                        : "text-g500 hover:text-g700"
                    }`}
                  >
                    <input
                      type="radio"
                      name={radiusId}
                      value={option.value}
                      checked={radius === option.value}
                      onChange={() => changeRadius(option.value)}
                      className="sr-only"
                    />
                    {t(option.label)}
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-divider pt-3">
              <button
                type="button"
                onClick={save}
                disabled={busy || !dirty || !validColor}
                aria-busy={busy || undefined}
                // neutral, so the brand colour is the only colour on this page
                // that changes with the theme
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-inverse px-4 text-[13.5px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
              >
                {busy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : null}
                {t("branding.save")}
              </button>
              {themeUnset && !dirty ? (
                <button
                  type="button"
                  onClick={keepDefault}
                  disabled={busy}
                  className="inline-flex h-9 items-center rounded-md border border-edge bg-surface px-4 text-[13.5px] font-medium text-g700 hover:bg-muted-fill disabled:opacity-50"
                >
                  {t("branding.keepDefault")}
                </button>
              ) : null}
              {dirty ? (
                <>
                  <span className="text-[12.5px] font-medium text-amber-700 dark:text-amber-300">
                    {t("branding.unsaved")}
                  </span>
                  <button
                    type="button"
                    onClick={reset}
                    className="text-[12.5px] font-medium text-g700 underline underline-offset-2 hover:text-foreground"
                  >
                    {t("branding.reset")}
                  </button>
                </>
              ) : null}
              {themeNotice ? (
                <span role="status" className="text-[12.5px] text-emerald-700 dark:text-emerald-400">
                  {themeNotice}
                </span>
              ) : null}
              {themeError ? (
                <span role="alert" className="text-[12.5px] text-red-600 dark:text-red-400">
                  {themeError}
                </span>
              ) : null}
            </div>
          </div>

          <div className="card flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <h2 className="card-title">{t("branding.careersPage")}</h2>
              <p className="mt-1 font-mono text-[13px] text-g700">
                {careersDisplay(company.mode, company.slug, company.careers_domain)}
              </p>
            </div>
            <CopyButton
              text={careersUrl(company.mode, company.slug, company.careers_domain)}
              label={t("branding.copyCareersUrl")}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
              onError={() => setError(t("branding.copyFailed"))}
            />
            <a
              href={careersUrl(company.mode, company.slug, company.careers_domain)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("branding.openCareersLabel")}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill"
            >
              {t("branding.openCareers")}
              <ExternalLink aria-hidden className="h-3 w-3" />
            </a>
          </div>

          <CustomDomainCard />
        </div>

        <aside
          aria-label={t("branding.previewLabel")}
          // sticky with its own scroll: the hero renders at its sm: size in
          // the side column, so on a short laptop screen the ring sits below
          // the fold and would otherwise be out of reach while stuck
          className="hidden self-start lg:sticky lg:top-6 lg:block lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto"
        >
          <BrandingPreview company={company} color={previewColor} radius={radius} />
        </aside>
      </div>
    </section>
  );
}
