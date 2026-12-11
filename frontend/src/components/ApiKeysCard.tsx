"use client";

import { useEffect, useRef, useState } from "react";

import { ExternalLink, KeyRound, Plus } from "lucide-react";

import { SecretRevealBanner } from "@/components/SecretRevealBanner";
import { ApiError, apiKeys, type ApiKey, type ApiKeyCreated, type ApiKeyScope } from "@/lib/api";
import { richText, useLocale } from "@/lib/i18n/locale";
import { INTL_LOCALES } from "@/lib/i18n/messages";
import { useReservedHeight } from "@/lib/reservedHeight";
import { EMBED_DOCS_URL } from "@/lib/share-links";

/** Developers page card (card D4 part A): mint, list and revoke the
 * company's API keys. The secret is readable once, right after creation;
 * the list only ever shows the prefix. Revoked keys stay listed, struck
 * through, so the trail matches the activity log. The create form opens on
 * demand, and the inline revoke confirm takes focus (Keep hands it back to
 * Revoke) so screen readers hear the question. Rotate mints a successor
 * with the same name and scope; the old key's `revoked_at` sits 24 hours
 * ahead, so it is listed as "old key, stops ..." and can still be revoked
 * early until then. */

const inputCls =
  "h-9 rounded-md border-[1.5px] border-edge bg-surface px-3 text-[13px] outline-none focus:border-accent aria-[invalid=true]:border-danger";

/** Row and secondary buttons: 36px tall on phones, compact from `sm` up. */
const rowBtn = "inline-flex h-9 items-center rounded-md text-[12px] sm:h-7";
/** The empty state is one 18px line: what a first visit reserves. */
const EMPTY_LINE_HEIGHT = 18;

export function ApiKeysCard() {
  const { locale, t } = useLocale();
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  // the list holds its height from the last visit while it loads (a first
  // visit reserves the one-line empty state), so the cards below stay put
  const { ref: listRef, reserved: listHeight } = useReservedHeight<HTMLDivElement>(
    "developers-api-keys",
    keys !== null,
    keys,
  );
  // the clock reading of the last load, so render stays pure
  const [loadedAt, setLoadedAt] = useState(0);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<ApiKeyScope>("read");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<ApiKeyCreated | null>(null);
  // the banner names a rotation differently: the old key is still live
  const [rotated, setRotated] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const newKeyRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const revokeRefs = useRef(new Map<string, HTMLButtonElement>());
  // where focus goes after the next render: the open confirm, a Revoke
  // button handed back by Keep, or the New key button after Cancel
  const focusNext = useRef<"confirm" | "newKey" | { revoke: string } | null>(null);

  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    if (target === "confirm") confirmRef.current?.focus();
    else if (target === "newKey") newKeyRef.current?.focus();
    else revokeRefs.current.get(target.revoke)?.focus();
  });

  function reload() {
    apiKeys
      .list()
      .then((list) => {
        setLoadedAt(Date.now());
        setKeys(list);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t("apiKeys.loadFailed")));
  }

  useEffect(reload, []);

  /** Rotated and still inside its 24 hour overlap. */
  function inOverlap(key: ApiKey): boolean {
    return key.revoked_at !== null && new Date(key.revoked_at).getTime() > loadedAt;
  }

  function formatWhen(value: string): string {
    return new Date(value).toLocaleString(INTL_LOCALES[locale], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function formatDate(value: string | null): string {
    if (value === null) return t("apiKeys.never");
    return new Date(value).toLocaleDateString(INTL_LOCALES[locale], {
      month: "short",
      day: "numeric",
    });
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNameError(null);
    setCreateError(null);
    try {
      const key = await apiKeys.create({ name: name.trim(), scope });
      setCreated(key);
      setRotated(false);
      setName("");
      setFormOpen(false);
      reload();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) setNameError(t("apiKeys.nameInvalid"));
      else setCreateError(err instanceof Error ? err.message : t("apiKeys.createFailed"));
    } finally {
      setBusy(false);
    }
  }

  function closeForm() {
    setFormOpen(false);
    setName("");
    setScope("read");
    setNameError(null);
    setCreateError(null);
    focusNext.current = "newKey";
  }

  function openConfirm(id: string) {
    setConfirmId(id);
    focusNext.current = "confirm";
  }

  function keep(id: string) {
    setConfirmId(null);
    focusNext.current = { revoke: id };
  }

  async function handleRotate(id: string) {
    setError(null);
    try {
      const key = await apiKeys.rotate(id);
      setCreated(key);
      setRotated(true);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("apiKeys.rotateFailed"));
    }
  }

  async function handleRevoke(id: string) {
    setError(null);
    try {
      await apiKeys.revoke(id);
      setConfirmId(null);
      if (created?.id === id) setCreated(null);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("apiKeys.revokeFailed"));
    }
  }

  return (
    <div className="card p-4" data-testid="api-keys-card">
      <div className="flex items-center gap-2">
        <KeyRound aria-hidden className="h-4 w-4 text-g500" />
        <h2 className="card-title">{t("apiKeys.title")}</h2>
        <a
          href={`${EMBED_DOCS_URL}#api-keys`}
          target="_blank"
          rel="noreferrer"
          className="ml-auto inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-accent-text hover:underline"
        >
          {t("apiKeys.docs")}
          <ExternalLink aria-hidden className="h-3 w-3" />
        </a>
        {formOpen ? null : (
          <button
            ref={newKeyRef}
            type="button"
            onClick={() => setFormOpen(true)}
            className={`${rowBtn} gap-1.5 border border-edge px-3 text-g700 hover:bg-muted-fill`}
          >
            <Plus aria-hidden className="h-3.5 w-3.5" />
            {t("apiKeys.new")}
          </button>
        )}
      </div>
      <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
        {richText(t("apiKeys.description"), {
          read: <span className="font-mono">read</span>,
          write: <span className="font-mono">write</span>,
        })}{" "}
        {t("apiKeys.overlapHint")}
      </p>

      {created ? (
        <SecretRevealBanner
          key={created.id}
          title={t(rotated ? "apiKeys.rotated" : "apiKeys.created", {
            name: created.name,
          })}
          secret={created.secret}
          copyLabel={t("apiKeys.copyKey")}
          onAcknowledge={() => setCreated(null)}
        />
      ) : null}

      {formOpen ? (
        <form
          onSubmit={handleCreate}
          noValidate
          className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="api-key-name-input" className="text-[12px] text-g500">
              {t("apiKeys.name")}
            </label>
            <input
                id="api-key-name-input"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameError(null);
              }}
              autoFocus
              required
              maxLength={100}
              placeholder="Zapier"
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? "api-key-name-error" : undefined}
              className={`${inputCls} w-full sm:w-44`}
            />
            {nameError ? (
              <span id="api-key-name-error" className="text-[12px] text-danger">
                {nameError}
              </span>
            ) : null}
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-g500">{t("apiKeys.scope")}</span>
            <select
              value={scope}
              onChange={(event) => setScope(event.target.value as ApiKeyScope)}
              className={inputCls}
            >
              <option value="read">read</option>
              <option value="write">write</option>
            </select>
          </label>
          <div className="flex items-center gap-2 sm:mt-[22px]">
            <button
              type="submit"
              disabled={busy || name.trim() === ""}
              className="inline-flex h-9 items-center rounded-md bg-inverse px-3 text-[13px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
            >
              {t("apiKeys.create")}
            </button>
            <button
              type="button"
              onClick={closeForm}
              className="inline-flex h-9 items-center rounded-md px-3 text-[13px] text-g700 hover:bg-muted-fill"
            >
              {t("apiKeys.cancel")}
            </button>
          </div>
          {createError ? (
            <p role="alert" className="text-[12.5px] text-danger sm:basis-full">
              {createError}
            </p>
          ) : null}
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 text-[12.5px] text-danger">
          {error}
        </p>
      ) : null}

      <div ref={listRef} className="mt-3">
      {keys === null ? (
        <div
          aria-busy="true"
          className="animate-pulse rounded-md bg-muted-fill"
          style={{ height: listHeight || EMPTY_LINE_HEIGHT }}
        />
      ) : keys.length === 0 ? (
        <p className="text-[12.5px] leading-[18px] text-g500">{t("apiKeys.empty")}</p>
      ) : (
        <ul className="divide-y divide-divider">
          {keys.map((key) => {
            const overlap = inOverlap(key);
            const revoked = key.revoked_at !== null && !overlap;
            return (
              <li
                key={key.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
              >
                <span
                  className={`text-[13px] font-medium ${revoked ? "text-g500 line-through" : ""}`}
                >
                  {key.name}
                </span>
                <span className="font-mono text-[11.5px] text-g500">
                  {key.prefix}
                </span>
                <span className="rounded-full bg-muted-fill px-2 py-0.5 font-mono text-[11px] text-g600">
                  {key.scope}
                </span>
                <span
                  className={`ml-auto font-mono text-[11px] ${overlap ? "text-amber-700 dark:text-amber-300" : "text-g500"}`}
                >
                  {overlap && key.revoked_at
                    ? t("apiKeys.stopsOn", { date: formatWhen(key.revoked_at) })
                    : revoked
                      ? t("apiKeys.revokedOn", {
                          date: formatDate(key.revoked_at),
                        })
                      : t("apiKeys.lastUsed", {
                          date: formatDate(key.last_used_at),
                        })}
                </span>
                {key.revoked_at === null && confirmId !== key.id ? (
                  <button
                    type="button"
                    aria-label={t("apiKeys.rotateName", { name: key.name })}
                    onClick={() => void handleRotate(key.id)}
                    className={`${rowBtn} border border-edge px-2.5 text-g700 hover:bg-muted-fill`}
                  >
                    {t("apiKeys.rotate")}
                  </button>
                ) : null}
                {revoked ? null : confirmId === key.id ? (
                  <span
                    role="group"
                    aria-label={t("apiKeys.confirmGroup", { name: key.name })}
                    className="flex items-center gap-1.5"
                  >
                    <button
                      ref={confirmRef}
                      type="button"
                      onClick={() => void handleRevoke(key.id)}
                      className={`${rowBtn} bg-red-600 px-2.5 font-semibold text-white hover:bg-red-700`}
                    >
                      {t("apiKeys.revokeConfirm")}
                    </button>
                    <button
                      type="button"
                      onClick={() => keep(key.id)}
                      className={`${rowBtn} border border-edge px-2.5 text-g700`}
                    >
                      {t("apiKeys.keep")}
                    </button>
                  </span>
                ) : (
                  <button
                    ref={(node) => {
                      if (node) revokeRefs.current.set(key.id, node);
                      else revokeRefs.current.delete(key.id);
                    }}
                    type="button"
                    aria-label={t("apiKeys.revokeName", { name: key.name })}
                    onClick={() => openConfirm(key.id)}
                    className={`${rowBtn} border border-edge px-2.5 text-g700 hover:border-red-400 hover:text-red-600`}
                  >
                    {t("apiKeys.revoke")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      </div>
    </div>
  );
}
