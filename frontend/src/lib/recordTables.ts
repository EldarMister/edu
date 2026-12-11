/**
 * On a phone a table that does not fit the screen is shown as blocks, like warehouse balances: the record's name
 * on top and every other column under it as a labelled value, two in a row. The layout is in index.css
 * (`table.record-cards`); this module decides which tables need it and gives each cell its column heading.
 *
 * A table opts out with `data-record-cards="off"` on itself or an ancestor. A cell can set `data-record`
 * (`title`, `wide`, `lead`, `tail`, `blank`) or `data-label` itself, and it is then left as written.
 */
const PHONE = '(max-width: 639px)';
const ARROWS = /[↑↓▲▼⇅↕]/g;
const marked = new WeakMap<HTMLTableElement, string>();
const framed = new WeakMap<HTMLTableElement, HTMLElement[]>();

const headingText = (cell: Element) => (cell.getAttribute('aria-label') && !cell.textContent?.trim()
  ? '' : cell.textContent ?? '').replace(ARROWS, '').replace(/\s+/g, ' ').trim();

/** Column headings by column index, from the last heading row, repeated across its `colSpan`. */
function headings(table: HTMLTableElement) {
  const row = table.tHead?.rows[table.tHead.rows.length - 1];
  if (!row) return null;
  const labels: string[] = [];
  for (const cell of Array.from(row.cells)) {
    const label = headingText(cell);
    for (let span = 0; span < Math.max(1, cell.colSpan); span++) labels.push(label);
  }
  return labels;
}

function set(element: Element, name: string, value: string | null) {
  if (value == null) { if (element.hasAttribute(name)) element.removeAttribute(name); }
  else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** The nearest ancestor that clips or scrolls the table sideways, and the wrappers between it and the table. */
function frame(table: HTMLTableElement) {
  const between: HTMLElement[] = [];
  for (let node = table.parentElement; node; node = node.parentElement) {
    if (getComputedStyle(node).overflowX !== 'visible' || node === document.body) return { width: node.clientWidth, between };
    between.push(node);
  }
  return { width: document.documentElement.clientWidth, between };
}

/** The last column when it holds only controls: row actions, whatever the column is called. */
function onlyControls(cell: HTMLTableCellElement) {
  const controls = Array.from(cell.querySelectorAll('button, a, [role="button"]'));
  if (!controls.length) return false;
  const inside = controls.filter((control) => !control.parentElement?.closest('button, a, [role="button"]'))
    .reduce((length, control) => length + (control.textContent?.trim().length ?? 0), 0);
  return (cell.textContent?.trim().length ?? 0) === inside;
}

/** Nothing to show: no text, picture or control. */
const blank = (cell: HTMLTableCellElement) => !cell.textContent?.trim()
  && !cell.querySelector('img, svg, canvas, input, select, textarea, button, a');

function label(table: HTMLTableElement, labels: string[]) {
  const rows = [...Array.from(table.tBodies).flatMap((body) => Array.from(body.rows)), ...Array.from(table.tFoot?.rows ?? [])];
  for (const row of rows) {
    let column = 0;
    let titled = false;
    for (const cell of Array.from(row.cells)) {
      const heading = labels[column] ?? '';
      const span = Math.max(1, cell.colSpan);
      column += span;
      if (cell.dataset.recordOwn === undefined && (cell.dataset.record !== undefined || cell.dataset.label !== undefined)
        && cell.dataset.recordAuto === undefined) cell.dataset.recordOwn = '';
      if (cell.dataset.recordOwn !== undefined) { titled ||= cell.dataset.record === 'title'; continue; }
      if (cell.dataset.recordAuto === undefined) cell.dataset.recordAuto = '';
      if (titled && blank(cell)) { set(cell, 'data-record', 'blank'); set(cell, 'data-label', null); continue; }
      // A cell across the whole row is a detail under the record, not one of its columns.
      if (span > 1 && span >= labels.length - 1) { set(cell, 'data-record', 'wide'); set(cell, 'data-label', null); continue; }
      if (!heading || (titled && column >= labels.length && onlyControls(cell))) {
        set(cell, 'data-record', titled ? 'tail' : 'lead'); set(cell, 'data-label', null); continue;
      }
      if (!titled) { titled = true; set(cell, 'data-record', 'title'); set(cell, 'data-label', null); continue; }
      set(cell, 'data-record', null);
      set(cell, 'data-label', heading);
    }
  }
}

function scan(phone: boolean) {
  for (const table of Array.from(document.getElementsByTagName('table'))) {
    if (table.closest('[data-record-cards="off"]')) continue;
    const labels = headings(table);
    if (!labels || labels.length < 3) continue;
    if (phone) {
      const key = `${labels.length}:${table.tBodies[0]?.rows.length ? 1 : 0}:${window.innerWidth}`;
      if (marked.get(table) !== key) {
        // Measured as a table: blocks are only for a table that would have to be scrolled sideways.
        table.classList.remove('record-cards');
        for (const node of framed.get(table) ?? []) delete node.dataset.recordFrame;
        framed.delete(table);
        const width = table.getBoundingClientRect().width;
        if (!width) continue;
        marked.set(table, key);
        const { width: room, between } = frame(table);
        table.dataset.recordCards = width > room + 1 ? 'on' : 'fit';
        // A wrapper with a fixed minimum width would keep the blocks scrolling sideways.
        if (table.dataset.recordCards === 'on') {
          for (const node of between) node.dataset.recordFrame = '';
          framed.set(table, between);
        }
      }
      table.classList.toggle('record-cards', table.dataset.recordCards === 'on');
    }
    if (table.dataset.recordCards === 'on') label(table, labels);
  }
}

/** Starts watching the page; call once. */
export function watchRecordTables() {
  if (typeof window === 'undefined' || typeof MutationObserver === 'undefined' || !window.matchMedia) return;
  const media = window.matchMedia(PHONE);
  let queued = false;
  const run = () => { queued = false; if (document.getElementsByTagName('table').length) scan(media.matches); };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(run); } };
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true, characterData: true });
  window.addEventListener('resize', queue);
  queue();
}
