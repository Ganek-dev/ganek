"use client";

import { useEffect, useRef, useState } from "react";

import { FileUp } from "lucide-react";

import { ApiError, api, publicApplications, publicApply } from "@/lib/api";

/** Status page ask for a new CV after the virus scanner flagged the upload
 * (board card "CV virus scanning (ClamAV container)"). The replacement goes
 * through the same presigned upload as the apply form and is scanned again;
 * the signature name stays with the hiring team. */
/** Written copy per failure (never the server's detail string). */
export function reuploadErrorCopy(status: number, maxSizeMb: number | null): string {
  switch (status) {
    case 409:
      return "This page no longer needs a new CV. Reload it to see where your application stands.";
    case 413:
      return maxSizeMb !== null
        ? `Your CV is larger than ${maxSizeMb} MB. Export a smaller PDF and try again.`
        : "Your CV is too large. Export a smaller PDF and try again.";
    case 422:
      return "We couldn't read that file as a PDF. Export your CV as a fresh PDF and try again.";
    case 429:
      return "Too many tries. Wait a minute, then try again.";
    default:
      return "The upload didn't go through. Try again in a moment.";
  }
}

export function CvReuploadCard({
  token,
  companyName,
  onReplaced,
}: {
  token: string;
  companyName: string;
  onReplaced: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // the instance's CV limit, the same number the apply form prints; null
  // until known (or when the backend does not say), then only "PDF only"
  const [limitMb, setLimitMb] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => api.providers())
      .then((info) => {
        const limit = info?.cv_max_size_mb;
        if (live && typeof limit === "number" && limit > 0) setLimitMb(limit);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    setError(null);
    if (!file || file.size === 0) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("Your CV must be a PDF file.");
      return;
    }
    // a known limit refuses an oversized file before any upload ticket
    if (limitMb !== null && file.size > limitMb * 1024 * 1024) {
      setError(reuploadErrorCopy(413, limitMb));
      return;
    }
    setBusy(0);
    let maxSizeMb: number | null = limitMb;
    try {
      const ticket = await publicApplications.cvUploadTicket(token);
      maxSizeMb = ticket.max_size_mb;
      if (file.size > ticket.max_size_mb * 1024 * 1024) {
        throw new ApiError(413, "too large");
      }
      await publicApply.uploadCv(ticket, file, (fraction) => setBusy(fraction));
      await publicApplications.replaceCv(token, {
        cv_object_key: ticket.object_key,
        cv_filename: file.name,
      });
      onReplaced();
    } catch (err: unknown) {
      setError(reuploadErrorCopy(err instanceof ApiError ? err.status : 0, maxSizeMb));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      aria-labelledby="cv-reupload-title"
      className="mt-7 rounded-lg border border-edge bg-warn-soft p-4"
    >
      <div className="flex items-start gap-3">
        <FileUp aria-hidden className="mt-0.5 h-[18px] w-[18px] shrink-0 text-warn" />
        <div className="min-w-0">
          <h2 id="cv-reupload-title" className="text-[15px] leading-6 font-semibold">
            Please upload your CV again
          </h2>
          <p className="mt-1 text-[13.5px] leading-5 text-g600">
            {`Our virus scanner flagged the file, so ${companyName} cannot open it yet. Export your CV as a fresh PDF and upload it here - your application stays as it is.`}
          </p>
          <input
            ref={inputRef}
            id="cv-reupload"
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            tabIndex={-1}
            aria-label="Upload a new CV (PDF)"
            onChange={handleFile}
            disabled={busy !== null}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy !== null}
            className="mt-3 inline-flex min-h-11 items-center rounded-md bg-brand px-4 text-[13px] font-medium text-brand-foreground disabled:opacity-60"
          >
            {busy === null ? "Choose a new PDF" : `Uploading - ${Math.round(busy * 100)}%`}
          </button>
          <p data-testid="cv-reupload-hint" className="mt-1.5 text-12 text-g600">
            {limitMb !== null ? `PDF, up to ${limitMb} MB` : "PDF only"}
          </p>
          {error ? (
            <p role="alert" className="mt-2 text-[13px]" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
