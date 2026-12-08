"use client";

import { useEffect, useState, type ReactNode } from "react";

import { Check, TriangleAlert } from "lucide-react";

import { BrandingPreview, BrandingPreviewCompact } from "@/components/BrandingPreview";
import { CopyButton } from "@/components/CopyButton";
import { CustomDomainCard } from "@/components/CustomDomainCard";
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
  parseHex,
  readableOn,
  type BrandRadius,
} from "@/lib/brand";

/** Branding settings, handoff screen 10: brand color with a contrast readout
 * that tests what candidates see (button text, brand as link text per theme,
 * button fill against the card surface at the 3:1 non-text rule), corner
 * radius picker, careers domain, and a live candidate-surface preview built
 * from the real careers pieces (components/BrandingPreview.tsx): sticky in
 * the side column on desktop, a compact light / dark strip under the colour
 * field on phones.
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

const labelCls = "text-[13.5px] font-semibold";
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

export default function BrandingPage() {
  const { t, locale } = useLocale();
  const [company, setCompany] = useState<CompanyAdmin | null>(null);
  const [color, setColor] = useState<string>(DEFAULT_BRAND);
  const [radius, setRadius] = useState<BrandRadius>("default");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);

  useEffect(() => {
    companyApi
      .get()
      .then((data) => {
        setCompany(data);
        setColor(data.theme.primary_color ?? DEFAULT_BRAND);
        setRadius(data.theme.radius ?? "default");
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : t("branding.loadFailed")),
      );
    // load once on mount; a language switch only re-labels what is on screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const validColor = parseHex(color) !== null;
  const previewColor = validColor ? color : DEFAULT_BRAND;
  const foreground = brandForeground(previewColor);
  // the same helpers brandStyle() feeds to candidate pages, so the readout
  // reports what candidates get, not a check of the fill alone
  const textContrast = contrastRatio(previewColor, foreground) ?? 0;
  const textOk = textContrast >= AA_TEXT;
  const linkLight = readableOn(previewColor, SURFACE_LIGHT);
  const linkDark = readableOn(previewColor, SURFACE_DARK);
  const fillLight = contrastRatio(previewColor, SURFACE_LIGHT) ?? 0;
  const fillDark = contrastRatio(previewColor, SURFACE_DARK) ?? 0;
  const intlLocale = dateLocale(locale);
  const fillLabel = (ratio: number) =>
    ratio >= AA_NON_TEXT
      ? formatRatio(ratio, intlLocale)
      : `${formatRatio(ratio, intlLocale)} - ${t("branding.tooLow")}`;

  async function save() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const updated = await companyApi.updateBranding({
        primary_color: color === DEFAULT_BRAND ? null : color,
        radius: radius === "default" ? null : radius,
      });
      setCompany(updated);
      setNotice(t("branding.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("branding.saveFailed"));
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

  async function removeLogo() {
    setError(null);
    setNotice(null);
    setLogoBusy(true);
    try {
      setCompany(await companyApi.removeLogo());
      setNotice(t("branding.logoRemoved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("branding.logoRemoveFailed"));
    } finally {
      setLogoBusy(false);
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
          <div className="card flex items-center gap-4 p-4">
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
              <p className={labelCls}>{t("branding.logo")}</p>
              <p className={hintCls}>{t("branding.logoHint")}</p>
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
            <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-edge bg-surface px-3 text-[13px] font-medium text-g700 hover:bg-muted-fill">
              {logoBusy ? "…" : company.logo_url ? t("branding.replace") : t("branding.upload")}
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

          {company.description.trim().length > HERO_STATEMENT_CHAR_LIMIT ? (
            <p role="note" className={`card p-4 ${hintCls}`}>
              {t("branding.headlineHint", {
                count: company.description.trim().length,
                limit: HERO_STATEMENT_CHAR_LIMIT,
              })}
            </p>
          ) : null}

          <div className="card space-y-3 p-4">
            <div>
              <p className={labelCls}>{t("branding.color")}</p>
              <p className={hintCls}>{t("branding.colorHint")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="color"
                aria-label={t("branding.colorPicker")}
                value={validColor ? color : DEFAULT_BRAND}
                onChange={(event) => setColor(event.target.value)}
                className="h-9 w-12 cursor-pointer rounded-md border border-edge bg-transparent p-1"
              />
              <input
                type="text"
                aria-label={t("branding.colorHex")}
                value={color}
                onChange={(event) => setColor(event.target.value.trim())}
                spellCheck={false}
                className="h-9 w-28 rounded-md border border-edge bg-transparent px-3 font-mono text-[13px] outline-none focus:border-g400"
              />
              {validColor ? null : (
                <span className="inline-flex h-6 items-center rounded-full border border-edge bg-muted-fill px-2 text-[11.5px] font-medium text-g500">
                  {t("branding.enterHex")}
                </span>
              )}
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

          <div className="card space-y-3 p-4">
            <p className={labelCls}>{t("branding.radius")}</p>
            <div
              role="radiogroup"
              aria-label={t("branding.radius")}
              className="inline-flex rounded-md border border-edge p-0.5"
            >
              {RADIUS_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={radius === option.value}
                  onClick={() => setRadius(option.value)}
                  className={`inline-flex h-7 items-center rounded-[6px] px-3 text-[12.5px] font-medium ${
                    radius === option.value
                      ? "bg-inverse text-inverse-foreground"
                      : "text-g500 hover:text-g700"
                  }`}
                >
                  {t(option.label)}
                </button>
              ))}
            </div>
          </div>

          <div className="card flex items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className={labelCls}>{t("branding.careersPage")}</p>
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
          </div>

          <CustomDomainCard />

          <button
            type="button"
            onClick={save}
            disabled={busy || !validColor}
            className="inline-flex h-9 items-center rounded-md bg-accent px-4 text-[13.5px] font-semibold text-white hover:brightness-[0.94] disabled:opacity-50"
          >
            {busy ? "…" : t("branding.save")}
          </button>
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
