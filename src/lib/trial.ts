// Pure helpers for guest mode (no server imports, safe for tests and middleware).

export const GUEST_COOKIE = 'ao_guest';
export const GUEST_DOMAIN = '@guest.local';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isGuestId(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function guestEmail(id: string): string {
  return `guest-${id}${GUEST_DOMAIN}`;
}

export function isGuestEmail(email: string): boolean {
  return email.endsWith(GUEST_DOMAIN);
}

/**
 * True only when the row found for a guest cookie id is that guest's own row.
 * A real account row is never accepted, even if its id matches the cookie.
 */
export function isGuestUserRow(
  id: string,
  row: { id: string; email: string } | null | undefined,
): row is { id: string; email: string } {
  return Boolean(row && row.id === id && isGuestEmail(row.email) && row.email === guestEmail(id));
}

/** Free tries remaining for a guest, never below 0. */
export function trialRemaining(used: number, limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 0;
  if (!Number.isFinite(used) || used <= 0) return Math.floor(limit);
  return Math.max(0, Math.floor(limit) - Math.floor(used));
}
