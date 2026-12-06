import { NotFoundScreen } from "@/components/NotFoundScreen";
import { fetchInstanceInfo } from "@/lib/public-api";

/** Unknown company under /c/{slug} (careers page, job, privacy notice):
 * candidate copy, and no way to the recruiter app. Only a single-company
 * instance has a careers page at `/` to send the candidate to. */
export default async function CareersNotFound() {
  const { mode } = await fetchInstanceInfo();
  return (
    <NotFoundScreen
      title="Careers page not found"
      body="This careers page doesn't exist or has moved. Check the link in the job ad."
      home={mode === "single" ? { href: "/", label: "See open positions" } : null}
    />
  );
}
