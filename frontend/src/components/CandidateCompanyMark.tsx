/** The company's own mark for a candidate page header: its logo when the
 * branding page has one, else the brand-colored letter tile. A fixed square
 * in both cases, so the header does not shift when the logo loads.
 * Decorative: the company name is always printed next to it. */
export function CandidateCompanyMark({
  name,
  logoUrl,
  size = 26,
}: {
  name: string;
  logoUrl?: string | null;
  size?: number;
}) {
  const box = { width: size, height: size };
  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- served by the instance's own API
      <img
        src={logoUrl}
        alt=""
        data-testid="company-logo"
        style={box}
        className="shrink-0 rounded-[7px] bg-white object-contain"
      />
    );
  }
  return (
    <span
      aria-hidden
      data-testid="company-letter"
      style={{ ...box, fontSize: Math.round(size * 0.54) }}
      className="flex shrink-0 items-center justify-center rounded-[7px] bg-brand font-heading font-bold text-brand-foreground"
    >
      {name[0]?.toUpperCase()}
    </span>
  );
}
