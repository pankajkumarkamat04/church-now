/**
 * Turn a path or URL into an absolute frontend URL for sharing with members.
 * Prefers NEXT_PUBLIC_FRONTEND_URL, then window.origin, then leaves absolute URLs as-is.
 */
export function toAbsoluteFrontendUrl(pathOrUrl: string): string {
  const raw = String(pathOrUrl || '').trim();
  if (!raw) return '';

  if (/^https?:\/\//i.test(raw)) return raw;

  const envBase = String(process.env.NEXT_PUBLIC_FRONTEND_URL || '')
    .trim()
    .replace(/\/$/, '');
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin.replace(/\/$/, '')
      : '';
  const base = envBase || origin;
  if (!base) return raw.startsWith('/') ? raw : `/${raw}`;

  const path = raw.startsWith('/') ? raw : `/${raw}`;
  return `${base}${path}`;
}
