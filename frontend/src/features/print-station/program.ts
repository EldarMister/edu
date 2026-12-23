/** The print station's Windows program (windows-print/): downloading it for this very site. */

const PROGRAM_FILE = '/downloads/edu-pos-print.exe';
export const PROGRAM_NAME = 'EDU-POS-Print-Setup.exe';
/** Addresses the program works with by itself: the file is given as it is. */
const HOME_HOSTS = ['edu-pos.com', 'www.edu-pos.com', 'edu-pos.up.railway.app'];
/** The program looks for the same mark at the end of its own file (windows-print/src/SiteInfo.cs). */
const SITE_MARK = '\nEDUPOS-PRINT-SITE:';

/** The program with the address of its site at the end: the one from the test stand prints for the test stand. */
export function programForSite(program: ArrayBuffer, origin: string): Uint8Array<ArrayBuffer> {
  const file = new Uint8Array(program);
  // A site without the file answers with its start page.
  if (file[0] !== 0x4d || file[1] !== 0x5a) throw new Error('Программы печати нет на этом сайте');
  const mark = new TextEncoder().encode(SITE_MARK + origin);
  const result = new Uint8Array(file.length + mark.length);
  result.set(file);
  result.set(mark, file.length);
  return result;
}

export async function downloadPrintProgram(): Promise<void> {
  if (HOME_HOSTS.includes(window.location.hostname)) return save(PROGRAM_FILE);
  const response = await fetch(PROGRAM_FILE, { cache: 'no-store' });
  if (!response.ok) throw new Error('Программы печати нет на этом сайте');
  const program = programForSite(await response.arrayBuffer(), window.location.origin);
  const href = URL.createObjectURL(new Blob([program], { type: 'application/octet-stream' }));
  save(href);
  window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

function save(href: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = PROGRAM_NAME;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
