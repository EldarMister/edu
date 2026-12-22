import QRCode from 'qrcode';

/**
 * SVG path of a QR code; one module is one unit. A row of dark modules is one bar, and bars overlap a little downwards:
 * edges that only touch would show hairlines.
 */
export function qrPath(text: string): { size: number; path: string } {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'Q' });
  const { size } = modules;
  let path = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!modules.get(y, x)) continue;
      const start = x;
      while (x < size && modules.get(y, x)) x++;
      path += `M${start} ${y}H${x}V${y + 1.04}H${start}Z`;
    }
  }
  return { size, path };
}
