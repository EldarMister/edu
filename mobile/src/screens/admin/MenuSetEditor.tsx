// Port of PWA features/admin/pages/SetEditorPage.tsx: a set as a Poster tech card — main parameters, price with the
// live cost of the draft (POST /admin/sets/preview) and the composition table with «Позиция для сета».
import React, { useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { useEditorDirty } from '@/components/EditorNavigationGuard';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useNotifications } from '@/store/notifications';
import { colors, radius, spacing } from '@/theme';
import { money } from '@/utils/format';
import { useAdminDishes, useSetMutations, type AdminDish } from '@/services/api/admin';
import { useSetCostPreview } from '@/services/api/menuWorkspace';
import { prepStationOptions, usePrepStations } from '@/services/api/prepStations';
import type { PrepStation } from '@/types';
import { salePrice } from './menuRecipeDraft';
import { dishTaxInput, dishTaxValue, MenuTaxSelect } from './MenuTaxSelect';
import { RecipeCostSummary, useVatEnabled } from './MenuRecipeComposition';
import { ListLoadError, PartialCostText } from './MenuWorkspaceUi';
import { WarehouseWorkspace } from './WarehouseWorkspace';

type ComponentRef = { dishId: string; dishVariantId?: string };
type ComponentDraft = ComponentRef & { uid: string; name: string; quantity: number; removable: boolean; replaceable: boolean };
const componentKey = ({ dishId, dishVariantId }: ComponentRef) => JSON.stringify([dishId, dishVariantId ?? null]);

export function SetEditor({ set, onClose }: { set: AdminDish | null; onClose: () => void }) {
  const t = useT();
  const { canAction, canEditSection, canSection } = usePermissions();
  const editable = canEditSection('menu') && canAction('editMenu');
  const showCosts = canSection('warehouse') && canAction('warehouseCosts');
  const vat = useVatEnabled();
  const wide = useWindowDimensions().width >= 640;
  const table = useWindowDimensions().width >= 768;
  const { create, update } = useSetMutations();
  const { stations } = usePrepStations();
  const push = useNotifications((state) => state.push);
  const [name, setName] = useState(set?.name ?? '');
  const [price, setPrice] = useState(set ? String(Number(set.price)) : '');
  const initialTax = dishTaxValue(set ?? undefined);
  const [tax, setTax] = useState(initialTax);
  const [prepStation, setPrepStation] = useState<PrepStation>(set?.prepStation ?? '');
  const [components, setComponents] = useState<ComponentDraft[]>(() => (set?.setComponents ?? []).flatMap((item) => {
    const dish = item.dish ?? item.dishVariant?.dish;
    if (!dish) return [];
    return [{ uid: item.id, dishId: dish.id, dishVariantId: item.dishVariant?.id ?? item.dishVariantId ?? undefined,
      name: item.dishVariant ? `${dish.name} ${item.dishVariant.name}` : dish.name,
      quantity: item.quantity, removable: item.removable, replaceable: item.replaceable }];
  }));
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const submission = useRef(false);
  const pending = create.isPending || update.isPending;
  const dishes = useAdminDishes('', '', editable && adding);
  const priceNumber = salePrice(price);
  const validPrice = priceNumber != null && priceNumber >= 0.01;
  const validQuantities = components.every(({ quantity }) => Number.isSafeInteger(quantity) && quantity >= 1);
  const snapshot = JSON.stringify([name, price, tax, prepStation, components]);
  const [baseline] = useState(snapshot);
  const { markSaved, confirmClose } = useEditorDirty(editable && snapshot !== baseline);
  const preview = useSetCostPreview(showCosts && validQuantities && components.length > 0 ? {
    dishId: set?.id, price: validPrice ? priceNumber : null, ...dishTaxInput(tax), prepStation: prepStation || null,
    components: components.map(({ dishId, dishVariantId, quantity }) => ({ dishId, dishVariantId, quantity })),
  } : null);
  const costBasis = preview.data?.costBasis;
  const showComponentCosts = showCosts && (!costBasis || costBasis === 'components');
  const costLabel = vat ? 'Учётная себестоимость' : 'Себестоимость';
  const existing = new Set(components.map(componentKey));
  const candidates = (dishes.data ?? []).filter((dish) => dish.isActive && !dish.isSet)
    .flatMap((dish) => (dish.variants.length ? dish.variants : [undefined]).map((variant) => {
      const ref = { dishId: dish.id, dishVariantId: variant?.id };
      return { ...ref, id: componentKey(ref), name: variant ? `${dish.name} ${variant.name}` : dish.name };
    })).filter(({ id }) => !existing.has(id));
  const patch = (uid: string, changes: Partial<ComponentDraft>) =>
    setComponents((current) => current.map((item) => item.uid === uid ? { ...item, ...changes } : item));

  function addComponent(id: string) {
    const item = candidates.find((candidate) => candidate.id === id);
    if (!item) return;
    setComponents((current) => current.some((component) => componentKey(component) === id) ? current : [...current,
      { uid: randomUUID(), dishId: item.dishId, dishVariantId: item.dishVariantId, name: item.name, quantity: 1, removable: true, replaceable: true }]);
    setAdding(false);
  }

  async function save() {
    if (!editable || submission.current) return;
    setError('');
    if (!name.trim()) { setError('Укажите название сета'); return; }
    if (!validPrice) { setError('Укажите цену сета от 0,01 с с точностью до двух знаков после запятой'); return; }
    if (!components.length) { setError('Добавьте блюда в состав сета'); return; }
    if (!validQuantities) { setError('Количество каждой позиции должно быть целым числом от 1'); return; }
    const body = {
      name: name.trim(), price: priceNumber, ...(tax !== initialTax ? dishTaxInput(tax) : {}), prepStation: prepStation || null,
      components: components.map(({ dishId, dishVariantId, quantity, removable, replaceable }) => ({ dishId, dishVariantId, quantity, removable, replaceable })),
    };
    submission.current = true;
    try {
      if (set) await update.mutateAsync({ id: set.id, ...body });
      else await create.mutateAsync(body);
      markSaved();
      push({ message: set ? 'Сет обновлён' : 'Сет создан', type: 'success', at: new Date().toISOString() });
      onClose();
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      submission.current = false;
    }
  }
  const close = () => { if (!submission.current) confirmClose(onClose); };

  const addPosition = <FastPressable accessibilityRole="button" disabled={pending} onPress={() => setAdding(true)} style={styles.addLink}>
    <Text style={styles.link} translate>+ Добавить позицию</Text>
  </FastPressable>;
  const picker = <View style={styles.pickerRow}>
    <View style={styles.flex}>
      {dishes.isError ? <ListLoadError error={dishes.error} onRetry={() => void dishes.refetch()} pending={dishes.isFetching} />
        : <AnchoredSelectScope><Select searchable title="Позиция для сета" placeholder={t('Найдите блюдо или вариант…')} value=""
          disabled={pending || dishes.isPending} onChange={addComponent}
          options={candidates.map(({ id, name: label }) => ({ value: id, label, translate: false }))} /></AnchoredSelectScope>}
    </View>
    <FastPressable accessibilityRole="button" accessibilityLabel={t('Отменить добавление позиции')} hitSlop={6} onPress={() => setAdding(false)}
      style={styles.iconBtn}><PwaIcon name="close" size={16} color={colors.textMuted} /></FastPressable>
  </View>;
  const total = preview.data?.foodCost != null ? money(preview.data.foodCost)
    : preview.data?.partialFoodCost != null ? <PartialCostText style={styles.strong} missing={preview.data.missingCosts ?? []}>{money(preview.data.partialFoodCost)}</PartialCostText>
    : t(preview.pending ? 'Расчёт…' : '—');

  return <WarehouseWorkspace title={set ? editable ? 'Редактирование сета' : set.name : 'Добавление сета'} onClose={close}
    footer={<View style={styles.footer}>
      <View style={styles.footerActions}>
        {editable ? <Button title="Сохранить" size="md" fontWeight="600" loading={pending} disabled={pending} onPress={() => void save()} /> : null}
        <FastPressable accessibilityRole="button" disabled={pending} onPress={close} style={styles.ghost}>
          <Text style={styles.text} translate>{editable ? 'Отмена' : 'Закрыть'}</Text></FastPressable>
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error} translate>{error}</Text> : null}
    </View>}>
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View pointerEvents={!editable || pending ? 'none' : 'auto'} style={styles.section} accessibilityLabel={t('Основные параметры')}>
        <SetField wide={wide} label="Название">
          <TextInput style={styles.input} value={name} maxLength={120} onChangeText={setName} accessibilityLabel={t('Название')}
            placeholder={t('Например, обеденный сет')} placeholderTextColor={colors.textLight} />
        </SetField>
        <SetField wide={wide} label="Категория">
          <Text style={styles.readonly}>{set?.category.name ?? t('Сеты')}</Text>
        </SetField>
        <SetField wide={wide} label="Цех приготовления">
          <AnchoredSelectScope><Select title="Цех приготовления" value={prepStation} onChange={setPrepStation} disabled={!editable || pending}
            options={[{ value: '', label: 'По категории' }, ...prepStationOptions(stations, prepStation)]} /></AnchoredSelectScope>
        </SetField>
        <SetField wide={wide} label="Налог">
          <MenuTaxSelect value={tax} onChange={setTax} inherit disabled={!editable || pending} categoryTaxId={set?.category.taxId} />
        </SetField>
      </View>
      <SetField wide={wide} label="Цена">
        <View style={styles.priceContent}>
          <View style={styles.priceBox} pointerEvents={!editable || pending ? 'none' : 'auto'}>
            <TextInput style={[styles.input, styles.priceInput]} value={price} onChangeText={setPrice} keyboardType="decimal-pad"
              accessibilityLabel={t('Цена')} editable={editable && !pending} />
            <Text style={styles.unit} pointerEvents="none">с</Text>
          </View>
          {showCosts && components.length > 0 ? <View style={styles.stackSm}>
            <RecipeCostSummary preview={preview} showCosts showPriceMetrics={validPrice} />
            {costBasis === 'recipe' ? <Text style={styles.muted} translate>Себестоимость по собственной техкарте сета.</Text> : null}
          </View> : null}
        </View>
      </SetField>
      <View style={styles.section}>
        <View style={styles.stackXs}>
          <Text style={styles.heading} translate>Состав сета</Text>
          <Text style={styles.muted} translate>Блюда и варианты, которые входят в одну порцию сета</Text>
        </View>
        {!components.length && !adding ? <View style={styles.emptyBox}>
          <Text style={styles.strong} translate>{editable ? 'Добавьте блюда в состав' : 'Состав сета не задан'}</Text>
          {editable ? addPosition : null}
        </View> : <View style={styles.panel}>
          {table ? <View style={[styles.row, styles.headRow]}>
            <Text style={[styles.head, styles.position]} translate>Позиция</Text>
            <Text style={[styles.head, styles.quantity]} translate>Количество</Text>
            <Text style={[styles.head, styles.option]} translate>Можно убрать</Text>
            <Text style={[styles.head, styles.option]} translate>Можно заменить</Text>
            {showComponentCosts ? <Text style={[styles.head, styles.cost]} translate>{costLabel}</Text> : null}
            {editable ? <View style={styles.remove} /> : null}
          </View> : null}
          {components.map((item, index) => {
            const quote = preview.data?.components?.[index];
            const cost = quote?.dishId === item.dishId && quote.variantId === (item.dishVariantId ?? null) && quote.quantity === item.quantity
              ? quote.foodCost : null;
            const removeButton = editable ? <FastPressable accessibilityRole="button" accessibilityLabel={`${t('Убрать из состава')}: ${item.name}`}
              disabled={pending} hitSlop={6} onPress={() => setComponents((current) => current.filter((row) => row.uid !== item.uid))} style={styles.iconBtn}>
              <PwaIcon name="close" size={16} color={colors.textMuted} /></FastPressable> : null;
            return <View key={item.uid} style={[styles.row, !table && styles.card]} pointerEvents={!editable || pending ? 'box-none' : 'auto'}>
              <View style={[table ? styles.position : styles.fullRow, styles.positionCell]}>
                <Text style={[styles.text, styles.strong, styles.flex]}>{item.name}</Text>
                {!table ? removeButton : null}
              </View>
              <View style={table ? styles.quantity : styles.cardField}>
                {!table ? <Text style={styles.muted} translate>Количество</Text> : null}
                <TextInput style={[styles.input, styles.quantityInput]} keyboardType="number-pad" editable={editable && !pending}
                  accessibilityLabel={`${t('Количество')}: ${item.name}`} value={item.quantity ? String(item.quantity) : ''}
                  onChangeText={(value) => patch(item.uid, { quantity: Number(value) })} />
              </View>
              <SetCheck table={table} label="Можно убрать" name={item.name} checked={item.removable} disabled={!editable || pending}
                onChange={(removable) => patch(item.uid, { removable })} />
              <SetCheck table={table} label="Можно заменить" name={item.name} checked={item.replaceable} disabled={!editable || pending}
                onChange={(replaceable) => patch(item.uid, { replaceable })} />
              {showComponentCosts ? <View style={table ? styles.cost : styles.cardField}>
                {!table ? <Text style={styles.muted} translate>{costLabel}</Text> : null}
                <Text style={[styles.text, table && styles.right]}>{cost != null ? money(cost) : t(preview.pending ? 'Расчёт…' : '—')}</Text>
              </View> : null}
              {table && editable ? <View style={styles.remove}>{removeButton}</View> : null}
            </View>;
          })}
          {adding ? picker : null}
          <View style={styles.compositionFooter}>
            {editable && !adding ? addPosition : <View />}
            {showCosts && components.length > 0 ? <Text style={styles.strong}>{t('Итого')}: {total}</Text> : null}
          </View>
        </View>}
      </View>
    </ScrollView>
  </WarehouseWorkspace>;
}

function SetField({ label, wide, children }: { label: string; wide: boolean; children: React.ReactNode }) {
  return <View style={[styles.field, wide && styles.fieldWide]}>
    <Text style={[styles.label, wide && styles.labelWide]} translate>{label}</Text>
    <View style={styles.flex}>{children}</View>
  </View>;
}

function SetCheck({ table, label, name, checked, disabled, onChange }: {
  table: boolean; label: string; name: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void;
}) {
  const t = useT();
  return <FastPressable accessibilityRole="checkbox" accessibilityLabel={`${t(label)}: ${name}`} accessibilityState={{ checked, disabled }}
    disabled={disabled} onPress={() => onChange(!checked)} style={table ? styles.option : styles.cardCheck}>
    <View style={[styles.checkBox, checked && styles.checkBoxOn]}>{checked ? <PwaIcon name="check" size={12} color={colors.white} /> : null}</View>
    {!table ? <Text style={styles.text} translate>{label}</Text> : null}
  </FastPressable>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  page: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xxl },
  section: { gap: spacing.md, maxWidth: 960 },
  stackSm: { gap: spacing.sm, flexShrink: 1 },
  stackXs: { gap: 2 },
  field: { gap: 6, maxWidth: 640 },
  fieldWide: { flexDirection: 'row', gap: 20 },
  label: { fontSize: 14, fontWeight: '500', color: colors.textSecondary },
  labelWide: { width: 160, paddingTop: 12 },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md,
    fontSize: 15, color: colors.textPrimary, backgroundColor: colors.card },
  readonly: { minHeight: 44, paddingTop: 12, fontSize: 15, color: colors.textSecondary },
  priceContent: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: spacing.lg },
  priceBox: { width: 160, justifyContent: 'center' },
  priceInput: { paddingRight: 28 },
  unit: { position: 'absolute', right: 12, fontSize: 15, color: colors.textMuted },
  heading: { fontSize: 18, fontWeight: '600', color: colors.textPrimary },
  muted: { fontSize: 13, color: colors.textMuted },
  text: { fontSize: 14, color: colors.textPrimary },
  strong: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  right: { textAlign: 'right' },
  link: { fontSize: 14, color: colors.primary },
  addLink: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' },
  emptyBox: { gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.background, padding: spacing.lg },
  panel: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  headRow: { paddingVertical: 4 },
  head: { fontSize: 13, color: colors.textMuted },
  card: { flexWrap: 'wrap', borderRadius: radius.md, borderBottomWidth: 0, backgroundColor: colors.background, padding: 10, rowGap: spacing.sm },
  position: { flex: 3, minWidth: 0 },
  positionCell: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fullRow: { width: '100%' },
  quantity: { width: 96 },
  quantityInput: { minHeight: 40, textAlign: 'right' },
  option: { width: 120, alignItems: 'center' },
  cost: { width: 150, alignItems: 'flex-end' },
  remove: { width: 32, alignItems: 'flex-end' },
  cardField: { width: '45%', gap: 4 },
  cardCheck: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, width: '45%', minHeight: 32 },
  checkBox: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  checkBoxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  compositionFooter: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingTop: spacing.xs },
  footer: { gap: spacing.sm },
  footerActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  ghost: { minHeight: 40, paddingHorizontal: spacing.md, justifyContent: 'center' },
  error: { fontSize: 14, color: colors.danger },
});
