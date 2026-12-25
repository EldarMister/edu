// Writes the Kyrgyz words of the till into assets/ky.txt from the site's own dictionary (frontend/src/lib/i18n.ts): only the
// phrases the program's source asks for with Lang.T. Run by build.ps1; the file is part of the source.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, '../frontend/src/lib/i18n.ts'), 'utf8');
const start = source.indexOf('= {', source.indexOf('const KY')) + 2;
const words = new Function('return ' + source.slice(start, source.indexOf('\n};', start) + 2))();
const code = ['src', 'ui'].flatMap((folder) => readdirSync(join(here, folder)).filter((name) => name.endsWith('.cs'))
  .map((name) => readFileSync(join(here, folder, name), 'utf8')))
  // What is wrong with a printer is told by the files shared with the print program.
  .concat(['Printers.cs', 'KitchenTickets.cs'].map((name) => readFileSync(join(here, '../windows-print/src', name), 'utf8'))).join('\n');
// Any Russian text of the program may pass through Lang.T, also from a table: every quoted text is looked up.
const used = new Set([...code.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((match) => match[1].replace(/\\"/g, '"').trim()));
const own = JSON.parse(readFileSync(join(here, 'assets/ky-own.json'), 'utf8'));
const lines = [...used].filter((phrase) => /[а-яё]/i.test(phrase) && (own[phrase] ?? words[phrase]))
  .sort().map((phrase) => `${phrase}\t${own[phrase] ?? words[phrase]}`);
writeFileSync(join(here, 'assets/ky.txt'), lines.join('\n') + '\n');
const missing = [...new Set([...code.matchAll(/Lang\.T\("((?:[^"\\]|\\.)*)"\)/g)].map((match) => match[1]))].filter((phrase) => !own[phrase] && !words[phrase]);
console.log(`ky.txt: ${lines.length} phrases, ${missing.length} without a translation`);
if (process.argv.includes('--missing')) console.log(missing.join('\n'));
