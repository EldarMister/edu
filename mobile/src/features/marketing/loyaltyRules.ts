// The rules of PWA LoyaltyProgramsPage.tsx and LoyaltyExclusionsPage.tsx: the draft of the programmes and what may be excluded.
import { parseMoney } from '@/features/finance/format';
import type { Exclusions, Program, Programs, ProgramsInput } from '@/services/api/loyalty';

export type Level = { groupId: string; threshold: string };
const amountText = (value: number) => String(value).replace('.', ',');

export function programsDraft(programs: Programs) {
  const levels = (program: Program): Level[] => programs.groups.filter((group) => group.program === program && group.threshold != null)
    .sort((a, b) => a.threshold! - b.threshold!).map((group) => ({ groupId: group.id, threshold: amountText(group.threshold!) }));
  return { maxBonusPercent: String(programs.maxBonusPercent), welcomeBonus: amountText(programs.welcomeBonus),
    on: { bonus: programs.bonusLevels, discount: programs.discountLevels }, levels: { bonus: levels('bonus'), discount: levels('discount') } };
}
export type ProgramsDraft = ReturnType<typeof programsDraft>;

/** The request body, or what is wrong with the form. */
export function programsInput(form: ProgramsDraft): { error: string } | { input: ProgramsInput } {
  const maxBonusPercent = Number(form.maxBonusPercent), welcomeBonus = parseMoney(form.welcomeBonus || '0');
  if (!/^\d{1,3}$/.test(form.maxBonusPercent.trim()) || maxBonusPercent > 100) return { error: 'Оплата бонусами: целое число от 0 до 100%' };
  if (welcomeBonus == null || welcomeBonus < 0) return { error: 'Проверьте приветственный бонус' };
  const rows = [...form.levels.bonus, ...form.levels.discount].filter((level) => level.groupId || level.threshold.trim());
  const levels = rows.map(({ groupId, threshold }) => ({ groupId, threshold: parseMoney(threshold) ?? 0 }));
  if (levels.some(({ groupId, threshold }) => !groupId || threshold <= 0)) return { error: 'В условиях перехода укажите сумму покупок и группу' };
  if (new Set(levels.map(({ groupId }) => groupId)).size !== levels.length) return { error: 'Одна группа указана в условиях дважды' };
  return { input: { maxBonusPercent, welcomeBonus, bonusLevels: form.on.bonus, discountLevels: form.on.discount, levels } };
}

export type ExclusionItem = { id: string; name: string; note?: string };

/** Names of all the categories inside this one: they are excluded with it. */
export function insideCategory(categories: Exclusions['categories'], id: string): string[] {
  return categories.filter(({ parentId }) => parentId === id).flatMap((child) => [child.name, ...insideCategory(categories, child.id)]);
}

/** What can still be added: nothing that is on the list or stands inside an excluded category. */
export function exclusionChoices(data: Exclusions, kind: 'categories' | 'dishes'): ExclusionItem[] {
  const categories = new Map(data.categories.map((category) => [category.id, category]));
  const excluded = new Set(data.categoryIds);
  const covered = (id: string | null | undefined) => {
    for (let at = id, steps = 0; at && steps < 30; at = categories.get(at)?.parentId ?? null, steps++) if (excluded.has(at)) return true;
    return false;
  };
  return kind === 'categories'
    ? data.categories.filter(({ id }) => !covered(id)).map(({ id, name, parentId }) => ({ id, name, note: parentId ? categories.get(parentId)?.name : undefined }))
    : data.dishes.filter(({ id, categoryId }) => !data.dishIds.includes(id) && !covered(categoryId))
      .map(({ id, name, categoryId }) => ({ id, name, note: categories.get(categoryId)?.name }));
}
