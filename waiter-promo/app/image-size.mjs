// Размер картинки по её заголовку: приложению он нужен вместе с адресом.
export function imageSize(file, data) {
  if (data.toString('latin1', 1, 4) === 'PNG') return [data.readUInt32BE(16), data.readUInt32BE(20)];
  if (data.toString('latin1', 8, 12) === 'WEBP') {
    const kind = data.toString('latin1', 12, 16);
    if (kind === 'VP8X') return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1];
    if (kind === 'VP8L') { const bits = data.readUInt32LE(21); return [(bits & 16383) + 1, (bits >> 14 & 16383) + 1]; }
    return [data.readUInt16LE(26) & 16383, data.readUInt16LE(28) & 16383];
  }
  for (let at = 2; at < data.length;) { const marker = data[at + 1], length = data.readUInt16BE(at + 2); if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)]; at += 2 + length; }
  throw new Error(`Unknown image ${file}`);
}
