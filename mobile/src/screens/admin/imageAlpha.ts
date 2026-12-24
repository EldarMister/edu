const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesOf(base64: string): number[] {
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of base64) {
    const digit = BASE64.indexOf(char);
    if (digit < 0) break;
    value = ((value << 6) | digit) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xff);
    }
  }
  return bytes;
}

/** Whether a picture may be transparent, by its first 32 bytes (base64): a PNG with alpha or a palette, a WebP with alpha. */
export function mayBeTransparent(head: string): boolean {
  const bytes = bytesOf(head);
  const text = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (text(1, 4) === 'PNG') return [3, 4, 6].includes(bytes[25]);
  if (text(0, 4) !== 'RIFF' || text(8, 12) !== 'WEBP') return false;
  const kind = text(12, 16);
  return kind === 'VP8L' || (kind === 'VP8X' && (bytes[20] & 0x10) !== 0);
}
