// Port of PWA features/platform/BillingCatalogPage.tsx: the «Оплата» tab of the platform panel.
import { RefreshControl, ScrollView, View } from '@/components/themed';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { FormCheckbox } from '@/components/FormCheckbox';
import { QrCodeImage } from '@/components/QrCodeImage';
import { PaperView } from '@/components/themed';
import { Text } from '@/components/typography';
import { Button } from '@/components/ui';
import { fill, monthlyPrice } from '@/features/settings/billing/billing-format';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import {
  useBillingCatalog, useBillingCatalogActions, usePlatformBillingSettings, useUpdatePlatformBillingSettings,
  type PlatformBillingProduct, type PlatformBillingSettings,
} from '@/services/api/platform';
import { colors, fontSize, radius, spacing } from '@/theme';
import { ErrorBox, FormField, GhostButton, PageCard, PageSpinner, PlatformInput, act, decimalText, digitsText, notify, platformStyles, usePullRefresh } from './ui';

/** Вкладка «Оплата»: каталог доп. продуктов с ценами и реквизиты, которые кафе видят в окне «Оплатить». */
export function BillingCatalogPage() {
  const catalog = useBillingCatalog();
  const settings = usePlatformBillingSettings();
  const pull = usePullRefresh();
  const [adding, setAdding] = React.useState(false);
  const wide = useWindowDimensions().width >= 768;
  return <ScrollView contentContainerStyle={platformStyles.content} keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={() => pull.run(() => Promise.all([catalog.refetch(), settings.refetch()]))} />}>
    <PageCard title="Дополнительные продукты"
      intro="Цена в месяц в сомах; 0 — бесплатно. Платный продукт попадает в счета кафе, где он подключён, после пробного периода. «Скоро» — виден кафе, но не подключается.">
      {!catalog.data ? catalog.isPending ? <PageSpinner /> : <ErrorBox error={catalog.error} /> : <View style={{ gap: spacing.sm }}>
        {wide ? <View style={[styles.row, styles.head]}>
          <Text style={[styles.headText, styles.nameCell]} translate>Продукт</Text>
          <Text style={[styles.headText, styles.priceCell]} translate>Цена</Text>
          <Text style={[styles.headText, styles.trialCell]} translate>Пробный, дней</Text>
          <Text style={[styles.headText, styles.availableCell]} translate>Доступен</Text>
          <View style={styles.saveCell} />
        </View> : null}
        {catalog.data.map((product) => <ProductRow wide={wide} product={product}
          key={`${product.id}|${product.priceMonthly}|${product.trialDays}|${product.isAvailable}|${product.name}`} />)}
        {adding ? <NewProduct onDone={() => setAdding(false)} />
          : <Button size="md" variant="secondary" title="+ Добавить продукт" style={styles.left} onPress={() => setAdding(true)} />}
      </View>}
    </PageCard>
    <PageCard title="Реквизиты для оплаты"
      intro="Их видит владелец кафе в окне «Оплатить» и в печатном счёте. Онлайн-оплаты нет: после перевода отметьте счёт оплаченным в карточке кафе.">
      {!settings.data ? settings.isPending ? <PageSpinner /> : <ErrorBox error={settings.error} />
        : <SettingsForm key={JSON.stringify(settings.data)} data={settings.data} />}
    </PageCard>
  </ScrollView>;
}

function ProductRow({ product, wide }: { product: PlatformBillingProduct; wide: boolean }) {
  const t = useT();
  const { update } = useBillingCatalogActions();
  const initial = { name: product.name, price: String(Number(product.priceMonthly)), trialDays: String(product.trialDays), isAvailable: product.isAvailable };
  const [form, setForm] = React.useState(initial);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const name = form.name.trim();
  const price = <PlatformInput compact suffix="с/мес" keyboardType="decimal-pad" accessibilityLabel="Цена в месяц" value={form.price}
    onChangeText={(value) => setForm({ ...form, price: decimalText(value) })} />;
  const trial = <PlatformInput compact keyboardType="number-pad" accessibilityLabel="Пробный период, дней" value={form.trialDays}
    onChangeText={(value) => setForm({ ...form, trialDays: digitsText(value, 3) })} />;
  return <View style={[styles.product, wide && styles.row]}>
    <View style={wide ? styles.nameCell : undefined}>
      <PlatformInput compact accessibilityLabel="Название" value={form.name} maxLength={80} onChangeText={(value) => setForm({ ...form, name: value })} />
      <Text style={styles.meta} numberOfLines={wide ? 1 : 2}>
        {product.code}{product.appKey ? ` · ${t('приложение')} «${product.appKey}»` : ''} · {t('сейчас')} {t(monthlyPrice(product.priceMonthly)).toLowerCase()}
        {product.cafesWithSettings ? ` · ${t('кафе со своими настройками')}: ${product.cafesWithSettings}` : ''}
      </Text>
    </View>
    {wide ? <><View style={styles.priceCell}>{price}</View><View style={styles.trialCell}>{trial}</View></>
      : <View style={styles.pair}>
        <FormField label="Цена в месяц" style={platformStyles.flex}>{price}</FormField>
        <FormField label="Пробный, дней" style={platformStyles.flex}>{trial}</FormField>
      </View>}
    <View style={wide ? styles.available : styles.between}>
      <FormCheckbox checked={form.isAvailable} accessibilityLabel="Доступен" style={styles.availableCell} onChange={(isAvailable) => setForm({ ...form, isAvailable })}>
        <Text style={styles.checkText} translate>{form.isAvailable ? 'Да' : 'Скоро'}</Text>
      </FormCheckbox>
      <Button size="md" title="Сохранить" style={styles.save} disabled={!dirty || !name || update.isPending}
        onPress={() => void act(() => update.mutateAsync({
          id: product.id, name, priceMonthly: Number(form.price || 0), trialDays: Number(form.trialDays || 0), isAvailable: form.isAvailable,
        }), fill(t('«{name}» сохранён'), { name }))} />
    </View>
  </View>;
}

function NewProduct({ onDone }: { onDone: () => void }) {
  const { create } = useBillingCatalogActions();
  const [form, setForm] = React.useState({ code: '', name: '', description: '', price: '', trialDays: '14', isAvailable: false });
  const half = useWindowDimensions().width >= 640 ? styles.half : styles.full;
  const ready = /^[a-z][a-z0-9_]{1,39}$/.test(form.code) && form.name.trim().length >= 2;
  const add = async () => {
    const ok = await act(() => create.mutateAsync({
      code: form.code, name: form.name.trim(), description: form.description.trim() || undefined,
      priceMonthly: Number(form.price || 0), trialDays: Number(form.trialDays || 0), isAvailable: form.isAvailable,
    }), 'Продукт добавлен');
    if (ok) onDone();
  };
  return <View style={styles.newProduct}>
    <View style={styles.grid}>
      <FormField label="Код" hint="Латиница, цифры и «_». Потом не меняется." style={half}>
        <PlatformInput compact value={form.code} placeholder="edu_ai_pro" autoCapitalize="none" autoCorrect={false}
          onChangeText={(value) => setForm({ ...form, code: value.toLowerCase() })} />
      </FormField>
      <FormField label="Название" style={half}>
        <PlatformInput compact value={form.name} maxLength={80} placeholder="Программа лояльности" onChangeText={(value) => setForm({ ...form, name: value })} />
      </FormField>
      <FormField label="Описание" style={styles.full}>
        <PlatformInput compact value={form.description} maxLength={300} onChangeText={(value) => setForm({ ...form, description: value })} />
      </FormField>
      <FormField label="Цена в месяц, с" style={half}>
        <PlatformInput compact keyboardType="decimal-pad" value={form.price} placeholder="0" onChangeText={(value) => setForm({ ...form, price: decimalText(value) })} />
      </FormField>
      <FormField label="Пробный период, дней" style={half}>
        <PlatformInput compact keyboardType="number-pad" value={form.trialDays} onChangeText={(value) => setForm({ ...form, trialDays: digitsText(value, 3) })} />
      </FormField>
    </View>
    <FormCheckbox checked={form.isAvailable} accessibilityLabel="Уже доступен кафе (иначе «Скоро»)" style={{ marginTop: spacing.md }}
      onChange={(isAvailable) => setForm({ ...form, isAvailable })}>
      <Text style={styles.checkText} translate>Уже доступен кафе (иначе «Скоро»)</Text>
    </FormCheckbox>
    <View style={styles.buttons}>
      <Button size="md" title="Добавить" disabled={!ready || create.isPending} onPress={() => void add()} />
      <GhostButton title="Отмена" onPress={onDone} />
    </View>
  </View>;
}

type TextField = Exclude<keyof PlatformBillingSettings, 'dueDays' | 'qrImage' | 'paymentNote'>;
const TEXT_FIELDS: { key: TextField; label: string; placeholder: string; numeric?: boolean }[] = [
  { key: 'recipientName', label: 'Получатель', placeholder: 'ОсОО «EDU POS»' },
  { key: 'recipientInn', label: 'ИНН получателя', placeholder: '01234567890123' },
  { key: 'bankName', label: 'Банк', placeholder: 'ОАО «MBank»' },
  { key: 'bankBik', label: 'БИК', placeholder: '103001' },
  { key: 'bankAccount', label: 'Расчётный счёт', placeholder: '1030120000000000' },
  { key: 'managerName', label: 'Менеджер', placeholder: 'Эльдар' },
  { key: 'managerPhone', label: 'Телефон менеджера', placeholder: '+996 700 123 456' },
];

const QR_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const QR_MAX_BYTES = 2 * 1024 * 1024;

function SettingsForm({ data }: { data: PlatformBillingSettings }) {
  const update = useUpdatePlatformBillingSettings();
  const [form, setForm] = React.useState(data);
  const half = useWindowDimensions().width >= 640 ? styles.half : styles.full;
  const dirty = JSON.stringify(form) !== JSON.stringify(data);

  async function pickQr() {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: QR_TYPES, copyToCacheDirectory: true });
      if (result.canceled) return;
      const file = result.assets[0];
      if ((file.mimeType && !QR_TYPES.includes(file.mimeType)) || (file.size ?? 0) > QR_MAX_BYTES) {
        notify('QR-код: PNG, JPG или WEBP до 2 МБ', 'error');
        return;
      }
      const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      setForm((current) => ({ ...current, qrImage: `data:${file.mimeType || 'image/png'};base64,${base64}` }));
    } catch (error) { notify(apiError(error), 'error'); }
  }

  return <View>
    <View style={styles.grid}>
      {TEXT_FIELDS.map((field) => <FormField key={field.key} label={field.label} style={half}>
        <PlatformInput compact value={form[field.key] ?? ''} placeholder={field.placeholder}
          keyboardType={field.key === 'managerPhone' ? 'phone-pad' : 'default'} onChangeText={(value) => setForm({ ...form, [field.key]: value })} />
      </FormField>)}
      <FormField label="Срок оплаты счёта, дней" style={half}>
        <PlatformInput compact keyboardType="number-pad" value={String(form.dueDays)}
          onChangeText={(value) => setForm({ ...form, dueDays: Math.min(60, Number(value.replace(/\D/g, '') || 0)) })} />
      </FormField>
      <FormField label="Подсказка в окне «Оплатить»" style={styles.full}>
        <PlatformInput multiline textAlignVertical="top" style={styles.note} maxLength={500} value={form.paymentNote ?? ''}
          placeholder="Например: переведите по QR и отправьте чек менеджеру в WhatsApp" onChangeText={(value) => setForm({ ...form, paymentNote: value })} />
      </FormField>
    </View>
    <View style={styles.qrRow}>
      <PaperView style={styles.qrBox}>
        {form.qrImage ? <QrCodeImage uri={form.qrImage} label="QR для оплаты" /> : <Text style={styles.qrEmpty} translate>QR не загружен</Text>}
      </PaperView>
      <View style={{ gap: spacing.sm, alignItems: 'flex-start' }}>
        <Button size="md" variant="secondary" title={form.qrImage ? 'Заменить QR-код' : 'Загрузить QR-код'} onPress={() => void pickQr()} />
        {form.qrImage ? <GhostButton danger title="Убрать QR-код" onPress={() => setForm({ ...form, qrImage: null })} /> : null}
      </View>
    </View>
    <Button size="md" title={update.isPending ? 'Сохраняем…' : 'Сохранить'} style={{ ...styles.left, marginTop: spacing.lg }}
      disabled={!dirty || form.dueDays < 1 || update.isPending} onPress={() => void act(() => update.mutateAsync(form), 'Реквизиты сохранены')} />
  </View>;
}

const styles = StyleSheet.create({
  left: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  head: { paddingHorizontal: spacing.md },
  headText: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  nameCell: { flex: 1, minWidth: 0 },
  priceCell: { width: 144 },
  trialCell: { width: 104 },
  availableCell: { width: 84 },
  saveCell: { width: 104 },
  product: { gap: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: 10 },
  meta: { marginTop: 4, fontSize: 12, color: colors.textMuted },
  pair: { flexDirection: 'row', gap: spacing.md },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  available: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  save: { height: 36, minWidth: 104 },
  checkText: { fontSize: fontSize.sm, color: colors.textSecondary },
  newProduct: { borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, padding: spacing.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: spacing.md },
  half: { width: '48.8%' },
  full: { width: '100%' },
  buttons: { marginTop: spacing.md, flexDirection: 'row', gap: spacing.sm },
  note: { height: 84, paddingTop: 8, paddingBottom: 8 },
  qrRow: { marginTop: spacing.lg, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.lg },
  qrBox: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 4 },
  qrEmpty: { paddingHorizontal: 8, fontSize: 12, textAlign: 'center', color: colors.textMuted },
});
