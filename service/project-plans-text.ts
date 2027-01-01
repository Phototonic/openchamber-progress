// The text of a plan file (service/project-plans.ts, service/superpowers-places.ts). People and editors leave a byte of an older
// encoding in a file now and then, most often a dash or a quote of Windows-1252. That one sign is no reason to refuse a whole plan.
// OpenSpec and Beads read strictly (`decodeText` in service/openspec-root.ts). The rules in words are in docs/contracts.md.

/** What the bytes 0x80 to 0x9f are in Windows-1252; five of them are nothing. Above them it is the same as Unicode. */
const WINDOWS_1252 = '€\ufffd‚ƒ„…†‡ˆ‰Š‹Œ\ufffdŽ\ufffd\ufffd‘’“”•–—˜™š›œ\ufffdžŸ';
/** A file with more stray bytes than one for so many of its own is in another encoding, or no text. One alone is always read, unless control characters stand beside it. */
const STRAY_SHARE = 8;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** How many bytes the UTF-8 character at `at` has; 0 when there is none, and -1 when the end of the bytes goes through it. */
function characterAt(bytes: Uint8Array, at: number): number {
  const lead = bytes[at]!, size = lead < 0x80 ? 1 : lead < 0xc2 ? 0 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : lead < 0xf5 ? 4 : 0;
  for (let n = 1; n < size; n++) {
    const byte = bytes[at + n];
    if (byte === undefined) return -1;
    // Forms that are too long, halves of a pair and what is past the last character have a second byte of their own.
    if (byte < (n > 1 ? 0x80 : lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80) || byte > (n > 1 ? 0xbf : lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf)) return 0;
  }
  return size;
}

/**
 * UTF-8, in which a byte that is none is read as Windows-1252. Null for what is no text: with a NUL, or with many such bytes or
 * control characters. `cut`: the bytes are the beginning of a file, and a character that its end goes through is left out.
 */
export function decodePlanText(bytes: Uint8Array, cut = false): string | null {
  if (bytes.includes(0)) return null;
  const parts: string[] = [];
  let from = 0, at = 0, stray = 0, control = 0;
  while (at < bytes.length) {
    const size = characterAt(bytes, at);
    if (size > 0) { if (bytes[at]! < 0x20 && !(bytes[at]! >= 9 && bytes[at]! <= 13)) control++; at += size; continue; }
    if (size < 0 && cut) break;
    parts.push(decoder.decode(bytes.subarray(from, at)), bytes[at]! < 0xa0 ? WINDOWS_1252[bytes[at]! - 0x80]! : String.fromCharCode(bytes[at]!));
    stray++;
    from = ++at;
  }
  if (stray > 0 && stray + control > 1 && (stray + control) * STRAY_SHARE > bytes.length) return null;
  return (parts.join('') + decoder.decode(bytes.subarray(from, at))).replace(/^\ufeff/, '');
}
