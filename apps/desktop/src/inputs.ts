/**
 * Small pure helpers behind the text inputs, kept out of the components so they can be tested
 * without a DOM harness.
 */

/** Parse an operator-typed TCP port. Returns `null` for anything that is not 1–65535. */
export function parsePort(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,5}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= 1 && value <= 65535 ? value : null;
}

/**
 * Keep a port field typeable: digits only, at most five, and never rewritten to `0` while the
 * operator is mid-keystroke (the old `Number(e.target.value)` gave `0` on clear and `NaN` on
 * "1e", which then leaked into the profile).
 */
export function keepPortText(text: string): string {
  return text.replace(/[^\d]/g, "").slice(0, 5);
}

/** A v4-shaped id, with fallbacks for webviews where `crypto.randomUUID` is not exposed. */
export function freshId(): string {
  const webCrypto: Crypto | undefined = globalThis.crypto;
  try {
    if (typeof webCrypto?.randomUUID === "function") return webCrypto.randomUUID();
  } catch {
    // Non-secure contexts throw instead of returning: fall through to the manual path.
  }
  const bytes = new Uint8Array(16);
  if (typeof webCrypto?.getRandomValues === "function") {
    webCrypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

/**
 * The workspace field follows the selected Cell until the operator types in it. After that it
 * is theirs: switching Cells must not overwrite a hand-entered path.
 */
export function followWorkspace(dirty: boolean, root: string | null | undefined, current: string): string {
  if (dirty) return current;
  return root ?? current;
}
