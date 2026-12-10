/** One quiet line under a candidate page (status, interview, quiz): where
 * the company's privacy notice lives, so a candidate who lands here from an
 * email never has to go back to the job page to find it. Only rendered
 * once the company is known; the href is the server-resolved, mode-aware
 * notice URL (/c/<slug>/privacy, or /privacy on a single-company instance). */
export function CandidatePrivacyLine({
  companyName,
  href,
  className = "",
}: {
  companyName: string;
  href: string;
  className?: string;
}) {
  return (
    <p className={`text-[12.5px] leading-5 text-g500 ${className}`.trim()}>
      <a href={href} className="underline underline-offset-2 hover:text-foreground">
        {`How ${companyName} handles your data`}
      </a>
    </p>
  );
}
