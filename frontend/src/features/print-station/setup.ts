import template from './print-station-setup.cmd?raw';
import keeper from './print-station-keeper.ps1?raw';
import { PRINT_STATION_PATH } from '@/lib/workspaces';

export const PRINT_STATION_SETUP_FILE = 'edu-pos-print-station.cmd';
const URL_PLACEHOLDER = '__EDU_POS_STATION_URL__';
const KEEPER_PLACEHOLDER = '__EDU_POS_KEEPER__';

/**
 * The setup program for the till's computer, with the address of this very deployment inside: the station of the test
 * stand prints for the test stand. Windows runs a `.cmd` with CRLF line ends and no byte order mark.
 */
export function printStationSetupScript(origin: string): string {
  const url = new URL(PRINT_STATION_PATH, origin);
  if (!/^https?:$/.test(url.protocol)) throw new Error('Unsupported address');
  // The page knows it runs under the background program: it tells that the window may be closed.
  url.searchParams.set('bg', '1');
  // The address goes into a PowerShell string in single quotes and into the browser's command line.
  const address = url.toString().replace(/['"\s]/g, encodeURIComponent);
  return template.replace(/\r?\n/g, '\r\n').split(URL_PLACEHOLDER).join(address)
    .split(KEEPER_PLACEHOLDER).join(keeperBase64());
}

/** The background program as base64 of UTF-8 with a byte order mark: Windows PowerShell 5.1 reads Cyrillic only so. */
function keeperBase64(): string {
  const bytes = new TextEncoder().encode('\uFEFF' + keeper.replace(/\r?\n/g, '\r\n'));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Saves the setup program: it is run once on the computer the receipt printer is connected to. */
export function downloadPrintStationSetup(origin = window.location.origin) {
  const blob = new Blob([printStationSetupScript(origin)], { type: 'application/octet-stream' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = PRINT_STATION_SETUP_FILE;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
