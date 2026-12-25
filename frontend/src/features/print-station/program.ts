/** The Windows programs — the print station (windows-print/) and the till (windows-pos/): downloading them for this very site. */

export interface WindowsProgram {
  file: string;
  /** What the downloaded file is called. */
  name: string;
}

export const PRINT_PROGRAM: WindowsProgram = { file: '/downloads/edu-pos-print.exe', name: 'EDU-POS-Print-Setup.exe' };
export const TILL_PROGRAM: WindowsProgram = { file: '/downloads/edu-pos-till.exe', name: 'EDU-POS-Till-Setup.exe' };
/** Addresses the programs work with by themselves: the file is given as it is. */
const HOME_HOSTS = ['edu-pos.com', 'www.edu-pos.com', 'edu-pos.up.railway.app'];
/** Both programs look for the same mark at the end of their own file (windows-print/src/SiteInfo.cs). */
const SITE_MARK = '\nEDUPOS-PRINT-SITE:';

/** The program with the address of its site at the end: the one from the test stand prints for the test stand. */
export function programForSite(program: ArrayBuffer, origin: string): Uint8Array<ArrayBuffer> {
  const file = new Uint8Array(program);
  // A site without the file answers with its start page.
  if (file[0] !== 0x4d || file[1] !== 0x5a) throw new Error('Программы нет на этом сайте');
  const mark = new TextEncoder().encode(SITE_MARK + origin);
  const result = new Uint8Array(file.length + mark.length);
  result.set(file);
  result.set(mark, file.length);
  return result;
}

export async function downloadProgram({ file, name }: WindowsProgram): Promise<void> {
  if (HOME_HOSTS.includes(window.location.hostname)) return save(file, name);
  const response = await fetch(file, { cache: 'no-store' });
  if (!response.ok) throw new Error('Программы нет на этом сайте');
  const program = programForSite(await response.arrayBuffer(), window.location.origin);
  const href = URL.createObjectURL(new Blob([program], { type: 'application/octet-stream' }));
  save(href, name);
  window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

function save(href: string, name: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
