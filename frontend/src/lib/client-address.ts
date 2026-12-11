/** The visitor's address as the reverse proxy reported it: the first
 * X-Forwarded-For hop, else X-Real-IP. Server-side fetches forward it so
 * the backend rate limits each visitor, not the frontend container (the
 * same trust model the browser rewrite path relies on: the backend honors
 * X-Forwarded-For only with GANEK_TRUST_PROXY_HEADERS). Pure module: the
 * middleware and the server components share it. */
export function clientAddress(h: {
  get(name: string): string | null;
}): string | null {
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  const real = h.get("x-real-ip")?.trim();
  return real ? real : null;
}

/** `{ "X-Forwarded-For": <address> }`, or nothing when the request carries none. */
export function forwardedClientHeaders(h: {
  get(name: string): string | null;
}): Record<string, string> {
  const address = clientAddress(h);
  return address ? { "X-Forwarded-For": address } : {};
}
