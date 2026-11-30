import { useColumnPreference } from '@/hooks/useColumnPreference';
import React from 'react';
import { StyleSheet } from 'react-native';
import * as Print from 'expo-print';
import { BottomSheet, SheetScrollView } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { ScrollView, View } from '@/components/themed';
import { Alert, Text, TextInput } from '@/components/typography';
import { Button, EmptyState, Loading } from '@/components/ui';
import { confirmEditorNavigation, useEditorDirty } from '@/components/EditorNavigationGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { TAX_DIRECTORY_ENDPOINT, TAX_TYPE_LABELS, parseTaxRate, useTaxDirectory, useTaxMutations } from '@/services/api/taxes';
import { colors, fontSize, radius, spacing } from '@/theme';
import type { MenuTax, MenuTaxType } from '@/types';
import { waitForNativePrintReturn } from './nativePrintLifecycle';
import { WarehouseDirectorySearch, WarehouseDirectorySort, WarehouseDirectoryTable, WarehouseDirectoryValue, type DirectoryColumn } from './WarehouseDirectoryTable';
import { WarehouseMultiSelect } from './WarehouseMultiSelect';
import { WarehouseWorkbook } from './WarehouseWorkbook';

const taxTypes = Object.entries(TAX_TYPE_LABELS).map(([value, label]) => ({ value: value as MenuTaxType, label }));
const optional = [{ value: 'rate', label: 'Процент' }, { value: 'type', label: 'Тип' }];
const defaultColumns = optional.map(({ value }) => value);
const rateLabel = (rate: number | string) => `${String(rate).replace('.', ',')} %`;
const escape = (value: string) => value.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

export function TaxesScreen() {
  const { canAction, canEditSection } = usePermissions();
  const editable = canEditSection('settings');
  const [search, setSearch] = React.useState('');
  const [type, setType] = React.useState<'' | MenuTaxType>('');
  const [rate, setRate] = React.useState('');
  const [rateOpen, setRateOpen] = React.useState(false);
  const [sort, setSort] = React.useState<'asc' | 'desc'>('asc');
  const [shown, setShown] = useColumnPreference('settings-taxes', defaultColumns);
  // PWA useEditorRoute: the editor is addressed by tax id ('new' adds a tax).
  const [editor, setEditor] = React.useState<string | null>(null);
  const [error, setError] = React.useState('');
  const [printing, setPrinting] = React.useState(false);
  const invalidRate = rate !== '' && parseTaxRate(rate) === undefined;
  const params = { search: search.trim() || undefined, type: type || undefined, rate: parseTaxRate(rate), sort };
  const list = useTaxDirectory(params);
  const { remove } = useTaxMutations();
  const visible = invalidRate ? [] : list.data ?? [];
  const filtered = Boolean(search || type || rate);
  const columnKeys = ['name', ...defaultColumns.filter((key) => shown.includes(key))];
  const labels: Record<string, string> = { name: 'Название', rate: 'Процент', type: 'Тип' };
  const cells = (tax: MenuTax): Record<string, string> => ({ name: tax.name, rate: rateLabel(tax.rate), type: TAX_TYPE_LABELS[tax.type] });
  const query = Object.entries({ ...params, columns: columnKeys.join(',') })
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => key + '=' + encodeURIComponent(String(value))).join('&');

  const columns: DirectoryColumn<MenuTax>[] = [
    { key: 'name', title: <WarehouseDirectorySort ascending={sort === 'asc'} onToggle={() => setSort(sort === 'asc' ? 'desc' : 'asc')} />,
      width: 208, cell: (tax) => <WarehouseDirectoryValue>{tax.name}</WarehouseDirectoryValue> },
  ];
  if (shown.includes('rate')) columns.push({ key: 'rate', title: 'Процент', width: 84,
    cell: (tax) => <WarehouseDirectoryValue>{rateLabel(tax.rate)}</WarehouseDirectoryValue> });
  if (shown.includes('type')) columns.push({ key: 'type', title: 'Тип', width: 180,
    cell: (tax) => <WarehouseDirectoryValue>{TAX_TYPE_LABELS[tax.type]}</WarehouseDirectoryValue> });
  if (editable) columns.push({ key: 'actions', width: 96, cell: (tax) => (
    <View style={styles.actions}>
      <FastPressable accessibilityRole="button" accessibilityLabel={`Редактировать налог «${tax.name}»`} onPress={() => setEditor(tax.id)} style={styles.icon}>
        <PwaIcon name="pencil" size={18} color={colors.textMuted} />
      </FastPressable>
      <FastPressable accessibilityRole="button" accessibilityLabel={`Удалить налог «${tax.name}»`} disabled={remove.isPending}
        style={styles.icon} onPress={() => Alert.alert('Удаление налога', `Удалить налог «${tax.name}»?`, [
          { text: 'Отмена', style: 'cancel' },
          { text: 'Удалить', style: 'destructive', onPress: () => {
            setError('');
            remove.mutate(tax.id, { onError: (failure) => setError(apiError(failure)) });
          } },
        ])}>
        <PwaIcon name="trash" size={18} color={colors.textMuted} />
      </FastPressable>
    </View>
  ) });

  async function print() {
    if (printing || !visible.length) return;
    setPrinting(true);
    setError('');
    const header = columnKeys.map((key) => `<th>${escape(labels[key])}</th>`).join('');
    const body = visible.map((tax) => `<tr>${columnKeys.map((key) => `<td>${escape(cells(tax)[key])}</td>`).join('')}</tr>`).join('');
    try {
      await waitForNativePrintReturn(() => Print.printAsync({
        html: `<!doctype html><html lang="ru"><meta charset="utf-8"><style>body{font:14px sans-serif;padding:16px}table{border-collapse:collapse;width:100%}th,td{padding:8px;border-bottom:1px solid #bbb;text-align:left}</style><h1>Налоги</h1><table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></html>`,
      }));
    } catch (failure) { setError(apiError(failure)); }
    finally { setPrinting(false); }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <AnchoredSelectScope>
        <View style={styles.toolbar}>
          <WarehouseMultiSelect label="Столбцы" value={shown} options={optional} onChange={setShown} />
          {canAction('exportReports') ? <WarehouseWorkbook url={`${TAX_DIRECTORY_ENDPOINT}/export.xlsx?${query}`} filename="Налоги.xlsx"
            disabled={!visible.length} /> : null}
          <Button icon="adminPrinter" title="Печать" size="md" variant="secondary" disabled={!visible.length} loading={printing} onPress={() => void print()} />
          {editable && <Button title="Добавить" size="md" onPress={() => setEditor('new')} />}
        </View>
        <View style={styles.toolbar}>
          <WarehouseDirectorySearch label="Поиск налогов" value={search} onChange={(value) => setSearch(value.slice(0, 80))} />
          <Select value={type} title="Тип налога" options={[{ value: '', label: 'Тип' }, ...taxTypes]} onChange={setType} />
          <FastPressable accessibilityRole="button" accessibilityState={{ expanded: rateOpen }} onPress={() => {
            if (rateOpen) setRate('');
            setRateOpen(!rateOpen);
          }}>
            <Text style={styles.link} translate>{rateOpen ? '− Фильтр' : '+ Фильтр'}</Text>
          </FastPressable>
          {rateOpen ? <View style={styles.rateFilter}>
            <Text style={styles.muted} translate>Ставка, %</Text>
            <TextInput accessibilityLabel="Ставка налога" value={rate} onChangeText={setRate} keyboardType="decimal-pad" maxLength={6}
              style={[styles.input, styles.rateInput, invalidRate && { borderColor: colors.danger }]} />
          </View> : null}
          {filtered ? <FastPressable accessibilityRole="button" onPress={() => { setSearch(''); setType(''); setRate(''); setRateOpen(false); }}>
            <Text style={styles.link} translate>Сбросить</Text>
          </FastPressable> : null}
        </View>
      </AnchoredSelectScope>
      {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      {list.isPending ? <Loading /> : list.error ? (
        <><Text style={styles.error}>{apiError(list.error)}</Text><Button title="Повторить" variant="secondary" onPress={() => void list.refetch()} /></>
      ) : visible.length ? <WarehouseDirectoryTable rows={visible} columns={columns} />
        : <EmptyState text={invalidRate ? 'Укажите ставку от 0 до 100 с точностью до двух знаков.'
          : filtered ? 'Нет налогов по выбранным условиям' : 'Налоговых ставок пока нет'} />}
      {editor === null ? null : !editable
        ? <TaxNotice title="Налог" text="Редактирование налогов недоступно для вашей роли." onClose={() => setEditor(null)} />
        : editor === 'new' ? <TaxEditor key="new" onClose={() => setEditor(null)} />
          : <TaxById key={editor} id={editor} onClose={() => setEditor(null)} />}
    </ScrollView>
  );
}

/** PWA TaxById: the editor resolves the tax from the unfiltered directory; a deleted tax shows «Налог не найден». */
function TaxById({ id, onClose }: { id: string; onClose: () => void }) {
  const query = useTaxDirectory({ sort: 'asc' });
  const tax = query.data?.find((rate) => rate.id === id);
  if (tax) return <TaxEditor tax={tax} onClose={onClose} />;
  return <TaxNotice title="Редактирование налога" pending={query.isPending}
    text={query.error ? apiError(query.error) : 'Налог не найден.'} error={!!query.error} onClose={onClose} />;
}

function TaxNotice({ title, text, pending = false, error = false, onClose }: {
  title: string; text: string; pending?: boolean; error?: boolean; onClose: () => void;
}) {
  return <BottomSheet visible title={title} presentation="center" hideHandle onClose={onClose}
    footer={<Button title="Закрыть" variant="secondary" size="md" onPress={onClose} />}>
    <SheetScrollView contentContainerStyle={{ gap: spacing.sm }}>
      {pending ? <Loading /> : <Text style={error ? styles.error : styles.muted} accessibilityRole={error ? 'alert' : 'text'}
        translate={!error}>{text}</Text>}
    </SheetScrollView>
  </BottomSheet>;
}

function TaxEditor({ tax, onClose }: { tax?: MenuTax; onClose: () => void }) {
  const [name, setName] = React.useState(tax?.name ?? '');
  const [rate, setRate] = React.useState(tax ? String(tax.rate) : '');
  const initialType = tax?.type ?? 'turnover';
  const [type, setType] = React.useState<MenuTaxType>(initialType);
  const { save } = useTaxMutations();
  const submitting = React.useRef(false);
  const percent = parseTaxRate(rate);
  const valid = !!name.trim() && percent !== undefined;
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

  return <BottomSheet visible title={tax ? 'Редактирование налога' : 'Добавление налога'}
    presentation="center" hideHandle onClose={close}
    footer={<View style={styles.footer}>
      <Button title="Сохранить" size="md" loading={save.isPending} disabled={!valid || save.isPending}
        onPress={() => void saveTax().then((saved) => { if (saved) onClose(); })} />
      <Button title="Отмена" variant="secondary" size="md" onPress={close} disabled={save.isPending} />
    </View>}>
    <SheetScrollView contentContainerStyle={{ gap: spacing.sm }} keyboardShouldPersistTaps="handled">
      <Text style={styles.label} translate>Название</Text>
      <TextInput accessibilityLabel="Название" value={name} onChangeText={setName} maxLength={80} editable={!save.isPending} style={styles.input} />
      <Text style={styles.label} translate>Процент</Text>
      <View style={styles.unitRow}>
        <TextInput accessibilityLabel="Процент" value={rate} onChangeText={setRate} keyboardType="decimal-pad" maxLength={6} editable={!save.isPending}
          style={[styles.input, styles.unitInput, rate !== '' && percent === undefined && { borderColor: colors.danger }]} />
        <Text style={styles.muted}>%</Text>
      </View>
      {rate !== '' && percent === undefined ? <Text style={styles.error} accessibilityRole="alert" translate>
        Укажите процент от 0 до 100 с точностью до двух знаков.
      </Text> : null}
      <Text style={styles.label} translate>Тип</Text>
      <AnchoredSelectScope><Select title="Тип налога" value={type} options={taxTypes} disabled={save.isPending} onChange={setType} /></AnchoredSelectScope>
      <Text style={styles.muted} translate>
        {type === 'vat' ? 'НДС выделяется из цены продажи с учётом скидки.' : 'Налог считается от суммы продажи с учётом скидки.'}
      </Text>
      {save.error && <Text style={styles.error} accessibilityRole="alert">{apiError(save.error)}</Text>}
    </SheetScrollView>
  </BottomSheet>;
}

const styles = StyleSheet.create({
  screen: { padding: spacing.lg, gap: spacing.md },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  icon: { padding: 7 },
  link: { color: colors.primary, fontSize: fontSize.sm },
  muted: { color: colors.textMuted, fontSize: fontSize.sm },
  label: { color: colors.textSecondary, fontSize: fontSize.sm },
  rateFilter: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rateInput: { width: 80, minHeight: 36, height: 36, paddingVertical: 0 },
  unitRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  unitInput: { width: 120 },
  error: { color: colors.danger },
  input: { minHeight: 42, borderWidth: 1, borderRadius: radius.sm, borderColor: colors.border, paddingHorizontal: spacing.md, color: colors.textPrimary },
});
