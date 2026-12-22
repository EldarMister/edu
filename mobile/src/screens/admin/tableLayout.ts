/**
 * The browser's automatic table layout for our tables: a column is as wide as its content, so a report fits the
 * screen the way it does in the PWA. Texts are measured by the advances of Inter, without a native round trip.
 */
const ADVANCES: Record<number, string> = {
  28: 'ijlI \u00a0\u202f', 32: '.,:;·', 36: 't()/', 40: 'fr', 44: 'г', 48: 'т-', 52: 'зөү–*"', 56: 'авкхьяңaksxzJL', 60: 'беийлнопсучэёГЕcehnouvyEF',
  64: 'дрцъБВЗРЯbdgpqBPRSZ0123456789«»', 72: 'АКСТУХЧЭACDKTVXY', 76: 'фИЙЛНОПЦGHNOQU', 80: 'мы', 88: 'жшщюДФw↑↓', 96: 'МШmM', 100: 'Щ—%', 108: 'ЖЮW№',
};
const ADVANCE = new Map(Object.entries(ADVANCES).flatMap(([width, letters]) => [...letters].map((letter) => [letter, Number(width)] as const)));

/** Pixels of one line of text, never less than it takes on the screen. */
export function textWidth(text: string, size: number) {
  let units = 0;
  for (const letter of text) units += ADVANCE.get(letter) ?? 76;
  return Math.ceil(units * size / 100) + 2;
}

export type TableColumn = {
  header: string;
  cells: string[];
  /** Names may take several lines; figures never do. */
  wrap?: boolean;
};

const NAME_ROOM = 160;
const longestWord = (text: string, size: number) => Math.max(0, ...text.split(' ').map((word) => textWidth(word, size)));

/** `min` is the table with headers on several lines, `widths` the columns in the room there is. */
export function tableLayout(columns: TableColumn[], { padding = 32, headerSize = 14, cellSize = 15 } = {}) {
  const sizes = columns.map(({ header, cells, wrap }) => {
    const content = cells.reduce((widest, cell) => Math.max(widest, textWidth(cell, cellSize)), 0);
    const least = wrap ? Math.max(Math.min(content, NAME_ROOM), cells.reduce((widest, cell) => Math.max(widest, longestWord(cell, cellSize)), 0)) : content;
    return { min: padding + Math.max(longestWord(header, headerSize), least), max: padding + Math.max(textWidth(header, headerSize), content) };
  });
  const min = sizes.reduce((sum, size) => sum + size.min, 0);
  const max = sizes.reduce((sum, size) => sum + size.max, 0);
  return {
    min,
    widths(room: number) {
      if (!sizes.length || room <= min) return sizes.map((size) => size.min);
      const widths = sizes.map((size) => Math.floor(room >= max ? size.max * room / max
        : size.min + (room - min) * (size.max - size.min) / (max - min)));
      widths[0] += Math.floor(room) - widths.reduce((sum, width) => sum + width, 0);
      return widths;
    },
  };
}
