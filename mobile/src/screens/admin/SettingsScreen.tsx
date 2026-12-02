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
import { DeliverySettingsPage } from '@/features/settings/DeliverySettingsPage';
import { SecuritySettingsPage } from '@/features/settings/SecuritySettingsPage';
import { ReceiptSettingsPage } from '@/features/settings/ReceiptSettingsPage';
import { FiscalSettingsPage } from '@/features/settings/FiscalSettingsPage';
import { ShiftSettingsPage } from '@/features/settings/ShiftSettingsPage';
import { WarehouseSettingsPage } from '@/features/settings/WarehouseSettingsPage';
import { TaxesScreen } from './TaxesScreen';

export type SettingsNavigationGuard = (next: () => void) => void;
type SettingsProps = {
  view: SettingsView;
  /** Switch the settings page (PWA «Заполнить реквизиты», «настройках чека», «Налоги» links). */
  onOpenView?: (view: SettingsView) => void;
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

function CafeSettings({ view, onOpenView }: SettingsProps) {
  switch (view) {
    case 'payments': return <PaymentSettingsPage />;
    case 'orders': return <OrderSettingsPage />;
    case 'delivery': return <DeliverySettingsPage />;
    case 'security': return <SecuritySettingsPage />;
    case 'receipt': return <ReceiptSettingsPage onOpenView={onOpenView} />;
    case 'fiscal': return <FiscalSettingsPage />;
    case 'taxes': return <TaxesScreen />;
    case 'shifts': return <ShiftSettingsPage />;
    case 'warehouse': return <WarehouseSettingsPage />;
    default: return <GeneralSettingsPage onOpenView={onOpenView} />;
  }
}
