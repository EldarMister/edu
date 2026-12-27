// PWA MenuImportButton.tsx + warehouse/RecipeExportButton.tsx for the native catalogue toolbar.
import React, { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useQueryClient } from '@tanstack/react-query';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Button } from '@/components/ui';
import { api, apiError } from '@/lib/api';
import { Select } from '@/components/Select';
import { useNotifications } from '@/store/notifications';
import { shareRecipeExport, submitMenuImport, type MenuImportKind, type MenuImportPreview } from '@/services/api/menuWorkspace';
import { colors, spacing } from '@/theme';
import { RecordCard, RecordMetric, useRecordCards } from './RecordCards';
import { shareCsv } from './print';
import { DialogButtons, MenuDialog, ToolIconButton, ToolTextButton } from './MenuWorkspaceUi';
import {
  guessImportMapping, importPayload, ingredientImportFields as ingredientFields, invalidCategoryNumberRow, mapImportRows, validImportMapping,
  type IngredientImportField, type IngredientImportMapping,
} from './ingredientImport';

const templates = {
  goods: { title: 'Импорт товаров', headings: ['Название', 'Категория', 'Цена', 'Ед. измерения'], rows: [['Вода 500 мл', '', '40', 'шт']] },
  recipe: { title: 'Импорт техкарт', headings: ['Название', 'Категория', 'Цена', 'Компонент', 'Брутто', 'Ед. измерения'],
    rows: [['Лепёшка', '', '70', 'Мука', '90', 'г'], ['Лепёшка', '', '70', 'Вода', '40', 'мл']] },
};

export function MenuImportButton({ kind }: { kind: MenuImportKind }) {
  const [open, setOpen] = useState(false);
  return <>
    <ToolTextButton catalogue icon="import" label="Импорт" onPress={() => setOpen(true)} />
    {open ? <MenuImportDialog kind={kind} close={() => setOpen(false)} /> : null}
  </>;
}

type PickedFile = { uri: string; name: string; mimeType?: string | null };

function MenuImportDialog({ kind, close }: { kind: MenuImportKind; close: () => void }) {
  const [file, setFile] = useState<PickedFile>();
  const [preview, setPreview] = useState<MenuImportPreview>();
  // Phones: blocks instead of the table scrolled sideways.
  const cards = useRecordCards();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const notify = useNotifications((state) => state.push);
  const query = useQueryClient();
  const { title, headings, rows } = templates[kind];
  async function pick() {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: [
      'text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '*/*',
    ] });
    if (result.canceled) return;
    const asset = result.assets[0];
    setFile({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType });
    setPreview(undefined);
    setError('');
  }
  async function submit(apply: boolean) {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await submitMenuImport(kind, file, apply);
      if (!apply) { setPreview(data); return; }
      await query.invalidateQueries({ queryKey: ['admin'] });
      notify({ message: `Добавлено ${kind === 'goods' ? 'товаров' : 'техкарт'}: ${data.count}`, type: 'success', at: new Date().toISOString() });
      close();
    } catch (failure) {
      setError(apiError(failure));
      setPreview(undefined);
    } finally {
      setBusy(false);
    }
  }
  return <MenuDialog title={title} tall dismissible={!busy} onClose={() => { if (!busy) close(); }} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" size="md" disabled={busy} onPress={close} style={styles.flex} />
    <Button title={busy ? 'Обработка…' : preview ? 'Провести импорт' : 'Проверить данные'} size="md" style={styles.flex}
      disabled={!file || busy || (!!preview && (!preview.count || !!preview.errors.length))} onPress={() => void submit(!!preview)} />
  </DialogButtons>}>
    <Text style={styles.text} translate>Таблица CSV, XLS или XLSX</Text>
    <Button title={file ? file.name : 'Выбрать файл'} variant="secondary" size="md" disabled={busy} onPress={() => void pick()} />
    <FastPressable accessibilityRole="button" onPress={() => void shareCsv(title, [headings, ...rows]).catch((failure) => setError(apiError(failure)))}>
      <Text style={styles.link} translate>Скачать шаблон</Text>
    </FastPressable>
    <Text style={styles.muted} translate>Укажите название существующей категории или оставьте ячейку пустой для главного экрана. Существующие позиции пропускаются.</Text>
    {kind === 'recipe' ? <Text style={styles.muted} translate>Шаблон предназначен для обычных техкарт. Каждый компонент укажите отдельной строкой, повторяя название и категорию техкарты. Используйте названия из списка ингредиентов и полуфабрикатов.</Text> : null}
    {preview ? <>
      <Text style={styles.text} accessibilityRole="text">К добавлению {preview.count} из {preview.rows.length}</Text>
      {preview.errors.length ? <View accessibilityRole="alert" style={styles.errors}>
        {preview.errors.map(({ row, message }) => <Text key={row} style={styles.error}>Строка {row}. {message}</Text>)}
      </View> : null}
      {cards ? <View>
        {preview.rows.map((row, index) => <RecordCard key={row.row} first={index === 0} title={row.name}>
          <RecordMetric label="Категория" value={row.category} />
          <RecordMetric label="Цена" value={row.price} />
          {kind === 'recipe' ? <RecordMetric label="Компонентов" value={row.components} /> : null}
          <RecordMetric label="Статус" value={row.exists ? 'Уже есть' : 'Новая позиция'} translateValue />
        </RecordCard>)}
      </View> : <ScrollView horizontal>
        <View>
          <View style={[styles.row, styles.head]}>
            {['Название', 'Категория', 'Цена', ...(kind === 'recipe' ? ['Компонентов'] : []), 'Статус'].map((label) =>
              <Text key={label} style={[styles.cell, styles.headText]} translate>{label}</Text>)}
          </View>
          {preview.rows.map((row) => <View key={row.row} style={styles.row}>
            <Text style={styles.cell}>{row.name}</Text><Text style={styles.cell}>{row.category}</Text>
            <Text style={styles.cell}>{row.price}</Text>
            {kind === 'recipe' ? <Text style={styles.cell}>{row.components}</Text> : null}
            <Text style={styles.cell} translate>{row.exists ? 'Уже есть' : 'Новая позиция'}</Text>
          </View>)}
        </View>
      </ScrollView>}
    </> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </MenuDialog>;
}

type Sheet = { headings: string[]; rows: string[][] };
type IngredientCheck = { count: number; rows: { status: string; message: string }[] };

/** PWA warehouse/IngredientImportButton.tsx: read a sheet, map its columns, check, then import. */
export function IngredientImportButton() {
  const [open, setOpen] = useState(false);
  return <>
    <ToolTextButton catalogue icon="import" label="Импорт" onPress={() => setOpen(true)} />
    {open ? <IngredientImportDialog close={() => setOpen(false)} /> : null}
  </>;
}

function IngredientImportDialog({ close }: { close: () => void }) {
  const client = useQueryClient();
  const notify = useNotifications((state) => state.push);
  const [sheet, setSheet] = useState<Sheet>();
  const [mapping, setMapping] = useState<IngredientImportMapping>({ name: -1, category: -1, unit: -1, categoryNumber: -1 });
  const [check, setCheck] = useState<IngredientCheck>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cards = useRecordCards();
  const mapped = mapImportRows(sheet?.rows ?? [], mapping);
  const validMapping = validImportMapping(mapping);
  async function read() {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
    if (result.canceled) return;
    const asset = result.assets[0];
    setBusy(true); setError(''); setCheck(undefined); setSheet(undefined);
    try {
      const body = new FormData();
      body.append('file', { uri: asset.uri, name: asset.name, type: asset.mimeType || 'application/octet-stream' } as unknown as Blob);
      const { data } = await api.post<Sheet>('/admin/warehouse/ingredients/import/read', body, { headers: { 'Content-Type': 'multipart/form-data' } });
      setSheet(data);
      setMapping(guessImportMapping(data.headings));
    } catch (failure) { setError(apiError(failure)); } finally { setBusy(false); }
  }
  async function verify(apply: boolean) {
    const invalid = invalidCategoryNumberRow(mapped);
    if (invalid !== null) {
      setCheck(undefined);
      setError(`Строка ${invalid}. Укажите положительный целый номер категории из справочника.`);
      return;
    }
    setBusy(true); setError('');
    try {
      const { data } = await api.post<IngredientCheck>('/admin/warehouse/ingredients/import', { rows: importPayload(mapped), apply });
      if (apply) {
        await client.invalidateQueries({ queryKey: ['admin', 'warehouse'] });
        notify({ message: `Добавлено ингредиентов: ${data.count}`, type: 'success', at: new Date().toISOString() });
        close();
      } else setCheck(data);
    } catch (failure) { setCheck(undefined); setError(apiError(failure)); } finally { setBusy(false); }
  }
  return <MenuDialog title="Импорт ингредиентов" tall dismissible={!busy} onClose={() => { if (!busy) close(); }} footer={<DialogButtons>
    <Button title="Отмена" variant="secondary" size="md" disabled={busy} onPress={close} style={styles.flex} />
    {sheet ? <Button title={busy ? 'Обработка…' : check ? 'Провести импорт' : 'Проверить данные'} size="md" style={styles.flex}
      disabled={busy || !validMapping || (!!check && (!check.count || check.rows.some((row) => row.status === 'error')))}
      onPress={() => void verify(!!check)} /> : null}
  </DialogButtons>}>
    <Text style={styles.text} translate>Таблица CSV, XLS или XLSX</Text>
    <Button title="Выбрать файл" variant="secondary" size="md" disabled={busy} onPress={() => void read()} />
    <FastPressable accessibilityRole="button" onPress={() => void shareCsv('Шаблон ингредиентов', [Object.values(ingredientFields), ['Мука', 'Бакалея', 'кг', '']])
      .catch((failure) => setError(apiError(failure)))}><Text style={styles.link} translate>Скачать шаблон</Text></FastPressable>
    {sheet ? <View style={{ gap: spacing.sm }}>
      <Text style={styles.text} translate>Сопоставление столбцов</Text>
      <Text style={styles.muted} translate>Для одноимённых категорий укажите номер из справочника.</Text>
      {(Object.keys(ingredientFields) as IngredientImportField[]).map((key) => <View key={key} style={{ gap: 4 }}>
        <Text style={styles.muted} translate>{ingredientFields[key]}</Text>
        <Select title={ingredientFields[key]} value={String(mapping[key])} disabled={busy}
          onChange={(value) => { setMapping({ ...mapping, [key]: Number(value) }); setCheck(undefined); setError(''); }}
          options={[{ value: '-1', label: key === 'category' || key === 'categoryNumber' ? 'Не использовать' : 'Выберите столбец' },
            ...sheet.headings.map((heading, index) => ({ value: String(index), label: heading || `Столбец ${index + 1}`, translate: false }))]} />
      </View>)}
    </View> : null}
    {check ? <>
      <Text style={styles.text}>К добавлению {check.count} из {mapped.length}</Text>
      {cards ? <View>{mapped.map((row, index) => <RecordCard key={index} first={index === 0} title={row.name}>
        <RecordMetric label="Категория" value={importCategory(row)} />
        <RecordMetric label="Ед." value={row.unit} />
        <RecordMetric label="Проверка" wide><Text style={[styles.text, check.rows[index]?.status === 'error' && styles.error]}>{check.rows[index]?.message}</Text></RecordMetric>
      </RecordCard>)}</View> : <View>
        <View style={[styles.row, styles.head]}>
          {['Название', 'Категория', 'Ед.', 'Проверка'].map((label) => <Text key={label} style={[styles.cell, styles.headText]} translate>{label}</Text>)}
        </View>
        {mapped.map((row, index) => <View key={index} style={styles.row}>
          <Text style={styles.cell}>{row.name}</Text><Text style={styles.cell}>{importCategory(row)}</Text><Text style={styles.cell}>{row.unit}</Text>
          <Text style={[styles.cell, check.rows[index]?.status === 'error' && { color: colors.danger }]}>{check.rows[index]?.message}</Text>
        </View>)}
      </View>}
    </> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </MenuDialog>;
}

const importCategory = (row: { category: string; categoryNumber: string }) =>
  [row.category, row.categoryNumber && `№${row.categoryNumber}`].filter(Boolean).join(' · ');

export function RecipeExportButton({ kind, ids, pending }: { kind: 'recipes' | 'preparations'; ids: string[]; pending?: boolean }) {
  const recipes = kind === 'recipes';
  const [open, setOpen] = useState(false);
  const [composition, setComposition] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  async function download() {
    if (submitting.current || !ids.length) return;
    submitting.current = true;
    setExporting(true);
    setError('');
    try {
      await shareRecipeExport(kind, ids, composition);
      setOpen(false);
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      submitting.current = false;
      setExporting(false);
    }
  }
  return <>
    <ToolIconButton icon="export" label="Экспорт" disabled={pending || !ids.length}
      onPress={() => { setComposition(false); setError(''); setOpen(true); }} />
    {open ? <MenuDialog title={recipes ? 'Экспорт техкарт' : 'Экспорт полуфабрикатов'} dismissible={!exporting}
      onClose={() => { if (!submitting.current) setOpen(false); }} footer={<DialogButtons>
        <Button title="Отмена" variant="secondary" size="md" disabled={exporting} onPress={() => setOpen(false)} style={styles.flex} />
        <Button title={exporting ? 'Выгрузка…' : 'Выгрузить'} icon="export" size="md" disabled={exporting || !ids.length}
          onPress={() => void download()} style={styles.flex} />
      </DialogButtons>}>
      <FastPressable accessibilityRole="checkbox" accessibilityState={{ checked: composition }} disabled={exporting}
        onPress={() => setComposition(!composition)} style={styles.check}>
        <View style={[styles.box, composition && styles.boxOn]}>{composition ? <PwaIcon name="check" size={14} color={colors.white} /> : null}</View>
        <Text style={styles.text} translate>С составом</Text>
      </FastPressable>
      <Text style={styles.muted} translate>В Excel попадут позиции по текущим фильтрам.</Text>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </MenuDialog> : null}
  </>;
}

export function Checkbox({ checked, label, description, onChange, disabled }: {
  checked: boolean; label: string; description?: string; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  return <FastPressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled: !!disabled }}
    disabled={disabled} onPress={() => onChange(!checked)} style={[styles.check, description ? styles.checkTop : null, disabled && { opacity: 0.5 }]}>
    <View style={[styles.box, checked && styles.boxOn]}>{checked ? <PwaIcon name="check" size={14} color={colors.white} /> : null}</View>
    {description ? <View style={styles.flex}>
      <Text style={styles.text} translate>{label}</Text>
      <Text style={styles.checkNote} translate>{description}</Text>
    </View> : <Text style={styles.text} translate>{label}</Text>}
  </FastPressable>;
}

export function RadioRow({ checked, label, description, onPress, disabled }: {
  checked: boolean; label: string; description?: string; onPress: () => void; disabled?: boolean;
}) {
  return <FastPressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked, disabled: !!disabled }}
    disabled={disabled} onPress={onPress} style={[styles.radioRow, disabled && { opacity: 0.5 }]}>
    <View style={[styles.radio, checked && styles.radioOn]}>{checked ? <View style={styles.radioDot} /> : null}</View>
    <View style={styles.flex}>
      <Text style={[styles.radioLabel, description ? styles.radioStrong : null, checked && description ? { color: colors.primary } : null]} translate>{label}</Text>
      {description ? <Text style={styles.muted} translate>{description}</Text> : null}
    </View>
  </FastPressable>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  text: { fontSize: 14, color: colors.textPrimary },
  muted: { fontSize: 13, color: colors.textSecondary },
  link: { fontSize: 14, color: colors.primary },
  error: { fontSize: 14, color: colors.danger },
  errors: { gap: 4 },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  head: { backgroundColor: colors.background },
  headText: { color: colors.textMuted, fontWeight: '500' },
  cell: { width: 120, paddingHorizontal: 8, paddingVertical: 8, fontSize: 13, color: colors.textPrimary },
  check: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  checkTop: { alignItems: 'flex-start' },
  checkNote: { fontSize: 12, color: colors.textMuted },
  box: { width: 20, height: 20, borderRadius: 4, borderWidth: 1.5, borderColor: colors.slate300, alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  radioRow: { minHeight: 44, flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.sm },
  radio: { marginTop: 2, width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: colors.slate300, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary },
  radioLabel: { fontSize: 14, color: colors.textPrimary },
  radioStrong: { fontWeight: '600' },
});
