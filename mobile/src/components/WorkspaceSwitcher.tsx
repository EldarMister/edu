import type { ViewStyle } from 'react-native';
import { View } from '@/components/themed';
import { Button } from '@/components/ui';
import { accessForUser, type Workspace } from '@/lib/workspaces';
import { resolvePermissions } from '@/lib/permissions';
import { useTerminalUi } from '@/store/terminal';
import { useAuth } from '@/store/auth';
import { spacing } from '@/theme';

export function WorkspaceSwitcher({ beforeSwitch, style }: { beforeSwitch?: (next: () => void) => void; style?: ViewStyle }) {
  const user = useAuth((state) => state.user);
  const current = useAuth((state) => state.workspace);
  const select = useAuth((state) => state.setWorkspace);
  if (!user) return null;
  const access = accessForUser(user);
  const choices: { key: Workspace; label: string }[] = [
    { key: 'admin', label: 'Открыть админ-панель' },
    { key: 'terminal', label: 'Открыть кассу' },
    { key: 'production', label: access.production === 'bar' ? 'Открыть бар' : 'Открыть кухню' },
  ];
  const available = choices.filter((choice) => choice.key !== current && access[choice.key]);
  // PWA WorkspaceLinks: the terminal links to the purchase-invoice import for warehouse receivers.
  const rights = resolvePermissions(user.role, user.permissions);
  const receiveFromTerminal = current === 'terminal' && access.admin && (user.role === 'OWNER' || (rights.sections.warehouse
    && !rights.readOnlySections?.includes('warehouse') && rights.actions.warehouseReceive && rights.actions.warehouseCosts));
  if (!available.length && !receiveFromTerminal) return null;
  return (
    <View style={[{ gap: spacing.sm }, style]}>
      {available.map(({ key, label }) => (
        <Button key={key} title={label} variant="secondary" size="md" onPress={() => {
          if (beforeSwitch) beforeSwitch(() => select(key));
          else select(key);
        }} />
      ))}
      {receiveFromTerminal ? <Button title="Добавить накладную по фото ↗" variant="secondary" size="md" onPress={() => {
        const open = () => {
          useTerminalUi.setState({ warehouseTarget: { userId: user.id, view: 'supplies', importInvoice: true } });
          select('admin');
        };
        if (beforeSwitch) beforeSwitch(open);
        else open();
      }} /> : null}
    </View>
  );
}
