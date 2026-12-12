"use client";

import { useState } from "react";

import { ApiError, publicApplications } from "@/lib/api";

const SENT_NOTICE = "If we have an application from that address, we've emailed your links.";
const ADDRESS_ERROR = "Check the email address - it doesn't look complete.";

/** The privacy notice's way back to the status page (card "Privacy notice
 * always gives a contact, and a way back to fresh status links"). No token
 * needed: fresh links for every application at this company go to the
 * address on file, and the answer never says whether there was one. */
export function StatusLinksRecovery({ linksPath }: { linksPath: string }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addressError, setAddressError] = useState(false);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // aria-disabled, not disabled, while busy: a disabled button drops
    // keyboard focus to the body
    if (busy) return;
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setBusy(true);
    setError(null);
    setAddressError(false);
    publicApplications
      .privacyLinks(linksPath, email)
      .then(() => setSent(true))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 422) {
          setAddressError(true);
          setError(ADDRESS_ERROR);
          return;
        }
        setError(
          err instanceof ApiError && err.status === 429
            ? "Too many tries. Wait a minute, then try again."
            : "We couldn't send that just now. Try again in a moment.",
        );
      })
      .finally(() => setBusy(false));
  }

  if (sent) {
    return (
      <p
        role="status"
        className="mt-3 max-w-prose rounded-md border border-edge px-4 py-3 text-[14.5px] leading-[22px] text-foreground"
      >
        {SENT_NOTICE}
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 flex max-w-[420px] flex-col gap-3">
      <label className="flex flex-col gap-2">
        <span className="text-[13.5px] font-medium">Email you applied with</span>
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          aria-invalid={addressError || undefined}
          aria-describedby={addressError ? "status-links-error" : undefined}
          onChange={() => {
            if (addressError) setAddressError(false);
          }}
          className="h-11 w-full rounded-md border-[1.5px] border-edge bg-transparent px-3.5 text-[16px] text-foreground aria-[invalid=true]:border-danger"
        />
      </label>
      <button
        type="submit"
        aria-disabled={busy || undefined}
        className="flex h-11 w-full items-center justify-center rounded-md bg-brand text-[15px] font-semibold text-brand-foreground hover:brightness-[0.94] aria-disabled:bg-muted-fill aria-disabled:text-g500 aria-disabled:hover:brightness-100 sm:w-auto sm:px-5"
      >
        {busy ? "Sending..." : "Email me fresh links"}
      </button>
      {error ? (
        <p id="status-links-error" role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}
