"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Wordmark } from "@/components/Wordmark";
import { careersHrefFor, isCandidatePath } from "@/lib/candidate-paths";
import { TOUCH_TARGET } from "@/lib/touch-target";

/** Styled catch-all for uncaught render errors (M5.7 H4) - replaces Next's
 * unbranded default. Client component by contract; receives reset() to
 * re-render the segment. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const pathname = usePathname() ?? "";
  const candidate = isCandidatePath(pathname);
  const careersHref = careersHrefFor(pathname);
  return (
    <main
      className={`${candidate ? "candidate-focus" : "admin-focus"} flex min-h-screen items-center justify-center bg-background px-6 text-foreground`}
    >
      <div className="max-w-[380px] text-center">
        {candidate ? null : <Wordmark className="text-[20px]" />}
        <h1
          className={`font-heading text-[25px] leading-[1.2] font-semibold ${candidate ? "" : "mt-5"}`}
        >
          Something went wrong
        </h1>
        <p className="mt-2.5 text-[14.5px] leading-[22px] text-g600 [text-wrap:pretty]">
          Something went wrong on our side. It wasn&apos;t anything you did. Try again in a
          moment.
        </p>
        <div className="mt-[22px] flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={reset}
            className={`inline-flex h-10 items-center rounded-md border-[1.5px] border-edge px-[18px] text-[13.5px] font-semibold hover:border-accent hover:text-accent-text ${TOUCH_TARGET}`}
          >
            Try again
          </button>
          {careersHref ? (
            <Link
              href={careersHref}
              className={`inline-flex h-10 items-center rounded-md px-[18px] text-[13.5px] font-semibold underline underline-offset-4 hover:text-accent-text ${TOUCH_TARGET}`}
            >
              Back to the careers page
            </Link>
          ) : null}
        </div>
      </div>
    </main>
  );
}
