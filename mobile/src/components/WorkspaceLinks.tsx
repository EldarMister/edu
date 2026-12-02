import React from 'react';
import { StyleSheet } from 'react-native';
import { View } from '@/components/themed';
import { Button } from '@/components/ui';
import { accessForUser } from '@/lib/workspaces';
import { resolvePermissions } from '@/lib/permissions';
import { useTerminalUi } from '@/store/terminal';
import { useAuth } from '@/store/auth';

/**
 * PWA components/WorkspaceLinks for the terminal: «Админ-панель ↗», «Добавить накладную по фото ↗» for warehouse
 * receivers and «Экран кухни ↗» / «Экран бара ↗», right under the terminal header. A link switches the workspace.
 */
export function WorkspaceLinks() {
  const user = useAuth((state) => state.user);
  const select = useAuth((state) => state.setWorkspace);
  if (!user) return null;
  const access = accessForUser(user);
  const rights = resolvePermissions(user.role, user.permissions);
  const receiveFromTerminal = access.admin && (user.role === 'OWNER' || (rights.sections.warehouse
    && !rights.readOnlySections?.includes('warehouse') && rights.actions.warehouseReceive && rights.actions.warehouseCosts));
  const production = access.production;
  if (!access.admin && !production) return null;
  return <View style={styles.row}>
    {access.admin ? <Button title="Админ-панель ↗" variant="secondary" size="md" onPress={() => select('admin')} /> : null}
    {receiveFromTerminal ? <Button title="Добавить накладную по фото ↗" variant="secondary" size="md" onPress={() => {
      useTerminalUi.setState({ warehouseTarget: { userId: user.id, view: 'supplies', importInvoice: true } });
      select('admin');
    }} /> : null}
    {production ? <Button title={production === 'bar' ? 'Экран бара ↗' : 'Экран кухни ↗'} variant="secondary" size="md"
      onPress={() => select('production')} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  // PWA: flex flex-wrap items-center gap-2 text-sm, without its own padding in the terminal.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
});
