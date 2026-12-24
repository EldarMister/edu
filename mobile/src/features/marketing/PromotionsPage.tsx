// Port of PWA features/admin/pages/marketing/PromotionsPage.tsx: «Маркетинг → Скидки и акции».
import React, { useState } from 'react';
import { ScrollView as HorizontalScroll, StyleSheet, useWindowDimensions } from 'react-native';
import { ScrollView, View } from '@/components/themed';
import { Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { AnchoredSelectScope, Select } from '@/components/Select';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fontSize, radius, spacing } from '@/theme';
import { AdminLoadingSkeleton } from '@/screens/admin/AdminLoadingSkeleton';
import { WorkspaceSearch } from '@/screens/admin/WorkspaceSearch';
import { useRecordCards } from '@/screens/admin/RecordCards';
import { WarehouseDirectorySection } from '@/screens/admin/WarehouseDirectoryTable';
import { WarehouseConfirmDialog, WarehouseRowIconButton, WarehouseRowMenu } from '@/screens/admin/WarehouseUiKit';
import { WarehouseWorkspace } from '@/screens/admin/WarehouseWorkspace';
import { WorkspaceHeaderActions, WorkspaceHeaderCount } from '@/screens/admin/WorkspaceHeader';
import { useChangePromotion, usePromotions } from './api';
import { PromotionEditor } from './PromotionEditor';
import {
  accessLabels, discountLabel, effectiveAccess, fields, promotionDays, promotionPeriod, promotionStatus, promotionStatuses,
  visiblePromotions, type Promotion,
} from './promotionRules';

const STATUS_OPTIONS = promotionStatuses.map((label, index) => ({ label, value: String(index) }));
const statusColor = (status: number) => status === 1 ? colors.success : status === 2 ? colors.primary : colors.textMuted;

export function PromotionsPage() {
  const t = useT();
  const { width } = useWindowDimensions();
  const phone = useRecordCards();
  const query = usePromotions();
  const readOnly = !usePermissions().canEditSection('marketing');
  const save = useChangePromotion();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('0');
  const [removing, setRemoving] = useState<Promotion | null>(null);
  const [editor, setEditor] = useState<{ id?: string; kind?: string } | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const catalog = query.data;
  if (!catalog) return <ScrollView contentContainerStyle={styles.content}>
    {query.isError ? <View style={styles.toolbar}>
      <Text accessibilityRole="alert" style={styles.error}>{apiError(query.error)}</Text>
      <Button title="Повторить" variant="secondary" size="md" onPress={() => void query.refetch()} />
    </View> : <AdminLoadingSkeleton />}
  </ScrollView>;

  const visible = visiblePromotions(catalog.promotions, search, Number(filter));
  const edit = (id?: string, kind?: string) => setEditor({ id, kind });
  const existing = editor?.id ? catalog.promotions.find((promotion) => promotion.id === editor.id) : undefined;
  const accessOf = (promotion: Promotion) => t(accessLabels[effectiveAccess(promotion.access, catalog.paymentTaker)]);
  const kindOf = (promotion: Promotion) => promotion.birthday ? 'Для именинников' : promotion.automatic ? 'Автоматически' : 'Вручную';
  const schedule = (promotion: Promotion) => promotionDays(promotion).map((day) => t(day)).join(', ');
  const period = (promotion: Promotion) => promotionPeriod(promotion, t('без срока'));
  const templateButtons = <View style={styles.templates}>
    <Button title="День рождения −5%" variant="secondary" size="md" onPress={() => edit(undefined, 'birthday')} />
    <Button title="Праздничная скидка −10%" variant="secondary" size="md" onPress={() => edit(undefined, 'holiday')} />
  </View>;
  const actions = (promotion: Promotion) => <View style={styles.actions}>
    {readOnly ? <WarehouseRowIconButton icon="details" label={t('Просмотр акции') + ': ' + promotion.name} onPress={() => edit(promotion.id)} />
      : <WarehouseRowIconButton icon="edit" label={t('Редактировать акцию') + ': ' + promotion.name} onPress={() => edit(promotion.id)} />}
    {!readOnly ? <WarehouseRowMenu label={t('акция') + ' ' + promotion.name} disabled={save.isPending} actions={[
      { label: promotion.enabled ? 'Отключить' : 'Включить', onAction: () => save.mutate({ rule: { ...fields(promotion), enabled: !promotion.enabled }, id: promotion.id }) },
      { label: 'Удалить', danger: true, onAction: () => { save.reset(); setRemoving(promotion); } },
    ]} /> : null}
  </View>;
  const name = (promotion: Promotion) => <View style={styles.nameCell}>
    <FastPressable accessibilityRole="button" onPress={() => edit(promotion.id)} style={styles.nameButton}>
      <Text style={styles.link}>{promotion.name}</Text>
    </FastPressable>
    <Text style={styles.small} translate>{kindOf(promotion)}</Text>
  </View>;
  const status = (promotion: Promotion) => {
    const value = promotionStatus(promotion);
    return <Text style={[styles.cellText, { color: statusColor(value) }]} translate>{promotionStatuses[value]}</Text>;
  };
  const discount = (promotion: Promotion) => <Text style={[styles.cellText, styles.discount]}>{discountLabel(promotion.type, promotion.value)}</Text>;
  // PWA columns: the period from md, the schedule from lg, «Кто оформляет» from sm. A phone fits the table: the hidden
  // columns go under the name.
  const column = phone ? { name: styles.namePhone, discount: styles.discountPhone, status: styles.statusPhone, actions: styles.actionsPhone }
    : { name: styles.nameColumn, discount: styles.discountColumn, status: styles.statusColumn, actions: styles.actionsColumn };
  const showPeriod = width >= 768;
  const showSchedule = width >= 1024;
  const tableWidth = 220 + 104 + (showPeriod ? 190 : 0) + (showSchedule ? 170 : 0) + 160 + 130 + 80;

  return <>
    <WorkspaceHeaderCount count={visible.length} />
    {!readOnly ? <WorkspaceHeaderActions>
      <Button title="Добавить" size="md" onPress={() => edit()} />
    </WorkspaceHeaderActions> : null}
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <AnchoredSelectScope>
        <View style={styles.toolbar}>
          <WorkspaceSearch label="Поиск акций" value={search} onChange={setSearch} />
          <Select title="Статус акции" options={STATUS_OPTIONS} value={filter} onChange={setFilter} style={styles.statusSelect} />
        </View>
      </AnchoredSelectScope>
      {save.error && !removing ? <Text accessibilityRole="alert" style={styles.error}>{apiError(save.error)}</Text> : null}
      {/* PWA: the heading stays over an empty list too. */}
      <View style={[styles.table, !visible.length && styles.tableEmpty]}>
        <HorizontalScroll horizontal scrollEnabled={!phone} keyboardShouldPersistTaps="handled" contentContainerStyle={phone ? styles.fill : styles.grow}>
          <View style={phone ? styles.fill : [styles.grow, { minWidth: tableWidth }]}>
            <View style={[styles.row, styles.head]}>
              <Text style={[styles.headText, column.name]} translate>Название</Text>
              <Text style={[styles.headText, column.discount]} translate>Скидка</Text>
              {showPeriod ? <Text style={[styles.headText, styles.periodColumn]} translate>Период действия</Text> : null}
              {showSchedule ? <Text style={[styles.headText, styles.scheduleColumn]} translate>Расписание</Text> : null}
              {!phone ? <Text style={[styles.headText, styles.accessColumn]} translate>Кто оформляет</Text> : null}
              <Text style={[styles.headText, column.status]} translate>Статус</Text>
              <View style={column.actions} />
            </View>
            {visible.map((promotion) => <View key={promotion.id} style={styles.row}>
              <View style={column.name}>
                {name(promotion)}
                {!showPeriod ? <Text style={styles.small}>{period(promotion)}</Text> : null}
                {phone ? <Text style={styles.small}><Text translate>Оформляет:</Text> {accessOf(promotion)}</Text> : null}
              </View>
              <View style={column.discount}>{discount(promotion)}</View>
              {showPeriod ? <Text style={[styles.cellText, styles.periodColumn]}>{period(promotion)}</Text> : null}
              {showSchedule ? <View style={styles.scheduleColumn}>
                <Text style={styles.cellText}>{schedule(promotion)}</Text>
                <Text style={styles.small}>{promotion.startTime} – {promotion.endTime}</Text>
              </View> : null}
              {!phone ? <Text style={[styles.cellText, styles.accessColumn]}>{accessOf(promotion)}</Text> : null}
              <View style={column.status}>{status(promotion)}</View>
              <View style={column.actions}>{actions(promotion)}</View>
            </View>)}
          </View>
        </HorizontalScroll>
      </View>
      {visible.length ? null : <View style={[styles.empty, !phone && styles.emptyWide]}>
        <Text style={styles.emptyTitle} translate>{catalog.promotions.length ? 'Ничего не найдено' : 'Акций пока нет'}</Text>
        {catalog.promotions.length ? <FastPressable accessibilityRole="button" onPress={() => { setFilter('0'); setSearch(''); }}>
          <Text style={styles.linkText} translate>Сбросить фильтры</Text>
        </FastPressable> : !readOnly ? <>
          <Text style={styles.emptyText} translate>Выберите шаблон или нажмите «Добавить», чтобы задать свои условия.</Text>
          {templateButtons}
        </> : null}
      </View>}
      {visible.length > 0 && !readOnly ? <View style={styles.advanced}>
        <WarehouseDirectorySection label="Добавить по шаблону" expanded={templatesOpen} onPress={() => setTemplatesOpen((open) => !open)} />
        {templatesOpen ? templateButtons : null}
      </View> : null}
    </ScrollView>
    {editor ? existing || (!editor.id && !readOnly)
      ? <PromotionEditor key={editor.id ?? editor.kind ?? 'new'} existing={existing} readOnly={readOnly} catalog={catalog} kind={editor.kind}
        onClose={() => setEditor(null)} />
      : <WarehouseWorkspace form title="Скидки и акции" onClose={() => setEditor(null)}>
        <View style={styles.content}>
          <FastPressable accessibilityRole="button" onPress={() => setEditor(null)}>
            <Text style={styles.linkText} translate>Вернуться к списку акций</Text>
          </FastPressable>
        </View>
      </WarehouseWorkspace> : null}
    {removing ? <WarehouseConfirmDialog title="Удалить акцию?" pending={save.isPending} pendingLabel="Удалить" error={save.error}
      onClose={() => setRemoving(null)} onConfirm={() => save.mutate({ remove: removing.id }, { onSuccess: () => setRemoving(null) })}>
      <Text style={styles.dialogText}>{t('Акция «{name}» станет недоступна при оплате. Оплаченные чеки сохранятся.').replace('{name}', removing.name)}</Text>
    </WarehouseConfirmDialog> : null}
  </>;
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  statusSelect: { width: 176, height: 36, borderRadius: 8 },
  table: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden' },
  tableEmpty: { backgroundColor: 'transparent', borderWidth: 0, borderBottomWidth: 1, borderRadius: 0 },
  grow: { flexGrow: 1 },
  fill: { width: '100%' },
  namePhone: { flex: 1, minWidth: 0, paddingLeft: 10 },
  discountPhone: { width: 66, paddingLeft: 8 },
  statusPhone: { width: 104, paddingLeft: 8 },
  actionsPhone: { width: 76, alignItems: 'flex-end', paddingRight: 4 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  head: { minHeight: 44, borderTopWidth: 0 },
  headText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  nameColumn: { flex: 1, minWidth: 220, paddingHorizontal: spacing.md },
  discountColumn: { width: 104, paddingHorizontal: spacing.md },
  periodColumn: { width: 190, paddingHorizontal: spacing.md },
  scheduleColumn: { width: 170, paddingHorizontal: spacing.md },
  accessColumn: { width: 160, paddingHorizontal: spacing.md },
  statusColumn: { width: 130, paddingHorizontal: spacing.md },
  actionsColumn: { width: 80, paddingHorizontal: spacing.xs, alignItems: 'flex-end' },
  nameCell: { flexShrink: 1, minWidth: 0 },
  nameButton: { paddingVertical: 2 },
  link: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primary },
  linkText: { fontSize: fontSize.sm, color: colors.primary },
  small: { marginTop: 2, fontSize: 12, color: colors.textMuted },
  cellText: { fontSize: fontSize.sm, color: colors.textPrimary },
  discount: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  empty: { alignItems: 'center', gap: spacing.md, paddingVertical: 64, paddingHorizontal: spacing.md },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
  emptyWide: { paddingVertical: 96 },
  emptyText: { maxWidth: 576, fontSize: fontSize.sm, color: colors.textMuted, textAlign: 'center' },
  templates: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
  advanced: { alignSelf: 'flex-start', gap: spacing.sm },
  error: { fontSize: fontSize.sm, color: colors.danger },
  dialogText: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
});
