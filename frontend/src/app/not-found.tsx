import { cookies } from "next/headers";

import { NotFoundScreen } from "@/components/NotFoundScreen";
import { fetchInstanceInfo } from "@/lib/public-api";

/** Global 404: unknown path, or a page with no company to theme with.
 * On a multi-tenant instance `/` is the recruiter app (it redirects to
 * /admin), so the homepage link is only offered to a signed-in recruiter:
 * a candidate with a mistyped link never lands on recruiter sign-in. In
 * single mode `/` is the careers page and the link stays for everyone. */
export default async function NotFound() {
  const [{ mode }, jar] = await Promise.all([fetchInstanceInfo(), cookies()]);
  const home =
    mode === "single" || jar.has("ganek_session")
      ? { href: "/", label: "Go to the homepage" }
      : null;
  return (
    <NotFoundScreen
      title="Page not found"
      body="There's nothing at this address. Check the link you followed for typos."
      home={home}
    />
  );
}
