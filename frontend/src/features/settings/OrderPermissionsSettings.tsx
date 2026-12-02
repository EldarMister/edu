import { ORDER_PERMISSION_STAGES, type WaiterOrderPermissions } from '@/lib/order-permissions';
import { SettingsSection } from './SettingsLayout';

/** «Безопасность» → «Права официантов»: что официант может отменять и менять на каждом этапе. */
export function OrderPermissionsSettings({ permissions, disabled, onPermissions }: {
  permissions: WaiterOrderPermissions; disabled?: boolean;
  onPermissions: (value: WaiterOrderPermissions) => void;
}) {
  return <SettingsSection title="Права официантов"
    intro="Правила применяются к каждой позиции отдельно. Удаление, замена и уменьшение количества требуют разрешения на отмену.">
    <div className="settings-table-wrap">
      <table>
        <thead><tr><th>Этап блюда / заказа</th><th className="w-40">Отмена</th><th className="w-40">Редактирование</th></tr></thead>
        <tbody>{ORDER_PERMISSION_STAGES.map(([stage, label]) => <tr key={stage}>
          <td className="py-3 pr-3">{label}</td>
          {(['cancel', 'edit'] as const).map((action) => <td key={action}>
            <input type="checkbox" disabled={disabled}
              aria-label={`${action === 'cancel' ? 'Отмена' : 'Редактирование'}: ${label}`}
              checked={permissions[stage][action]}
              onChange={(e) => onPermissions({ ...permissions, [stage]: { ...permissions[stage], [action]: e.target.checked } })} />
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="settings-hint max-w-[903px]">Оплаченные позиции и закрытые чеки обрабатываются через права на отмену оплаты / возврат. Эти правила не разрешают менять оплату.</p>
  </SettingsSection>;
}
