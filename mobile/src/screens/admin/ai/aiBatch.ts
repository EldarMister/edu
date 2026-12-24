/** Rules of the «EDU AI» home page, attachments and cards with many rows: PWA pages/ai AiHome, EduAiPage.onFiles and AiBatchCards. */
import type {
  AiCapability, AiCard, AiStatus, FinanceBatchPreview, FinanceBatchRow, MenuBulkPreview, MenuBulkRow, MenuImportCategory, MenuImportPayload,
  MenuImportPreview, MenuImportRow,
} from '@/services/api/ai';

// ---------- Главная ----------

/** Что умеет помощник. attach — просьба, к которой нужен файл: сначала откроется выбор файла. */
export interface AiAbility { text: string; needs: AiCapability[]; card?: AiCard; attach?: boolean }
export const AI_ABILITIES: { title: string; items: AiAbility[] }[] = [
  { title: 'Меню', items: [
    { text: 'Добавь блюда из этого меню и распредели по категориям', needs: ['menuWrite'], card: 'menu_import', attach: true },
    { text: 'Подними цены на напитки на 10% и округли до 5 сом', needs: ['menuWrite'], card: 'menu_bulk' },
    { text: 'Напиши описания для блюд, у которых их нет', needs: ['menuWrite'], card: 'menu_bulk' },
    { text: 'Верни всё из стоп-листа в продажу', needs: ['menuWrite'], card: 'menu_bulk' },
  ] },
  { title: 'Техкарты и склад', items: [
    { text: 'Составь техкарты для блюд, у которых их ещё нет', needs: ['recipeWrite', 'recipeContent'], card: 'recipe_batch' },
    { text: 'Замени в техкартах моцареллу на сулугуни', needs: ['recipeWrite', 'recipeContent'], card: 'recipe_batch' },
    { text: 'Распознай накладную', needs: ['invoiceImport'], attach: true },
    { text: 'Пришло 20 кг муки по 45 сом и 5 кг сыра за 3200', needs: ['invoiceImport'] },
    { text: 'Сколько сырья закупить на следующую неделю?', needs: ['reportStock', 'recipeContent'] },
  ] },
  { title: 'Финансы', items: [
    { text: 'Занеси операции из этой выписки в финансы', needs: ['financeWrite'], card: 'finance_batch', attach: true },
    { text: 'Покажи все транзакции за сегодня', needs: ['financeRead'] },
  ] },
  { title: 'Отчёты', items: [
    { text: 'Почему изменилась выручка за неделю?', needs: ['reportSales', 'reportOrders'] },
    { text: 'Есть ли подозрительные отмены и возвраты?', needs: ['reportOrders'] },
    { text: 'Кто из официантов продаёт лучше?', needs: ['reportSales'] },
    { text: 'У каких блюд фудкост выше 45% и что с этим сделать?', needs: ['reportFoodCost'] },
  ] },
  { title: 'Память', items: [{ text: 'Запомни: цены округляем до 10 сом', needs: [], card: 'menu_import' }] },
];

export const aiCanUse = (status: Pick<AiStatus, 'capabilities' | 'cards'>, { needs, card }: Pick<AiAbility, 'needs' | 'card'>) =>
  needs.every((need) => status.capabilities[need]) && (!card || !!status.cards?.includes(card));

export const aiAbilities = (status: Pick<AiStatus, 'capabilities' | 'cards'>) =>
  AI_ABILITIES.map((group) => ({ ...group, items: group.items.filter((item) => aiCanUse(status, item)) })).filter((group) => group.items.length);

/** .ai-insights: repeat(auto-fit, minmax(min(100%, 300px), 1fr)) with a gap of 8. */
export function aiInsightWidth(room: number, count: number) {
  const columns = Math.max(1, Math.min(count, Math.floor((room + 8) / 308)));
  return Math.floor((room - 8 * (columns - 1)) / columns);
}

// ---------- Вложения ----------

/** The server names the files it takes by extension; the phone's file picker knows only their types. */
const FILE_TYPES: Record<string, string[]> = {
  '.pdf': ['application/pdf'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.xls': ['application/vnd.ms-excel'],
  '.csv': ['text/csv', 'text/comma-separated-values'],
};
export function aiFileTypes(attachments: string[] | undefined) {
  const types = new Set(['application/pdf', 'image/jpeg', 'image/png']);
  // An extension this version does not know: any file can be chosen, the server says whether it takes it.
  for (const extension of attachments ?? []) for (const type of FILE_TYPES[extension.toLowerCase()] ?? ['*/*']) types.add(type);
  return types.has('*/*') ? ['image/*', '*/*'] : [...types];
}

/** Прежний сервер принимает только накладные, новый сам перечисляет виды файлов. */
export const aiCanAttach = (status: Pick<AiStatus, 'attachments' | 'capabilities'>) =>
  (status.attachments ? status.attachments.length > 0 : !!status.capabilities.invoiceImport);
export const aiAttachLabel = (status: Pick<AiStatus, 'attachments'> | undefined) =>
  (status?.attachments ? 'Прикрепить фото, PDF или таблицу' : 'Прикрепить фото или PDF накладной');
export const aiMostFiles = (limits: AiStatus['limits']) => limits.maxFilesPerMessage ?? limits.maxFiles;

/** Why the chosen files cannot be attached; null — they can. */
export function aiFilesProblem(chosen: { size?: number | null }[], attached: number, limits: AiStatus['limits']): 'count' | 'size' | null {
  if (attached + chosen.length > aiMostFiles(limits)) return 'count';
  return chosen.some((file) => (file.size ?? 0) > limits.maxFileMb * 1024 * 1024) ? 'size' : null;
}

/** Страницы меню уходят частями: сервер принимает за раз не больше limits.maxFiles файлов. */
export function aiUploadParts<T>(files: T[], size: number): T[][] {
  const step = Math.max(1, size);
  return Array.from({ length: Math.ceil(files.length / step) }, (_, index) => files.slice(index * step, (index + 1) * step));
}

// ---------- Карточки со многими строками ----------

/** С какого числа строк появляется отбор «Только то, что нужно проверить». */
export const LONG_LIST = 10;

/** The answer of the server repeats every row: a row that says the same is not drawn again. */
export const sameData = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export const patchRow = <R extends { key: string }>(rows: R[], key: string, change: Partial<R>) => rows.map((row) => (row.key === key ? { ...row, ...change } : row));

type ImportView = MenuImportPreview['rows'][number];
/** Позицию с той же ценой переносить незачем: она уже в меню. */
export const importCanTake = (view: ImportView | undefined) => view?.action !== 'same';
export const importNeedsLook = (row: MenuImportRow, view: ImportView | undefined) => importCanTake(view) && (!!view?.problem || !!view?.hint || row.unclear);
/** «Отметить все» — во всём меню или в одном разделе. */
export const importIncludeAll = (payload: MenuImportPayload, views: ReadonlyMap<string, ImportView>, include: boolean, categoryKey?: string): MenuImportPayload =>
  ({ ...payload, rows: payload.rows.map((row) => (importCanTake(views.get(row.key)) && (!categoryKey || row.categoryKey === categoryKey) ? { ...row, include } : row)) });
export function importCategoryName(category: MenuImportCategory, preview: Pick<MenuImportPreview, 'categories' | 'options'>) {
  if (!category.categoryId) return category.name;
  return preview.options.categories.find((item) => item.id === category.categoryId)?.name ?? preview.categories.find((item) => item.key === category.key)?.name ?? category.name;
}

type BulkView = MenuBulkPreview['rows'][number];
export const bulkNeedsLook = (row: MenuBulkRow, view: BulkView | undefined) => !!view?.problem || !row.include;

export const financeNeedsLook = (row: FinanceBatchRow, view: FinanceBatchPreview['rows'][number] | undefined) => !!view?.problem || !!view?.repeated || !row.categoryId;
/** Статья другого вида операции снимается вместе со сменой вида. */
export const financeKindChange = (row: FinanceBatchRow, kind: FinanceBatchRow['kind'], categories: FinanceBatchPreview['options']['categories']): Partial<FinanceBatchRow> =>
  ({ kind, ...(categories.some((item) => item.id === row.categoryId && item.kind !== 'both' && item.kind !== kind) ? { categoryId: null } : {}) });
