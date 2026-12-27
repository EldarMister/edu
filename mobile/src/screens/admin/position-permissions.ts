import type { ActionKey, Role, SectionKey } from '@/types';
import { OFFICE_KEYS, OFFICE_LABELS, OFFICE_VIEW_ONLY, resolvePermissions, SECTION_KEYS, SECTION_LABELS } from '@/lib/permissions';

/** Port of PWA features/admin/pages/position-permissions.ts. The PWA has no payment reconciliation section. */
export const POSITION_SECTIONS = SECTION_KEYS.filter((key) => key !== 'paymentReconciliation');

export const SECTION_ACTIONS: Partial<Record<SectionKey, ActionKey[]>> = {
  menu: ['editMenu'],
  warehouse: ['warehouseReceive', 'warehouseTransfer', 'warehouseWriteoff', 'warehouseCount', 'warehouseApprove',
    'warehouseRecipes', 'warehouseProduce', 'warehouseCosts', 'warehouseReports', 'warehouseSettings'],
  staff: ['manageStaff'],
  checks: ['refundChecks'],
};

export const SECTION_HELP: Partial<Record<SectionKey, string>> = {
  statistics: 'Отчёты о продажах и работе заведения.',
  finance: 'Счета, движение денег, кассовые смены и зарплата.',
  orders: 'Заказы и работа с ними в панели управления.',
  tables: 'План зала, столы и управление посадкой.',
  menu: 'Просмотр каталога. Изменения разрешаются отдельно.',
  warehouse: 'Остатки и документы. Действия и просмотр себестоимости разрешаются отдельно.',
  staff: 'Список сотрудников и смены. Управление разрешается отдельно.',
  journal: 'История действий сотрудников.',
  checks: 'Работа с оплатой и чеками.',
  settings: 'Просмотр и изменение настроек заведения.',
};

/** Comma-separated Russian access summary; translate the parts with useT when rendering. */
export function positionAccessParts(role: Role, stored?: unknown) {
  const permissions = resolvePermissions(role, stored);
  if (role === 'OWNER') return ['Полный доступ'];
  const parts = permissions.terminalAccess ? ['Касса'] : [];
  if (permissions.terminalAccess && permissions.actions.acceptOrderPayments) parts.push('Приём оплаты');
  if (permissions.terminalAccess && permissions.actions.printReceipts) parts.push('Печать чеков');
  if (permissions.terminalAccess && permissions.actions.createDeliveryOrders) parts.push('Оформление доставки');
  if (permissions.terminalAccess && permissions.actions.viewAllOrders) parts.push('Просмотр всех заказов');
  if (permissions.terminalAccess && permissions.actions.tillCancel) parts.push('Отмены без администратора');
  if (permissions.terminalAccess && permissions.actions.tillEdit) parts.push('Изменение заказа на любом этапе');
  if (permissions.terminalAccess && permissions.actions.tillRefunds) parts.push('Возвраты без администратора');
  if (!permissions.adminAccess) {
    parts.push(...OFFICE_KEYS.filter((key) => permissions.office?.[key]).map((key) => `${OFFICE_LABELS[key]} в кассе`
      + (permissions.office![key] === 'view' && !OFFICE_VIEW_ONLY.includes(key) ? ' (просмотр)' : '')));
  }
  if (role === 'KITCHEN' || role === 'BAR') parts.push(role === 'KITCHEN' ? 'Экран кухни' : 'Экран бара');
  if (permissions.adminAccess) parts.push(...POSITION_SECTIONS.filter((key) => permissions.sections[key]).map((key) => SECTION_LABELS[key]
    + (permissions.readOnlySections?.includes(key) ? ' (просмотр)' : '')));
  return parts.length ? parts : ['Доступ не назначен'];
}

export function positionAccessSummary(role: Role, stored?: unknown) {
  return positionAccessParts(role, stored).join(', ');
}
