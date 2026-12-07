/** Two letters for an avatar: from the display name when there is one
 * ("Grace Hopper" = GH), else from the email's local part. */
export function initials(email: string, displayName?: string | null): string {
  if (displayName?.trim()) {
    const parts = displayName.trim().split(/\s+/);
    return (parts.length >= 2 ? parts[0][0] + parts[1][0] : parts[0].slice(0, 2)).toUpperCase();
  }
  const local = email.split("@")[0];
  const parts = local.split(/[._-]+/).filter(Boolean);
  const source = parts.length >= 2 ? parts[0][0] + parts[1][0] : local.slice(0, 2);
  return source.toUpperCase();
}
