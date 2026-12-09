"use client";

import { useLocale } from "@/lib/i18n/locale";
import { LOCALE_NAMES, LOCALES, isLocale, type MessageKey } from "@/lib/i18n/messages";

/** Account page: the admin UI language for this browser. `headingLevel` 3
 * nests the title under a page subhead. A fully translated surface (the
 * reviewer portal) passes its own description and drops the "not
 * translated yet" note. */
export function LanguageCard({
  headingLevel = 2,
  descriptionKey = "language.description",
  partialNote = true,
}: {
  headingLevel?: 2 | 3;
  descriptionKey?: MessageKey;
  partialNote?: boolean;
}) {
  const { locale, setLocale, t } = useLocale();
  const Title = headingLevel === 3 ? "h3" : "h2";
  return (
    <div className="card p-5">
      <Title className="card-title">{t("language.title")}</Title>
      <p className="mt-0.5 text-[12.5px] text-g500">{t(descriptionKey)}</p>
      <label className="mt-4 flex max-w-[260px] flex-col gap-1.5">
        <span className="text-[13px] font-medium">{t("language.label")}</span>
        <select
          value={locale}
          onChange={(event) => {
            if (isLocale(event.target.value)) setLocale(event.target.value);
          }}
          className="h-9 w-full rounded-md border border-edge bg-transparent px-2.5 text-sm outline-none focus:border-g400"
        >
          {LOCALES.map((code) => (
            <option key={code} value={code} lang={code}>
              {LOCALE_NAMES[code]}
            </option>
          ))}
        </select>
      </label>
      {partialNote && locale !== "en" ? (
        <p className="mt-3 text-[12.5px] text-g500">{t("language.partial")}</p>
      ) : null}
    </div>
  );
}
