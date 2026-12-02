/**
 * The Content-Disposition of every download whose name comes from words people typed (whole-system audit 2026-12-02, round 2):
 * `attachment; filename="<ASCII fallback>"; filename*=UTF-8''<RFC 8187 encoding of the real name>`. Browsers use filename* (the
 * Hebrew or emoji name, kept); the quoted fallback is plain ASCII so the header itself is always valid (a header holding a
 * non-Latin-1 character makes the Response throw). The name itself is made Windows-safe by core safeFileName.ts first.
 */
import { safeFileName, type SafeNameOptions } from '@pulseframe/core';
import { rfc8187 } from './pickupNet.ts';

/** ASCII-only, quote-safe fallback: everything outside printable ASCII and `"` `\` becomes '_' (never empty). */
export const asciiFallback = (name: string): string => name.replace(/[^\x20-\x7e]|["\\]/g, '_').replace(/_+/g, '_') || 'download';

/** The header for `fileName` (already safe); `fallback` = the ASCII name for old clients (default: fileName made ASCII). */
export function attachmentDisposition(fileName: string, fallback = asciiFallback(fileName)): string {
  return `attachment; filename="${asciiFallback(fallback)}"; filename*=UTF-8''${rfc8187(fileName)}`;
}

/** A download name from typed words: made Windows-safe (safeFileName) plus `ext`, and its header. */
export function downloadNameOf(stem: string, ext: string, o: SafeNameOptions = {}): { fileName: string; disposition: string } {
  const fileName = safeFileName(stem, ext, o);
  return { fileName, disposition: attachmentDisposition(fileName) };
}
