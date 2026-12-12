import Link from "next/link";

import { Wordmark } from "@/components/Wordmark";
import { TOUCH_TARGET } from "@/lib/touch-target";

/** The 404 screen (screen 27b): ganek-branded, for when there is no company
 * context to theme with. `home` is the one way out; null renders no link at
 * all (a candidate must never be walked to the recruiter sign-in). */
export function NotFoundScreen({
  title,
  body,
  home,
}: {
  title: string;
  body: string;
  home: { href: string; label: string } | null;
}) {
  return (
    <main className="candidate-focus flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <div className="max-w-[380px] text-center">
        <Wordmark className="text-[20px]" />
        <h1 className="mt-5 font-heading text-[25px] leading-[1.2] font-semibold">{title}</h1>
        <p className="mt-2.5 text-[14.5px] leading-[22px] text-g600 [text-wrap:pretty]">{body}</p>
        {home ? (
          <div className="mt-[22px] flex items-center justify-center">
            <Link
              href={home.href}
              className={`inline-flex h-10 items-center rounded-md border-[1.5px] border-edge px-[18px] text-[13.5px] font-semibold hover:border-accent hover:text-accent-text ${TOUCH_TARGET}`}
            >
              {home.label}
            </Link>
          </div>
        ) : null}
      </div>
    </main>
  );
}
