/** Pure rules of the PWA warehouse/IngredientImportButton.tsx: which column is which, and what is sent. */
export const ingredientImportFields = { name: 'Название', category: 'Категория', unit: 'Ед. измерения', categoryNumber: 'Номер категории' };
export type IngredientImportField = keyof typeof ingredientImportFields;
export type IngredientImportMapping = Record<IngredientImportField, number>;
export type IngredientImportRow = Record<IngredientImportField, string>;

const categoryNumberHeading = /(?:номер|№|#).*категор|категор.*(?:номер|№|#)/i;

export function guessImportMapping(headings: string[]): IngredientImportMapping {
  return {
    name: headings.findIndex((text) => /назван|наименован/i.test(text) && !/категор/i.test(text)),
    category: headings.findIndex((text) => /категор/i.test(text) && !categoryNumberHeading.test(text)),
    unit: headings.findIndex((text) => /ед.*изм|единиц/i.test(text)),
    categoryNumber: headings.findIndex((text) => categoryNumberHeading.test(text)),
  };
}

export function mapImportRows(rows: string[][], mapping: IngredientImportMapping): IngredientImportRow[] {
  return rows.map((row) => ({
    name: row[mapping.name] ?? '', category: row[mapping.category] ?? '', unit: row[mapping.unit] ?? '',
    categoryNumber: (row[mapping.categoryNumber] ?? '').trim(),
  }));
}

/** The name and the unit are required, and one column cannot serve two fields. */
export function validImportMapping(mapping: IngredientImportMapping) {
  const selected = Object.values(mapping).filter((index) => index >= 0);
  return mapping.name >= 0 && mapping.unit >= 0 && new Set(selected).size === selected.length;
}

/** The sheet row (the headings are row 1) whose category number is not a positive whole number, or null. */
export function invalidCategoryNumberRow(rows: IngredientImportRow[]) {
  const index = rows.findIndex(({ categoryNumber }) => categoryNumber !== ''
    && (!/^\d+$/.test(categoryNumber) || Number(categoryNumber) < 1 || Number(categoryNumber) > 2_147_483_647));
  return index === -1 ? null : index + 2;
}

/** The number goes only with the rows that have one: an older server does not know the field. */
export function importPayload(rows: IngredientImportRow[]) {
  return rows.map(({ categoryNumber, ...fields }) => ({ ...fields, ...(categoryNumber !== '' && { categoryNumber: Number(categoryNumber) }) }));
}
