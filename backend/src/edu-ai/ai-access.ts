import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { hasPermission, resolvePermissions, type EmployeePermissions } from '../common/permissions';

/**
 * Права EDU AI — те же, что у штатных экранов: функция помощника доступна ровно тогда,
 * когда пользователь мог бы сделать то же самое руками в админке.
 */
export type AiCapability =
  | 'catalogRead' | 'stockRead' | 'costsRead'
  | 'menuWrite' | 'recipeContent' | 'recipeWrite' | 'ingredientCreate' | 'packageCreate' | 'preparationWrite'
  | 'invoiceImport'
  | 'supplierCreate' | 'promotionWrite' | 'financeWrite' | 'financeRead' | 'writeoffCreate' | 'writeoffApprove' | 'tablesWrite' | 'reportOrders'
  | 'reportSales' | 'reportStock' | 'reportPurchases' | 'reportFoodCost'
  | 'menuRead' | 'cashShiftsRead' | 'staffRead' | 'journalRead' | 'tablesRead';

type Rule = { read?: string[]; write?: { section: string; actions: string[] }[]; any?: string[][] };

const RULES: Record<AiCapability, Rule> = {
  // Поиск блюд открыт и из «Меню», и из «Склада» — как списки блюд на этих экранах.
  catalogRead: { any: [['sections.menu'], ['sections.warehouse']] },
  stockRead: { read: ['sections.warehouse'] },
  costsRead: { read: ['sections.warehouse', 'actions.warehouseCosts'] },
  menuWrite: { write: [{ section: 'menu', actions: ['editMenu'] }] },
  // Состав техкарты при сохранении блюда из меню — отдельное право, как в карточке блюда.
  recipeContent: { read: ['actions.warehouseRecipes'] },
  recipeWrite: { write: [{ section: 'warehouse', actions: ['warehouseRecipes'] }] },
  ingredientCreate: { write: [{ section: 'warehouse', actions: ['warehouseReceive'] }] },
  packageCreate: { write: [{ section: 'warehouse', actions: ['warehouseSettings'] }] },
  preparationWrite: { write: [{ section: 'warehouse', actions: ['warehouseRecipes'] }] },
  invoiceImport: { write: [{ section: 'warehouse', actions: ['warehouseReceive', 'warehouseCosts'] }] },
  supplierCreate: { write: [{ section: 'warehouse', actions: ['warehouseSettings'] }] },
  promotionWrite: { write: [{ section: 'marketing', actions: [] }] },
  financeWrite: { write: [{ section: 'finance', actions: [] }] },
  financeRead: { read: ['sections.finance'] },
  writeoffCreate: { write: [{ section: 'warehouse', actions: ['warehouseWriteoff'] }] },
  writeoffApprove: { write: [{ section: 'warehouse', actions: ['warehouseWriteoff', 'warehouseApprove'] }] },
  tablesWrite: { write: [{ section: 'tables', actions: [] }] },
  reportOrders: { read: ['sections.orders'] },
  reportSales: { read: ['sections.statistics'] },
  reportStock: { read: ['sections.warehouse'] },
  reportPurchases: { read: ['sections.warehouse', 'actions.warehouseCosts'] },
  reportFoodCost: { read: ['sections.warehouse', 'actions.warehouseCosts'] },
  menuRead: { read: ['sections.menu'] },
  // Кассовые смены видны из «Финансов» или по отдельному праву на смены кассы.
  cashShiftsRead: { any: [['sections.finance'], ['actions.financeCashShifts']] },
  staffRead: { read: ['sections.staff'] },
  journalRead: { read: ['sections.journal'] },
  tablesRead: { read: ['sections.tables'] },
};

export type AiActor = Pick<AuthUser, 'id' | 'name' | 'role' | 'cafeId' | 'permissions'> & { identityRole?: string };

const permissions = (user: AiActor): EmployeePermissions => user.permissions ?? resolvePermissions(user.role as Role, null);

export function aiCan(user: AiActor, capability: AiCapability): boolean {
  if (user.role !== Role.OWNER && user.role !== Role.ADMIN) return false;
  if (user.role === Role.OWNER) return true;
  const perms = permissions(user);
  const rule = RULES[capability];
  if (rule.any && !rule.any.some((group) => group.every((path) => hasPermission(perms, path)))) return false;
  if (rule.read && !rule.read.every((path) => hasPermission(perms, path))) return false;
  for (const { section, actions } of rule.write ?? []) {
    if (!hasPermission(perms, `sections.${section}`)) return false;
    if (perms.readOnlySections?.includes(section as keyof EmployeePermissions['sections'])) return false;
    if (!actions.every((action) => hasPermission(perms, `actions.${action}`))) return false;
  }
  return true;
}

export function assertAiCan(user: AiActor, capability: AiCapability, message = 'У вас нет доступа к этому действию') {
  if (!aiCan(user, capability)) throw new ForbiddenException(message);
}

/** Себестоимость и цены закупки видит только тот, кому они открыты на складе. */
export const aiSeesCosts = (user: AiActor) => aiCan(user, 'costsRead');

/** Что пользователь может делать через помощника — для подсказки модели и для интерфейса. */
export function aiCapabilities(user: AiActor): Record<AiCapability, boolean> {
  return Object.fromEntries((Object.keys(RULES) as AiCapability[]).map((key) => [key, aiCan(user, key)])) as Record<AiCapability, boolean>;
}
