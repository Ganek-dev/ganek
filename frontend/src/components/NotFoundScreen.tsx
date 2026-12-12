import { themeStyle } from "@/components/careers";
import { DeadEnd } from "@/components/DeadEnd";
import type { PublicCompany } from "@/lib/public-api";

/** The 404 screen (screen 27b) on the DeadEnd frame. With a company (a
 * single-company instance always has one) the page wears its theme and
 * header; without one (an unknown slug on a multi-company instance) the
 * Ganek wordmark heads it. `home` is the one way out; null renders no link
 * at all (a candidate must never be walked to the recruiter sign-in). */
export function NotFoundScreen({
  title,
  body,
  home,
  company = null,
}: {
  title: string;
  body: string;
  home: { href: string; label: string } | null;
  company?: PublicCompany | null;
}) {
  return (
    <main className="candidate-focus" style={company ? themeStyle(company) : undefined}>
      <DeadEnd company={company} title={title} action={home}>
        <p className="mt-2.5 body-reading text-g600 [text-wrap:pretty]">{body}</p>
      </DeadEnd>
    </main>
  );
}
