import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button, Loading } from '@/components/ui';
import { confirmEditorNavigation, useEditorDirty } from '@/components/EditorNavigationGuard';
import { FinanceRegister, type RegisterRow } from '@/features/finance/FinanceRegister';
import { FinanceEditorPage, FinanceScroll } from '@/features/finance/components';
import { SettingsValueUnit, settingsStyles } from '@/features/settings/SettingsLayout';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { TAX_DIRECTORY_ENDPOINT, TAX_TYPE_LABELS, parseTaxRate, useTaxDirectory, useTaxMutations } from '@/services/api/taxes';
import { colors, spacing } from '@/theme';
import type { MenuTax, MenuTaxType } from '@/types';
import { WorkspaceSearch } from './WorkspaceSearch';
import { WarehouseDirectoryField } from './WarehouseDirectoryTable';
import { WarehouseRowIconButton, WarehouseRowMenu } from './WarehouseUiKit';
import { shareWarehouseWorkbook } from './WarehouseWorkbook';
import { WorkspaceHeaderCount } from './WorkspaceHeader';

const taxTypes = Object.entries(TAX_TYPE_LABELS).map(([value, label]) => ({ value: value as MenuTaxType, label }));
/** PWA TaxPages labels/defaultColumns: «Название» is required, the order is the user's. */
const labels = { name: 'Название', rate: 'Процент', type: 'Тип' } as const;
type TaxColumn = keyof typeof labels;
const defaultColumns = Object.keys(labels) as TaxColumn[];
const columnWidths: Record<TaxColumn, number> = { name: 208, rate: 110, type: 200 };
const rateLabel = (rate: number | string) => `${String(rate).replace('.', ',')} %`;

/** PWA TaxesPage: «Настройки → Налоги», the directory of rates and the editor in its place. */
export function TaxesScreen() {
  const { canEditSection } = usePermissions();
  const editable = canEditSection('settings');
  const [filters, setFilters] = React.useState<TaxFilters>({ search: '', type: '', sortBy: 'name', sort: 'asc' });
  // PWA useEditorRoute: the editor is addressed by tax id ('new' adds a tax).
  const [editor, setEditor] = React.useState<string | null>(null);
  const close = () => setEditor(null);
  if (editor === null) return <TaxDirectory filters={filters} setFilters={(next) => setFilters((current) => ({ ...current, ...next }))}
    editable={editable} onEdit={setEditor} />;
  if (!editable) return <FinanceEditorPage title="Налог" onClose={close}>
    <Text style={styles.muted} translate>Редактирование налогов недоступно для вашей роли.</Text>
  </FinanceEditorPage>;
  return editor === 'new' ? <TaxEditor key="new" onClose={close} /> : <TaxById key={editor} id={editor} onClose={close} />;
}

type TaxFilters = { search: string; type: '' | MenuTaxType; sortBy: 'name' | 'rate'; sort: 'asc' | 'desc' };

function TaxDirectory({ filters, setFilters, editable, onEdit }: {
  filters: TaxFilters; setFilters: (next: Partial<TaxFilters>) => void; editable: boolean; onEdit: (id: string) => void;
}) {
  const [toDelete, setToDelete] = React.useState<MenuTax | null>(null);
  // Sorting by name is the server's default: only «Процент» is sent, an older server does not know the field.
  const params = { search: filters.search.trim() || undefined, type: filters.type || undefined,
    sortBy: filters.sortBy === 'rate' ? 'rate' as const : undefined, sort: filters.sort };
  const list = useTaxDirectory(params);
  const { remove } = useTaxMutations();
  const taxes = list.data ?? [];
  const filtered = Boolean(filters.search || filters.type);
  const sort = (key: 'name' | 'rate') => ({
    ascending: filters.sortBy === key ? filters.sort === 'asc' : undefined,
    toggle: () => setFilters({ sortBy: key, sort: filters.sortBy === key && filters.sort === 'asc' ? 'desc' : 'asc' }),
  });
  const rows: RegisterRow[] = taxes.map((tax) => ({
    id: tax.id,
    values: { name: { value: tax.name }, rate: { value: rateLabel(tax.rate) }, type: { value: TAX_TYPE_LABELS[tax.type], translate: true } },
    action: editable ? <>
      <WarehouseRowIconButton icon="edit" label={`Редактировать налог «${tax.name}»`} onPress={() => onEdit(tax.id)} />
      <WarehouseRowMenu label={`налог «${tax.name}»`}
        actions={[{ label: 'Удалить', danger: true, onAction: () => { remove.reset(); setToDelete(tax); } }]} />
    </> : undefined,
  }));
  return <FinanceScroll>
    <WorkspaceHeaderCount count={list.isSuccess ? taxes.length : undefined} />
    <FinanceRegister flat title="Налоги" rows={rows} defaultColumns={defaultColumns} columnPreference="settings-taxes"
      columns={defaultColumns.map((key) => ({ key, label: labels[key], width: columnWidths[key], sort: key === 'type' ? undefined : sort(key) }))}
      empty={filtered ? 'Нет налогов по выбранным условиям' : 'Налоговых ставок пока нет'}
      exportXlsx={(visible) => {
        const query = Object.entries({ ...params, columns: visible.map(({ key }) => key).join(',') })
          .filter(([, value]) => value !== undefined && value !== '')
          .map(([key, value]) => key + '=' + encodeURIComponent(String(value))).join('&');
        return shareWarehouseWorkbook({ url: `${TAX_DIRECTORY_ENDPOINT}/export.xlsx?${query}`, filename: 'Налоги.xlsx' });
      }}
      state={list.isPending ? <Loading /> : list.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(list.error)}</Text> : null}
      tools={editable ? <Button title="Добавить" size="md" onPress={() => onEdit('new')} /> : null}
      filters={<>
        <WorkspaceSearch label="Поиск налогов" value={filters.search} onChange={(value) => setFilters({ search: value.slice(0, 80) })} />
        <Select value={filters.type} title="Тип налога" style={settingsStyles.select} options={[{ value: '', label: 'Тип' }, ...taxTypes]}
          onChange={(type) => setFilters({ type })} />
        {filtered ? <FastPressable accessibilityRole="button" onPress={() => setFilters({ search: '', type: '' })}>
          <Text style={styles.link} translate>Сбросить</Text>
        </FastPressable> : null}
      </>} />
    {/* PWA: a Modal «Удаление налога» keeps the server error inside the dialog. */}
    {toDelete ? <BottomSheet visible modal={448} title="Удаление налога" dismissible={!remove.isPending}
      onClose={() => { if (!remove.isPending) setToDelete(null); }} footer={<View style={[styles.footer, styles.end]}>
        <Button title="Отмена" variant="secondary" size="md" disabled={remove.isPending} onPress={() => setToDelete(null)} />
        <Button title="Удалить" variant="danger" size="md" disabled={remove.isPending}
          onPress={() => remove.mutate(toDelete.id, { onSuccess: () => setToDelete(null) })} />
      </View>}>
      <SheetScrollView contentContainerStyle={styles.dialog}>
        <Text style={styles.text}>Удалить налог «{toDelete.name}»?</Text>
        {remove.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(remove.error)}</Text> : null}
      </SheetScrollView>
    </BottomSheet> : null}
  </FinanceScroll>;
}

/** PWA TaxById: the editor resolves the tax from the unfiltered directory; a deleted tax shows «Налог не найден». */
function TaxById({ id, onClose }: { id: string; onClose: () => void }) {
  const query = useTaxDirectory({ sort: 'asc' });
  const tax = query.data?.find((rate) => rate.id === id);
  if (tax) return <TaxEditor tax={tax} onClose={onClose} />;
  return <FinanceEditorPage title="Редактирование налога" onClose={onClose}>
    {query.isPending ? <Loading /> : query.error ? <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
      : <Text style={styles.muted} translate>Налог не найден.</Text>}
  </FinanceEditorPage>;
}

function TaxEditor({ tax, onClose }: { tax?: MenuTax; onClose: () => void }) {
  const wide = useWindowDimensions().width >= 640;
  const [name, setName] = React.useState(tax?.name ?? '');
  const [rate, setRate] = React.useState(tax ? String(tax.rate) : '');
  const initialType = tax?.type ?? 'turnover';
  const [type, setType] = React.useState<MenuTaxType>(initialType);
  const { save } = useTaxMutations();
  const submitting = React.useRef(false);
  const percent = parseTaxRate(rate);
  const invalid = rate !== '' && percent === undefined;
  const dirty = name !== (tax?.name ?? '') || rate !== (tax ? String(tax.rate) : '') || type !== initialType;
  const { markSaved } = useEditorDirty(dirty, saveTax);
  // PWA: closing the editor is a navigation, so unsaved changes go through the shared guard.
  const close = () => { if (!submitting.current) confirmEditorNavigation(onClose); };

  async function saveTax() {
    if (!name.trim() || percent === undefined || submitting.current) return false;
    submitting.current = true;
    try {
      await save.mutateAsync({ id: tax?.id, name: name.trim(), rate: percent, type });
      markSaved();
      return true;
    } catch {
      return false;
    } finally {
      submitting.current = false;
    }
  }

  return <FinanceEditorPage title={tax ? 'Редактирование налога' : 'Добавление налога'} onClose={close}
    footer={<View style={styles.footer}>
      <Button title="Сохранить" size="md" disabled={!name.trim() || percent === undefined || save.isPending}
        onPress={() => void saveTax().then((saved) => { if (saved) onClose(); })} />
      <Button title="Отмена" variant="secondary" size="md" onPress={close} disabled={save.isPending} style={styles.ghost} />
    </View>}>
    <AnchoredSelectScope><View style={styles.form} pointerEvents={save.isPending ? 'none' : 'auto'}>
      <WarehouseDirectoryField label="Название" wide={wide}>
        <TextInput accessibilityLabel="Название" value={name} onChangeText={setName} maxLength={80} style={settingsStyles.input} />
      </WarehouseDirectoryField>
      <WarehouseDirectoryField label="Процент" wide={wide}>
        <SettingsValueUnit suffix="%" accessibilityLabel="Процент" value={rate} onChangeText={setRate} keyboardType="decimal-pad"
          maxLength={6} invalid={invalid} style={styles.rate} />
        {invalid ? <Text style={[styles.error, styles.hint]} accessibilityRole="alert" translate>
          Укажите процент от 0 до 100 с точностью до двух знаков.
        </Text> : null}
      </WarehouseDirectoryField>
      <WarehouseDirectoryField label="Тип" wide={wide}>
        <Select title="Тип налога" value={type} options={taxTypes} style={settingsStyles.select} disabled={save.isPending} onChange={setType} />
        <Text style={[styles.muted, styles.hint]} translate>
          {type === 'vat' ? 'НДС выделяется из цены продажи с учётом скидки.' : 'Налог считается от суммы продажи с учётом скидки.'}
        </Text>
      </WarehouseDirectoryField>
      {save.error ? <Text style={styles.error} accessibilityRole="alert">{apiError(save.error)}</Text> : null}
    </View></AnchoredSelectScope>
  </FinanceEditorPage>;
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  end: { flexGrow: 1, justifyContent: 'flex-end', gap: spacing.sm },
  ghost: { borderColor: 'transparent', backgroundColor: 'transparent' },
  form: { gap: spacing.lg },
  rate: { width: 128 },
  hint: { marginTop: 6 },
  dialog: { gap: spacing.sm },
  text: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  link: { color: colors.primary, fontSize: 14 },
  muted: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
});
