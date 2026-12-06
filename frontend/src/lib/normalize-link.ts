/** Optional profile links on the apply form. Candidates type "github.com/me",
 * not "https://github.com/me", so the scheme is added for them instead of
 * blocking the submit. Returns null for a blank field, the https:// form for
 * anything that reads as a web address, and "invalid" for the rest. */
export function normalizeLink(raw: string): string | null | "invalid" {
  const text = raw.trim();
  if (text === "") return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return "invalid";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "invalid";
  // a bare word ("me") parses as a host; a real address has a dot in it
  if (!url.hostname.includes(".") || /\s/.test(text)) return "invalid";
  return withScheme;
}
