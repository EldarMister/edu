import React from 'react';
import { View } from '@/components/themed';
import { Card } from '@/components/ui';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { usePermissions } from '@/hooks/usePermissions';
import { colors, spacing } from '@/theme';
import type { SettingsView } from '@/navigation/adminWorkspaceNavigation';
import { GeneralSettingsPage } from '@/features/settings/GeneralSettingsPage';
import { PaymentSettingsPage } from '@/features/settings/PaymentSettingsPage';
import { OrderSettingsPage } from '@/features/settings/OrderSettingsPage';
import { ReceiptSettingsPage } from '@/features/settings/ReceiptSettingsPage';
import { WarehouseSettingsPage } from '@/features/settings/WarehouseSettingsPage';
import { BillingPage } from '@/features/settings/billing/BillingPage';
import { TaxesScreen } from './TaxesScreen';

export type SettingsNavigationGuard = (next: () => void) => void;
type SettingsProps = {
  view: SettingsView;
  /** Switch the settings page (PWA «Заполнить реквизиты», «настройках чека», «Налоги» links). */
  onOpenView?: (view: SettingsView) => void;
  /** PWA CashShiftsPage link: open «Оплата и касса» at the cash shift settings. */
  focusCashShifts?: boolean;
};

/**
 * Настройки владельца по разделам Poster, как PWA AdminApp SETTINGS_NAV: каждая страница сохраняет только свои поля.
 * Unsaved changes are guarded by the shared EditorNavigationGuard (useEditorDirty).
 */
export function SettingsScreen(props: SettingsProps) {
  const { canSection } = usePermissions();
  return canSection('settings') ? <CafeSettings {...props} /> : <AppearanceSettings />;
}

function AppearanceSettings() {
  return <View style={{ flex: 1, backgroundColor: colors.background }}>
    <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm }}><Card><ThemeSwitch /></Card></View>
  </View>;
}

function CafeSettings({ view, onOpenView, focusCashShifts }: SettingsProps) {
  switch (view) {
    case 'billing': return <BillingPage />;
    case 'payments': return <PaymentSettingsPage focusCashShifts={focusCashShifts} />;
    case 'orders': return <OrderSettingsPage />;
    case 'receipt': return <ReceiptSettingsPage onOpenView={onOpenView} />;
    case 'taxes': return <TaxesScreen />;
    case 'warehouse': return <WarehouseSettingsPage />;
    default: return <GeneralSettingsPage onOpenView={onOpenView} />;
  }
}
