// Share-link helpers: code <-> URL hash, base64url over UTF-8.
// Pure functions (no DOM), so Node tests can round-trip them.
// Works in browsers and Node 18+ (both have btoa/atob + TextEncoder).

export function encodeShareCode(code) {
  const bytes = new TextEncoder().encode(String(code));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export function decodeShareCode(encoded) {
  if (typeof encoded !== 'string' || encoded.length === 0) return null;
  const base64 = encoded.replaceAll('-', '+').replaceAll('_', '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  let binary;
  try {
    binary = atob(padded);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

// Build the hash fragment for a share link: "#code=…"
export function shareHash(code) {
  return `#code=${encodeShareCode(code)}`;
}

// Extract shared code from a location.hash string, or null.
export function codeFromHash(hash) {
  if (typeof hash !== 'string') return null;
  const match = /(?:^#|&)code=([A-Za-z0-9_-]+)/.exec(hash);
  if (!match) return null;
  return decodeShareCode(match[1]);
}
