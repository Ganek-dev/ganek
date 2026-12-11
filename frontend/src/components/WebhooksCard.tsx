"use client";

import { useEffect, useRef, useState } from "react";

import {
  ChevronDown,
  CircleCheck,
  CircleX,
  Clock,
  ExternalLink,
  Plus,
  Webhook,
} from "lucide-react";

import { SecretRevealBanner } from "@/components/SecretRevealBanner";
import {
  ApiError,
  webhooks,
  type WebhookEndpoint,
  type WebhookEndpointCreated,
  type DeliveryStatus,
  type WebhookDelivery,
  type WebhookEvent,
} from "@/lib/api";
import { richText, useLocale } from "@/lib/i18n/locale";
import { INTL_LOCALES, type MessageKey } from "@/lib/i18n/messages";
import { useReservedHeight } from "@/lib/reservedHeight";
import { EMBED_DOCS_URL } from "@/lib/share-links";

/** Developers page card (card D4 part B): register HTTPS endpoints for
 * application.created / stage.changed / quiz.completed, see the last
 * delivery per endpoint, send a realistic sample of the first subscribed
 * event, remove. The signing secret is readable once, right after
 * creation. The add form opens on demand and checks for https:// before
 * the server does; the inline remove confirm takes focus (Keep hands it
 * back to Remove). Edit reopens the same form pre-filled (the secret and
 * the delivery log stay); Rotate secret asks first, because the old secret
 * stops signing at once, then shows the new one once. History opens the
 * last 20 deliveries of one endpoint (status icon and word, HTTP code,
 * event, time, error) with Redeliver on every finished one. The header
 * links the payload and signature docs; a short verify example sits under
 * the description. */

export const WEBHOOKS_DOCS_URL = `${EMBED_DOCS_URL}#webhooks`;

/** Shown under "Check the signature": the docs page has the full version. */
const VERIFY_SNIPPET = `expected = "sha256=" + hmac.new(
    secret.encode(), f"{ts}.".encode() + raw_body, hashlib.sha256
).hexdigest()
ok = hmac.compare_digest(expected, headers["X-Ganek-Signature"])`;

const EVENTS: WebhookEvent[] = ["application.created", "stage.changed", "quiz.completed"];

const inputCls =
  "h-9 rounded-md border-[1.5px] border-edge bg-surface px-3 text-[13px] outline-none focus:border-accent aria-[invalid=true]:border-danger";

/** Row and secondary buttons: 36px tall on phones, compact from `sm` up. */
const rowBtn = "inline-flex h-9 items-center rounded-md text-[12px] sm:h-7";
/** The empty state is one 18px line: what a first visit reserves. */
const EMPTY_LINE_HEIGHT = 18;

/** After "Send test" the worker posts within seconds; one quiet re-read
 * then refreshes the last-delivery line and retires the queued notice. */
export const TEST_REFRESH_MS = 5_000;

/** The server's own rule (services/webhooks.validate_url), minus the
 * private-network check, which only the server can judge. */
function isHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:" && parsed.hostname !== "";
  } catch {
    return false;
  }
}

const STATUS_LABEL: Record<DeliveryStatus, MessageKey> = {
  queued: "webhooks.statusQueued",
  delivered: "webhooks.statusDelivered",
  failed: "webhooks.statusFailed",
};

function formatWhen(value: string, intlLocale: string): string {
  return new Date(value).toLocaleString(intlLocale, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const STATUS_TONE: Record<DeliveryStatus, string> = {
  queued: "text-g500",
  delivered: "text-emerald-700 dark:text-emerald-300",
  failed: "text-danger",
};

/** Status is told by an icon and a word, never by colour alone. */
function StatusIcon({ status }: { status: DeliveryStatus }) {
  const Icon = status === "delivered" ? CircleCheck : status === "failed" ? CircleX : Clock;
  return <Icon aria-hidden data-status-icon={status} className="h-3 w-3 shrink-0" />;
}

function LastDelivery({ delivery }: { delivery: WebhookEndpoint["last_delivery"] }) {
  const { locale, t } = useLocale();
  if (delivery === null) return <span className="text-g500">{t("webhooks.noDeliveries")}</span>;
  return (
    <span className={`inline-flex items-center gap-1 ${STATUS_TONE[delivery.status]}`}>
      <StatusIcon status={delivery.status} />
      {delivery.event} {t(STATUS_LABEL[delivery.status])}
      {delivery.last_error ? ` (${delivery.last_error})` : ""} ·{" "}
      {formatWhen(delivery.created_at, INTL_LOCALES[locale])}
    </span>
  );
}

/** The last deliveries of one endpoint, loaded when opened, each finished
 * one with Redeliver. `onRedelivered` lets the card refresh its rows. */
function DeliveryHistory({
  hook,
  id,
  onRedelivered,
}: {
  hook: WebhookEndpoint;
  id: string;
  onRedelivered: (delivery: WebhookDelivery) => void;
}) {
  const { locale, t } = useLocale();
  const [rows, setRows] = useState<WebhookDelivery[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  function load() {
    webhooks
      .deliveries(hook.id)
      .then((list) => {
        setRows(list);
        setError(null);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : t("webhooks.historyFailed")),
      );
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hook.id]);

  async function handleRedeliver(delivery: WebhookDelivery) {
    setBusyId(delivery.id);
    setError(null);
    try {
      const queued = await webhooks.redeliver(hook.id, delivery.id);
      onRedelivered(queued);
      load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError(t("webhooks.redeliverLimited"));
      else setError(err instanceof Error ? err.message : t("webhooks.redeliverFailed"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      id={id}
      aria-label={t("webhooks.historyName", { name: hook.name })}
      className="mt-1 rounded-md border border-edge px-3 py-2"
    >
      <p className="text-[11.5px] text-g500">{t("webhooks.historyHint")}</p>
      {error ? (
        <p role="alert" className="mt-1 text-[12px] text-danger">
          {error}
        </p>
      ) : null}
      {rows === null ? (
        error ? null : (
          <div aria-busy="true" className="mt-2 h-6 animate-pulse rounded bg-muted-fill" />
        )
      ) : rows.length === 0 ? (
        <p className="mt-1 text-[12px] text-g500">{t("webhooks.historyEmpty")}</p>
      ) : (
        <ul className="mt-1 divide-y divide-divider">
          {rows.map((delivery) => {
            const when = formatWhen(delivery.created_at, INTL_LOCALES[locale]);
            return (
              <li
                key={delivery.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-[11.5px]"
              >
                <span
                  className={`inline-flex w-28 items-center gap-1 font-medium ${STATUS_TONE[delivery.status]}`}
                >
                  <StatusIcon status={delivery.status} />
                  {t(STATUS_LABEL[delivery.status])}
                </span>
                <span className="w-24 font-mono text-g600">
                  {delivery.response_status !== null
                    ? `HTTP ${delivery.response_status}`
                    : t("webhooks.noResponse")}
                </span>
                <span className="font-mono text-g700">{delivery.event}</span>
                <span className="text-g500">{when}</span>
                {delivery.last_error ? (
                  <span className="min-w-0 truncate font-mono text-danger">
                    {delivery.last_error}
                  </span>
                ) : null}
                {delivery.status === "queued" ? null : (
                  <button
                    type="button"
                    disabled={busyId !== null}
                    aria-label={t("webhooks.redeliverName", { event: delivery.event, when })}
                    onClick={() => void handleRedeliver(delivery)}
                    className={`${rowBtn} ml-auto border border-edge px-2.5 text-g700 hover:bg-muted-fill disabled:opacity-50`}
                  >
                    {t("webhooks.redeliver")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The field a FastAPI validation list points at (`loc: ["body", "name"]`). */
function failedField(body: unknown): string | null {
  if (!Array.isArray(body)) return null;
  const loc = (body[0] as { loc?: unknown } | undefined)?.loc;
  return Array.isArray(loc) && typeof loc[1] === "string" ? loc[1] : null;
}

export function WebhooksCard() {
  const { t } = useLocale();
  const [items, setItems] = useState<WebhookEndpoint[] | null>(null);
  // the list holds its height from the last visit while it loads (a first
  // visit reserves the one-line empty state), so the cards below stay put
  const { ref: listRef, reserved: listHeight } = useReservedHeight<HTMLDivElement>(
    "developers-webhooks",
    items !== null,
    items,
  );
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEvent[]>([...EVENTS]);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<WebhookEndpointCreated | null>(null);
  // which row's inline confirm is open, and for what
  const [confirm, setConfirm] = useState<{
    id: string;
    action: "remove" | "rotate";
  } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rotated, setRotated] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState<Set<string>>(() => new Set());
  const [nameError, setNameError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const removeRefs = useRef(new Map<string, HTMLButtonElement>());
  const rotateRefs = useRef(new Map<string, HTMLButtonElement>());
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // where focus goes after the next render: the open confirm, a Remove
  // button handed back by Keep, or the Add webhook button after Cancel
  const focusNext = useRef<
    "confirm" | "add" | { remove: string } | { rotate: string } | null
  >(null);

  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    if (target === "confirm") confirmRef.current?.focus();
    else if (target === "add") addRef.current?.focus();
    else if ("remove" in target) removeRefs.current.get(target.remove)?.focus();
    else rotateRefs.current.get(target.rotate)?.focus();
  });

  function reload(clearNotice = false) {
    webhooks
      .list()
      .then((list) => {
        setItems(list);
        if (clearNotice) setNotice(null);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t("webhooks.loadFailed")));
  }

  useEffect(() => {
    reload();
    return () => {
      if (refreshTimer.current !== null) clearTimeout(refreshTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggle(event: WebhookEvent) {
    setEvents((current) =>
      current.includes(event) ? current.filter((e) => e !== event) : [...current, event],
    );
  }

  function openEdit(hook: WebhookEndpoint) {
    setEditingId(hook.id);
    setName(hook.name);
    setUrl(hook.url);
    setEvents(EVENTS.filter((e) => hook.events.includes(e)));
    setNameError(null);
    setUrlError(null);
    setCreateError(null);
    setConfirm(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingId(null);
    setName("");
    setUrl("");
    setEvents([...EVENTS]);
    setNameError(null);
    setUrlError(null);
    setCreateError(null);
    focusNext.current = "add";
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNameError(null);
    setCreateError(null);
    if (!isHttpsUrl(url)) {
      setUrlError(t("webhooks.urlHttps"));
      urlRef.current?.focus();
      return;
    }
    setUrlError(null);
    setBusy(true);
    const payload = {
      name: name.trim(),
      url: url.trim(),
      events: EVENTS.filter((e) => events.includes(e)),
    };
    try {
      if (editingId !== null) {
        const hook = await webhooks.update(editingId, payload);
        setNotice(t("webhooks.updated", { name: hook.name }));
        setEditingId(null);
      } else {
        const hook = await webhooks.create(payload);
        setCreated(hook);
        setRotated(false);
      }
      setName("");
      setUrl("");
      setEvents([...EVENTS]);
      setFormOpen(false);
      reload();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        // the server's URL guard and the name bounds are the known 422s
        if (/https/i.test(err.detail)) setUrlError(t("webhooks.urlHttps"));
        else if (/public/i.test(err.detail)) setUrlError(t("webhooks.urlPublic"));
        else if (failedField(err.body) === "name") setNameError(t("webhooks.nameInvalid"));
        else setCreateError(err.detail);
        if (/https|public/i.test(err.detail)) urlRef.current?.focus();
      } else {
        const fallback =
          editingId !== null ? "webhooks.updateFailed" : "webhooks.addFailed";
        setCreateError(err instanceof Error ? err.message : t(fallback));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleTest(id: string) {
    setError(null);
    try {
      const delivery = await webhooks.test(id);
      setNotice(
        delivery.event === "ping"
          ? t("webhooks.testQueued")
          : t("webhooks.sampleQueued", { event: delivery.event }),
      );
      reload();
      if (refreshTimer.current !== null) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => {
        refreshTimer.current = null;
        reload(true);
      }, TEST_REFRESH_MS);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("webhooks.testFailed"));
    }
  }

  function toggleHistory(id: string) {
    setHistoryOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleRedelivered(delivery: WebhookDelivery) {
    setNotice(t("webhooks.redelivered", { event: delivery.event }));
    reload();
  }

  function openConfirm(id: string, action: "remove" | "rotate") {
    setConfirm({ id, action });
    focusNext.current = "confirm";
  }

  function keep(id: string, action: "remove" | "rotate") {
    setConfirm(null);
    focusNext.current = action === "remove" ? { remove: id } : { rotate: id };
  }

  async function handleRotate(id: string) {
    setError(null);
    try {
      const hook = await webhooks.rotateSecret(id);
      setConfirm(null);
      setCreated(hook);
      setRotated(true);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("webhooks.rotateFailed"));
    }
  }

  async function handleRemove(id: string) {
    setError(null);
    try {
      await webhooks.remove(id);
      setConfirm(null);
      if (created?.id === id) setCreated(null);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("webhooks.removeFailed"));
    }
  }

  return (
    <div className="card p-4" data-testid="webhooks-card">
      <div className="flex items-center gap-2">
        <Webhook aria-hidden className="h-4 w-4 text-g500" />
        <h2 className="card-title">{t("webhooks.title")}</h2>
        <a
          href={WEBHOOKS_DOCS_URL}
          target="_blank"
          rel="noreferrer"
          className="ml-auto inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-accent-text hover:underline"
        >
          {t("webhooks.docs")}
          <ExternalLink aria-hidden className="h-3 w-3" />
        </a>
        {formOpen ? null : (
          <button
            ref={addRef}
            type="button"
            onClick={() => setFormOpen(true)}
            className={`${rowBtn} gap-1.5 border border-edge px-3 text-g700 hover:bg-muted-fill`}
          >
            <Plus aria-hidden className="h-3.5 w-3.5" />
            {t("webhooks.add")}
          </button>
        )}
      </div>
      <p className="mt-1 text-[12.5px] leading-[18px] text-g500">
        {richText(t("webhooks.description"), {
          header: <span className="font-mono">X-Ganek-Signature</span>,
        })}
      </p>
      <details className="mt-1.5 text-[12px] text-g600">
        <summary className="cursor-pointer select-none text-g700">
          {t("webhooks.signatureExample")}
        </summary>
        <p className="mt-1 text-g500">{t("webhooks.signatureHint")}</p>
        <pre className="mt-1 overflow-x-auto rounded-md bg-muted-fill p-2 font-mono text-[11px] leading-4 text-g700">
          {VERIFY_SNIPPET}
        </pre>
      </details>

      {created ? (
        <SecretRevealBanner
          key={created.id}
          title={t(rotated ? "webhooks.rotated" : "webhooks.created", {
            name: created.name,
          })}
          secret={created.secret}
          copyLabel={t("webhooks.copySecret")}
          onAcknowledge={() => setCreated(null)}
        />
      ) : null}

      {formOpen ? (
        <form
          onSubmit={handleCreate}
          noValidate
          aria-label={
            editingId !== null
              ? t("webhooks.editName", {
                  name: items?.find((h) => h.id === editingId)?.name ?? "",
                })
              : undefined
          }
          className="mt-3 flex flex-col gap-2"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="flex flex-col gap-1">
              <label htmlFor="webhook-name-input" className="text-[12px] text-g500">
              {t("webhooks.name")}
            </label>
              <input
                id="webhook-name-input"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setNameError(null);
                }}
                autoFocus
                required
                maxLength={100}
                placeholder="Slack"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? "webhook-name-error" : undefined}
                className={`${inputCls} w-full sm:w-40`}
              />
              {nameError ? (
                <span id="webhook-name-error" className="text-[12px] text-danger">
                  {nameError}
                </span>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <label htmlFor="webhook-url-input" className="text-[12px] text-g500">
              {t("webhooks.url")}
            </label>
              <input
                id="webhook-url-input"
                ref={urlRef}
                value={url}
                onChange={(event) => {
                  setUrl(event.target.value);
                  setUrlError(null);
                }}
                required
                type="url"
                inputMode="url"
                placeholder="https://hooks.example.com/ganek"
                aria-invalid={urlError ? true : undefined}
                aria-describedby={urlError ? "webhook-url-error" : undefined}
                className={`${inputCls} w-full`}
              />
              {urlError ? (
                <span id="webhook-url-error" className="text-[12px] text-danger">
                  {urlError}
                </span>
              ) : null}
            </div>
          </div>
          <fieldset className="flex flex-wrap items-center gap-3">
            <legend className="sr-only">{t("webhooks.events")}</legend>
            {EVENTS.map((event) => (
              <label key={event} className="flex items-center gap-1.5 text-[12.5px] text-g700">
                <input
                  type="checkbox"
                  checked={events.includes(event)}
                  onChange={() => toggle(event)}
                  aria-label={event}
                  className="h-3.5 w-3.5 accent-current"
                />
                <span className="font-mono">{event}</span>
              </label>
            ))}
            <span className="ml-auto flex items-center gap-2">
              <button
                type="submit"
                disabled={busy || name.trim() === "" || url.trim() === "" || events.length === 0}
                className="inline-flex h-9 items-center rounded-md bg-inverse px-3 text-[13px] font-semibold text-inverse-foreground hover:brightness-[0.94] disabled:opacity-50"
              >
                {editingId !== null ? t("webhooks.save") : t("webhooks.add")}
              </button>
              <button
                type="button"
                onClick={closeForm}
                className="inline-flex h-9 items-center rounded-md px-3 text-[13px] text-g700 hover:bg-muted-fill"
              >
                {t("webhooks.cancel")}
              </button>
            </span>
          </fieldset>
          {createError ? (
            <p role="alert" className="text-[12.5px] text-danger">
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
      {notice ? (
        <p role="status" className="mt-2 text-[12.5px] text-g600">
          {notice}
        </p>
      ) : null}

      <div ref={listRef} className="mt-3">
      {items === null ? (
        <div
          aria-busy="true"
          className="animate-pulse rounded-md bg-muted-fill"
          style={{ height: listHeight || EMPTY_LINE_HEIGHT }}
        />
      ) : items.length === 0 ? (
        <p className="text-[12.5px] leading-[18px] text-g500">{t("webhooks.empty")}</p>
      ) : (
        <ul className="divide-y divide-divider">
          {items.map((hook) => (
            <li key={hook.id} className="flex flex-col gap-1 py-2.5">
              <div className="flex flex-col gap-x-3 gap-y-1 sm:flex-row sm:flex-wrap sm:items-center">
                <span className="text-[13px] font-medium">{hook.name}</span>
                <span className="min-w-0 truncate font-mono text-[11.5px] text-g500">
                  {hook.url}
                </span>
                <span className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                  <button
                    type="button"
                    aria-expanded={historyOpen.has(hook.id)}
                    aria-controls={`webhook-history-${hook.id}`}
                    aria-label={t("webhooks.historyName", { name: hook.name })}
                    onClick={() => toggleHistory(hook.id)}
                    className={`${rowBtn} gap-1 border border-edge px-2.5 text-g700 hover:bg-muted-fill`}
                  >
                    {t("webhooks.history")}
                    <ChevronDown
                      aria-hidden
                      className={`h-3 w-3 transition-transform ${historyOpen.has(hook.id) ? "rotate-180" : ""}`}
                    />
                  </button>
                  <button
                    type="button"
                    aria-label={t("webhooks.sendTestTo", { name: hook.name })}
                    onClick={() => void handleTest(hook.id)}
                    className={`${rowBtn} border border-edge px-2.5 text-g700 hover:bg-muted-fill`}
                  >
                    {t("webhooks.sendTest")}
                  </button>
                  {confirm?.id === hook.id && confirm.action === "rotate" ? (
                    <span
                      role="group"
                      aria-label={t("webhooks.rotateGroup", {
                        name: hook.name,
                      })}
                      className="flex items-center gap-1.5"
                    >
                      <button
                        ref={confirmRef}
                        type="button"
                        onClick={() => void handleRotate(hook.id)}
                        className={`${rowBtn} bg-inverse px-2.5 font-semibold text-inverse-foreground hover:brightness-[0.94]`}
                      >
                        {t("webhooks.rotateConfirm")}
                      </button>
                      <button
                        type="button"
                        onClick={() => keep(hook.id, "rotate")}
                        className={`${rowBtn} border border-edge px-2.5 text-g700`}
                      >
                        {t("webhooks.keep")}
                      </button>
                    </span>
                  ) : confirm?.id === hook.id ? null : (
                    <>
                      <button
                        type="button"
                        aria-label={t("webhooks.editName", { name: hook.name })}
                        onClick={() => openEdit(hook)}
                        className={`${rowBtn} border border-edge px-2.5 text-g700 hover:bg-muted-fill`}
                      >
                        {t("webhooks.edit")}
                      </button>
                      <button
                        ref={(node) => {
                          if (node) rotateRefs.current.set(hook.id, node);
                          else rotateRefs.current.delete(hook.id);
                        }}
                        type="button"
                        aria-label={t("webhooks.rotateName", {
                          name: hook.name,
                        })}
                        onClick={() => openConfirm(hook.id, "rotate")}
                        className={`${rowBtn} border border-edge px-2.5 text-g700 hover:bg-muted-fill`}
                      >
                        {t("webhooks.rotate")}
                      </button>
                    </>
                  )}
                  {confirm?.id === hook.id &&
                  confirm.action === "rotate" ? null : confirm?.id ===
                    hook.id ? (
                    <span
                      role="group"
                      aria-label={t("webhooks.confirmGroup", { name: hook.name })}
                      className="flex items-center gap-1.5"
                    >
                      <button
                        ref={confirmRef}
                        type="button"
                        onClick={() => void handleRemove(hook.id)}
                        className={`${rowBtn} bg-red-600 px-2.5 font-semibold text-white hover:bg-red-700`}
                      >
                        {t("webhooks.removeConfirm")}
                      </button>
                      <button
                        type="button"
                        onClick={() => keep(hook.id, "remove")}
                        className={`${rowBtn} border border-edge px-2.5 text-g700`}
                      >
                        {t("webhooks.keep")}
                      </button>
                    </span>
                  ) : (
                    <button
                      ref={(node) => {
                        if (node) removeRefs.current.set(hook.id, node);
                        else removeRefs.current.delete(hook.id);
                      }}
                      type="button"
                      aria-label={t("webhooks.removeName", { name: hook.name })}
                      onClick={() => openConfirm(hook.id, "remove")}
                      className={`${rowBtn} border border-edge px-2.5 text-g700 hover:border-red-400 hover:text-red-600`}
                    >
                      {t("webhooks.remove")}
                    </button>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
                {hook.events.map((event) => (
                  <span key={event} className="rounded-full bg-muted-fill px-2 py-0.5 text-g600">
                    {event}
                  </span>
                ))}
                <LastDelivery delivery={hook.last_delivery} />
              </div>
              {historyOpen.has(hook.id) ? (
                <DeliveryHistory
                  key={hook.last_delivery?.id ?? "none"}
                  hook={hook}
                  id={`webhook-history-${hook.id}`}
                  onRedelivered={handleRedelivered}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      </div>
    </div>
  );
}
