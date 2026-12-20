// Port of PWA warehouse/modifier-draft.ts (dev): pure rules of the tech card modifiers, shared by the editor and its tests.

export interface ModifierDraftOption {
  id?: string;
  /** Client key of a row not saved yet; never sent to the server. */
  key?: string;
  name: string;
  price: number;
  /** undefined: nothing chosen yet (an empty row); null: no stock write-off. */
  ingredientId?: string | null;
  targetDishId?: string | null;
  replacesIngredientId?: string | null;
  amount?: number;
  unit?: string;
  fromCommonWarehouse?: boolean;
  warehouseId?: string | null;
  maxQuantity?: number;
  isActive?: boolean;
  sortOrder?: number;
  imageUrl?: string | null;
}
export interface ModifierDraftGroup {
  id?: string;
  key?: string;
  name: string;
  minSelections: number;
  maxSelections?: number | null;
  selectionMode?: 'single' | 'multiple';
  version?: number;
  attach?: boolean;
  usedBy?: { id: string; name: string }[];
  sortOrder?: number;
  options: ModifierDraftOption[];
}
export interface ModifierDraft {
  allowIngredientExclusions: boolean;
  excludableIngredientIds?: string[] | null;
  groups: ModifierDraftGroup[];
}

export type GroupSettings = Pick<ModifierDraftGroup, 'name' | 'minSelections' | 'maxSelections' | 'selectionMode'>;

export function isSingleChoice(group: GroupSettings) {
  return group.selectionMode ? group.selectionMode === 'single' : group.minSelections === 1 && group.maxSelections === 1;
}

export function selectionLabel(group: GroupSettings) {
  if (isSingleChoice(group)) return 'Выбор одного вида из нескольких';
  const limits = [group.minSelections > 0 && 'от ' + group.minSelections, group.maxSelections != null && 'до ' + group.maxSelections]
    .filter(Boolean).join(' ');
  return 'Несколько из набора' + (limits ? ', ' + limits : '');
}

function isEmptyOption(option: ModifierDraftOption) {
  return option.ingredientId === undefined && !option.targetDishId && !option.name.trim() && !option.imageUrl;
}

/**
 * What goes to the server: only the fields it accepts, no client keys, no untouched empty rows,
 * and the order on screen as the saved order.
 */
export function modifierPayload(draft: ModifierDraft): ModifierDraft {
  return {
    allowIngredientExclusions: draft.allowIngredientExclusions,
    ...(draft.excludableIngredientIds !== undefined && { excludableIngredientIds: draft.excludableIngredientIds }),
    groups: draft.groups.map((group, groupIndex) => ({
      ...(group.id && { id: group.id }),
      ...(group.selectionMode && { selectionMode: group.selectionMode }),
      ...(group.version !== undefined && { version: group.version }),
      ...(group.attach && { attach: true }),
      name: group.name,
      minSelections: group.minSelections,
      maxSelections: group.maxSelections ?? null,
      sortOrder: groupIndex,
      options: group.options.filter((option) => !isEmptyOption(option)).map((option, optionIndex) => ({
        ...(option.id && { id: option.id }),
        name: option.name,
        price: option.price,
        ingredientId: option.ingredientId ?? null,
        ...(option.targetDishId !== undefined && { targetDishId: option.targetDishId }),
        ...(option.replacesIngredientId !== undefined && { replacesIngredientId: option.replacesIngredientId }),
        amount: option.ingredientId || option.targetDishId ? option.amount ?? 0 : 0,
        ...((option.ingredientId || option.targetDishId) && option.unit && { unit: option.unit }),
        ...(option.fromCommonWarehouse !== undefined && { fromCommonWarehouse: option.fromCommonWarehouse }),
        ...(option.warehouseId !== undefined && { warehouseId: option.warehouseId }),
        ...(option.maxQuantity !== undefined && { maxQuantity: option.maxQuantity }),
        ...(option.isActive !== undefined && { isActive: option.isActive }),
        sortOrder: optionIndex,
        ...(option.imageUrl !== undefined && { imageUrl: option.imageUrl }),
      })),
    })),
  };
}

/** The first problem of the modifiers, shown before saving. */
export function modifierDraftError(draft: ModifierDraft) {
  for (const group of modifierPayload(draft).groups) {
    if (!group.name.trim()) return 'Укажите название набора модификаторов.';
    if (!group.options.length) return `Добавьте модификаторы в набор «${group.name}».`;
    for (const option of group.options) {
      if (!option.name.trim()) return `Укажите наименование модификатора в наборе «${group.name}».`;
      if ((option.ingredientId || option.targetDishId) && !(Number(option.amount) > 0)) return `Укажите брутто модификатора «${option.name}».`;
      if (!Number.isFinite(option.price) || option.price < 0) return `Проверьте цену модификатора «${option.name}».`;
    }
  }
  return '';
}
