import { FlaskConical } from "lucide-react";

/** The brand a shade darker so the strip reads apart from the hero below it.
 * Only the background is shaded: the text keeps the computed foreground. */
export const STRIP_BACKGROUND = "color-mix(in srgb, var(--brand-primary), black 8%)";

/** Strip shown on every admin and public page of a demo instance (the
 * backend reports `demo: true` on /auth/providers). Candidate pages use the
 * brand variant so the strip follows the company theme, and invite the
 * visitor to the recruiter side: the login page offers one-click sign-in as
 * the demo admin, so no credential is ever printed here. The admin shell
 * uses the neutral one. Never rendered on the quiz screen: that layout must
 * not shift mid-question. */
export function DemoBanner({ tone = "admin" }: { tone?: "admin" | "brand" }) {
  const brand = tone === "brand";
  return (
    <div
      role="status"
      data-testid="demo-banner"
      className={
        brand
          ? "flex items-center justify-center gap-2 bg-brand px-4 py-2 text-[12.5px] text-brand-foreground"
          : "mb-5 flex items-center gap-2 rounded-md border border-edge bg-muted-fill/40 px-4 py-2.5 text-[13px] text-g700"
      }
      style={brand ? { background: STRIP_BACKGROUND } : undefined}
    >
      <FlaskConical aria-hidden className="h-[15px] w-[15px] shrink-0" />
      <span>
        <b className="font-semibold">Demo workspace.</b> Fictional data, resets nightly.
        {brand ? (
          <>
            {" "}
            Nothing you type or upload here is kept. Curious about the recruiter side?{" "}
            <a href="/login" className="font-semibold underline underline-offset-2">
              Sign in with one click
            </a>
            .
          </>
        ) : null}
      </span>
    </div>
  );
}
