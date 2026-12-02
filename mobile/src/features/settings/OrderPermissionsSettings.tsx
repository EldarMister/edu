import React from 'react';
import { StyleSheet } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { ORDER_PERMISSION_STAGES, type WaiterOrderPermissions } from '@/lib/order-permissions';
import { SettingsHint, SettingsSection, SettingsTableCheckbox, settingsStyles } from './SettingsLayout';

/** PWA OrderPermissionsSettings: «Безопасность» → «Права официантов», что официант может отменять и менять на каждом этапе. */
export function OrderPermissionsSettings({ permissions, disabled, onPermissions }: {
  permissions: WaiterOrderPermissions; disabled?: boolean;
  onPermissions: (value: WaiterOrderPermissions) => void;
}) {
  return <SettingsSection title="Права официантов"
    intro="Правила применяются к каждой позиции отдельно. Удаление, замена и уменьшение количества требуют разрешения на отмену.">
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.wrap} contentContainerStyle={styles.wrapContent}>
      <View style={styles.table}>
        <View style={settingsStyles.tableHead}>
          <Text style={[settingsStyles.tableHeadCell, styles.stage]} translate>Этап блюда / заказа</Text>
          <Text style={[settingsStyles.tableHeadCell, styles.action]} translate>Отмена</Text>
          <Text style={[settingsStyles.tableHeadCell, styles.action]} translate>Редактирование</Text>
        </View>
        {ORDER_PERMISSION_STAGES.map(([stage, label]) => <View key={stage} style={settingsStyles.tableRow}>
          <Text style={[settingsStyles.tableCell, settingsStyles.tableText, styles.stage, styles.stageCell]} translate>{label}</Text>
          {(['cancel', 'edit'] as const).map((action) => <View key={action} style={[settingsStyles.tableCell, styles.action]}>
            <SettingsTableCheckbox disabled={disabled} checked={permissions[stage][action]}
              accessibilityLabel={`${action === 'cancel' ? 'Отмена' : 'Редактирование'}: ${label}`}
              onChange={(checked) => onPermissions({ ...permissions, [stage]: { ...permissions[stage], [action]: checked } })} />
          </View>)}
        </View>)}
      </View>
    </ScrollView>
    <SettingsHint style={styles.footnote}>
      Оплаченные позиции и закрытые чеки обрабатываются через права на отмену оплаты / возврат. Эти правила не разрешают менять оплату.
    </SettingsHint>
  </SettingsSection>;
}

// PWA: the table fills the column up to 903 px; «Отмена» and «Редактирование» are 160 px wide and it scrolls sideways on phones.
const styles = StyleSheet.create({
  wrap: { maxWidth: 903, marginTop: 8 },
  wrapContent: { flexGrow: 1 },
  table: { flexGrow: 1, minWidth: 450 },
  stage: { flex: 1, minWidth: 130 },
  stageCell: { paddingVertical: 12, paddingRight: 12 },
  action: { width: 160 },
  footnote: { maxWidth: 903 },
});
