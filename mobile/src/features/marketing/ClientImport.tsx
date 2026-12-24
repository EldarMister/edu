// Port of PWA features/admin/pages/marketing/ClientImport.tsx: a list of clients from a table.
import React, { useState } from 'react';
import { Buffer } from 'buffer';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { isAxiosError } from 'axios';
import { View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { Button } from '@/components/ui';
import { financeMoney } from '@/features/finance/format';
import { api, apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { DialogButtons, MenuDialog } from '@/screens/admin/MenuWorkspaceUi';
import { shareCsv } from '@/screens/admin/print';
import { failure, useImportClients, type ClientGroup } from '@/services/api/loyalty';
import { DataTable } from './DataTable';
import { dialogStyles, formStyles } from './formParts';
import { cardText, clientRows, csvTable, importProblem, unknownGroups, type ClientTable } from './loyaltyValues';

const UNREADABLE = 'Не удалось прочитать файл. Подойдёт таблица CSV, XLS или XLSX';
const PREVIEW = 50;

/** Excel needs a library the app does not have: the server reads it, as for the ingredients. A CSV is read here. */
async function readTable(file: DocumentPicker.DocumentPickerAsset): Promise<string[][]> {
  if (/\.xlsx?$/i.test(file.name)) {
    const body = new FormData();
    body.append('file', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' } as unknown as Blob);
    const { data } = await api.post<{ headings: string[]; rows: string[][] }>('/admin/warehouse/ingredients/import/read', body,
      { headers: { 'Content-Type': 'multipart/form-data' } });
    return [data.headings, ...data.rows];
  }
  if (!/\.csv$/i.test(file.name) && !file.mimeType?.startsWith('text/')) throw new Error(UNREADABLE);
  return csvTable(Buffer.from(await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 }), 'base64'));
}

/** The server answered but would not take the workbook: several sheets, over 1000 rows, or no right to receive stock. */
const refused = (error: unknown) => isAxiosError(error) && !!error.response;

export function ClientImport({ groups, onClose }: { groups: ClientGroup[]; onClose: () => void }) {
  const t = useT();
  const [parsed, setParsed] = useState<ClientTable | null>(null);
  const [filename, setFilename] = useState('');
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const save = useImportClients();
  const busy = reading || save.isPending;
  const unknown = unknownGroups(parsed?.rows ?? [], groups);
  const newcomers = groups.find(({ isDefault }) => isDefault)?.name ?? '';
  async function pick() {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
    if (result.canceled) return;
    const [file] = result.assets;
    setParsed(null);
    setFilename(file.name);
    setError('');
    save.reset();
    setReading(true);
    try {
      const table = clientRows(await readTable(file));
      const problem = importProblem(table, t);
      if (problem) setError(problem);
      else setParsed(table);
    } catch (cause) {
      setError(refused(cause) ? t('Не удалось прочитать файл. Сохраните таблицу в формате CSV и выберите её снова')
        : isAxiosError(cause) ? apiError(cause) : t(UNREADABLE));
    } finally {
      setReading(false);
    }
  }
  const template = () => void shareCsv(t('Шаблон клиентов'), [['ФИО', 'Номер карты', 'Группа', 'Бонусы'], ['Асанова Айгуль', '100245', newcomers, '150']])
    .catch((cause) => setError(apiError(cause)));
  const problem = error || failure(save.error);
  const rows = parsed?.rows ?? [];
  return <MenuDialog title="Импорт клиентов" tall dismissible={!busy} onClose={() => { if (!busy) onClose(); }} footer={<View style={dialogStyles.footer}>
    <DialogButtons>
      <Button title="Отмена" variant="secondary" size="md" disabled={busy} onPress={onClose} />
      <Button title={save.isPending ? 'Загружаем…' : rows.length ? t('Добавить') + ': ' + rows.length : 'Добавить'} size="md"
        disabled={busy || !rows.length || !!parsed?.errors.length || !!unknown.length} onPress={() => save.mutate(rows, { onSuccess: onClose })} />
    </DialogButtons>
  </View>}>
    <View style={dialogStyles.field}>
      <Text style={formStyles.text} translate>Таблица CSV, XLS или XLSX</Text>
      <View style={dialogStyles.file}>
        <Button title={reading ? 'Обработка…' : 'Выбрать файл'} variant="secondary" size="md" disabled={busy} onPress={() => void pick()} />
        {filename ? <Text style={[dialogStyles.text, dialogStyles.filename]} numberOfLines={1}>{filename}</Text> : null}
      </View>
    </View>
    <FastPressable accessibilityRole="button" hitSlop={8} onPress={template}><Text style={formStyles.link} translate>Скачать шаблон</Text></FastPressable>
    <Text style={dialogStyles.text}>{t('Нужен столбец «ФИО», остальные — по желанию. Без группы клиент попадёт в «{name}». Клиенты с уже известной картой пропускаются (без карты — с тем же именем), поэтому список можно загрузить повторно.')
      .replace('{name}', newcomers)}</Text>
    {parsed?.errors.length ? <View accessibilityRole="alert" style={dialogStyles.errors}>
      {parsed.errors.slice(0, PREVIEW).map(({ row, message }) => <Text key={row} style={formStyles.error}>{t('Строка')} {row}: {t(message)}</Text>)}
      {parsed.errors.length > PREVIEW ? <Text style={formStyles.error}>{t('…и ещё {count}').replace('{count}', String(parsed.errors.length - PREVIEW))}</Text> : null}
    </View> : null}
    {unknown.length ? <Text accessibilityRole="alert" style={formStyles.error}>
      {t('Нет таких групп: {names}. Создайте их в «Группах клиентов» или исправьте таблицу.').replace('{names}', unknown.join(', '))}</Text> : null}
    {rows.length ? <View>
      <DataTable flush columns={[{ key: 'name', label: 'ФИО', flex: 2 }, { key: 'card', label: 'Номер карты', flex: 1.4 }, { key: 'group', label: 'Группа', flex: 1.4 },
        { key: 'balance', label: 'Бонусы', numeric: true }]}
        rows={rows.slice(0, PREVIEW).map((row, index) => ({ id: String(index), cells: { name: row.name, card: cardText(row.cardNumber ?? null) || '—',
          group: row.group ?? newcomers, balance: financeMoney(row.balance ?? 0) } }))} />
      {rows.length > PREVIEW ? <Text style={[formStyles.muted, dialogStyles.more]}>{t('…и ещё {count}').replace('{count}', String(rows.length - PREVIEW))}</Text> : null}
    </View> : null}
    {problem ? <Text accessibilityRole="alert" style={formStyles.error}>{problem}</Text> : null}
  </MenuDialog>;
}
