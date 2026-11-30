import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { ActivityIndicator, ScrollView, View } from '@/components/themed';
import * as Crypto from 'expo-crypto';
import { isAxiosError } from 'axios';
import { Alert, Text } from '@/components/typography';
import { FastPressable } from '@/components/FastPressable';
import { PwaIcon } from '@/components/PwaIcon';
import { Select } from '@/components/Select';
import { Button, Card, Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { apiError } from '@/lib/api';
import {
  purchaseNumber as formatPurchaseNumber, useIngredients, useLastPurchasePrices, usePurchase, usePurchaseMutations, useWarehouseLocations, useWarehousePackages, useWarehouseSuppliers,
  type Purchase, type WarehouseLocation,
} from '@/services/api/warehouse';
import { unitLabel, unitsForType, type UnitCode } from '@/services/api/warehouseUnits';
import { useStockDocuments } from '@/services/api/stockDocuments';
import { colors, radius, spacing } from '@/theme';
import { useNotifications } from '@/store/notifications';
import { balanceMoney } from '@/utils/warehouseBalance';
import {
  changePurchaseLineUnit, newPurchaseLine, purchaseCustomUnits, purchaseLastPrice, purchaseLineGross, purchaseLineInput,
  purchaseMoney, purchaseNumber, purchasePriceFromTotal, purchaseQuantity, purchaseTaxTotal, savedPurchaseLine, type PurchaseFormLine,
} from '@/utils/warehousePurchaseForm';
import {
  warehouseDateTimeIso, warehouseLocalTime, warehouseTimeDisplay, warehouseTimingError, warehouseTimingFor, warehouseTimingValue,
} from '@/utils/warehouseTiming';
import { WarehouseDateTimeField, WarehouseTimingField } from './WarehouseTimingField';
import { WarehouseSupplierReturnForm } from './WarehouseSupplierReturnForm';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { WarehousePurchaseSettlement } from './WarehousePurchaseSettlement';
import { WarehouseSupplierForm } from './WarehouseSupplierForm';
import { WarehousePurchaseInvoiceImport } from './WarehousePurchaseInvoiceImport';
import { WarehouseToolButton } from './WarehouseUiKit';
import { printWarehouseTable } from './warehouseMovementPrint';
import { usePurchaseTaxOptions } from '@/services/api/warehousePurchasing';
import { invoiceRows, invoiceSupplierMatch, invoiceUnit, type InvoicePreview } from '@/utils/warehouseInvoiceImport';

const addSupplier = '__add_supplier';

type Props = {
  purchaseId: string | null;
  warehouse?: WarehouseLocation;
  warehouseLabel: (id?: string | null) => string;
  onClose: () => void;
  inline?: boolean;
  initialCorrecting?: boolean;
  /** Opens invoice recognition right away (PWA «Импорт с ИИ»). */
  importInvoice?: boolean;
  /** Opens the payment dialog of a posted supply. */
  openPayment?: boolean;
  /** «Сохранить и перейти к оплате»: called with the saved supply. */
  onProcessPayment?: (id: string) => void;
};

function PurchasePanel({ title, inline, onClose, footer, children }: React.PropsWithChildren<{
  title: string;
  inline?: boolean;
  onClose: () => void;
  footer?: React.ReactNode;
}>) {
  if (inline) return <View style={styles.panel}>{children}{footer}</View>;
  return <WarehouseWorkspace title={title} onClose={onClose} footer={footer}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>{children}</ScrollView>
  </WarehouseWorkspace>;
}

export function PurchaseEditor({ purchaseId, initialCorrecting = false, importInvoice = false, openPayment = false, ...props }: Props) {
  const query = usePurchase(purchaseId);
  const [reloadCount, setReloadCount] = useState(0);
  const [correcting, setCorrecting] = useState(initialCorrecting);
  const [supplierReturn, setSupplierReturn] = useState<{ documentId: string } | { sourcePurchaseId: string; warehouseId?: string } | null>(null);
  const title = query.data ? `Поставка ${formatPurchaseNumber(query.data.number)}` : purchaseId ? 'Поставка' : 'Новая поставка';
  if (supplierReturn) return <WarehouseSupplierReturnForm {...supplierReturn} onClose={() => setSupplierReturn(null)} />;
  if (purchaseId && !query.data) return <PurchasePanel {...props} title={title}>
    {query.isError ? <View style={styles.stack}>
      <Text style={styles.error}>{apiError(query.error)}</Text>
      <Button title="Повторить загрузку" variant="secondary" onPress={() => void query.refetch()} />
    </View> : <ActivityIndicator color={colors.primary} />}
  </PurchasePanel>;
  const openedVersion = query.data?.status === 'completed' && !correcting ? query.data.updatedAt : '';
  return <PurchaseForm key={`${purchaseId ?? 'new'}:${reloadCount}:${correcting}:${openedVersion}`}
    {...props} title={title} purchase={query.data} correcting={correcting} onCorrecting={setCorrecting}
    importInvoice={importInvoice} openPayment={openPayment}
    onStartReturn={(sourcePurchaseId, warehouseId) => setSupplierReturn({ sourcePurchaseId, warehouseId })}
    onOpenReturn={(documentId) => setSupplierReturn({ documentId })}
    onReload={async () => {
      const result = await query.refetch({ throwOnError: true });
      if (result.data) setReloadCount((value) => value + 1);
    }} />;
}

function PurchaseForm({ title, warehouse, warehouseLabel, onClose, inline, purchase, correcting, onCorrecting,
  onStartReturn, onOpenReturn, onReload, importInvoice, openPayment, onProcessPayment }: Omit<Props, 'purchaseId' | 'initialCorrecting' | 'importInvoice' | 'openPayment'> & {
  importInvoice: boolean;
  openPayment: boolean;
  title: string;
  purchase?: Purchase;
  correcting: boolean;
  onCorrecting: (value: boolean) => void;
  onStartReturn: (purchaseId: string, warehouseId?: string) => void;
  onOpenReturn: (documentId: string) => void;
  onReload: () => Promise<void>;
}) {
  const [original] = useState(purchase);
  const [requestKey] = useState(() => Crypto.randomUUID());
  const noSupplier = { id: '', name: 'Без поставщика' };
  const originalSupplier = original && (original.supplierId || (original.supplier && original.supplier !== noSupplier.name))
    ? { id: original.supplierId ?? 'legacy-supplier', name: original.supplier } : noSupplier;
  const [supplier, setSupplier] = useState(originalSupplier);
  const [newSupplier, setNewSupplier] = useState(false);
  const [readingInvoice, setReadingInvoice] = useState(false);
  const [imported, setImported] = useState<{ filename: string; preview: InvoicePreview; entireInvoice: boolean }>();
  const [note, setNote] = useState(original?.note ?? '');
  const [correctionsOpen, setCorrectionsOpen] = useState(false);
  const [invoiceTime, setInvoiceTime] = useState(() => warehouseLocalTime(original?.date));
  const [timing, setTiming] = useState(() => warehouseTimingFor(original?.effectiveAt));
  const [lines, setLines] = useState<PurchaseFormLine[]>(() => original?.items?.length
    ? original.items.map(savedPurchaseLine) : [newPurchaseLine(Crypto.randomUUID())]);
  const [discount, setDiscount] = useState(String(original?.discount ?? 0));
  const [discountVisible, setDiscountVisible] = useState(Number(original?.discount ?? 0) > 0);
  const [warehouseSelection, setWarehouseSelection] = useState(original?.warehouseId ?? warehouse?.id ?? '');
  const [errorText, setErrorText] = useState('');
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const working = React.useRef(false);
  const wide = useWindowDimensions().width >= 850;
  const permissions = usePermissions();
  const notify = useNotifications((state) => state.push);
  const completed = original?.status === 'completed';
  const canEdit = permissions.canEditSection('warehouse') && permissions.can('actions.warehouseReceive') && permissions.can('actions.warehouseCosts');
  const canCreateSupplier = permissions.canEditSection('warehouse') && permissions.canAction('warehouseSettings');
  const editable = canEdit && (!original || original.status === 'draft' || (completed && correcting));
  const stockEditable = editable && (!completed || original?.canCorrectStock === true);
  const historical = completed && original?.historicalStockCorrection === true;
  const compositionEditable = stockEditable && !historical;
  const locations = useWarehouseLocations();
  const defaultWarehouse = locations.data?.locations.find(({ isDefault }) => isDefault);
  const warehouseId = warehouseSelection || defaultWarehouse?.id;
  const ingredients = useIngredients('', warehouseId, stockEditable);
  const packages = useWarehousePackages(compositionEditable);
  const suppliers = useWarehouseSuppliers(editable);
  const supplierOptions = [noSupplier, ...(suppliers.data ?? []).map(({ id, name }) => ({ id, name }))];
  if (!supplierOptions.some(({ id }) => id === originalSupplier.id)) supplierOptions.push(originalSupplier);
  const taxOptions = usePurchaseTaxOptions(stockEditable);
  const showTax = !!taxOptions.data?.length || !!original?.items?.some((item) => item.taxId) || lines.some((line) => line.sourceTax);
  const rateFor = (line: PurchaseFormLine) => {
    if (!line.taxId) return 0;
    if (line.saved?.taxId === line.taxId && line.saved.taxRate != null) return line.saved.taxRate;
    return Number(taxOptions.data?.find((tax) => tax.id === line.taxId)?.rate ?? 0);
  };
  const lastPrices = useLastPurchasePrices(lines.map(({ ingredientId }) => ingredientId), warehouseId, original?.id, stockEditable);
  const returns = useStockDocuments('supplier_return', original?.warehouseId ?? undefined, undefined, !!completed && canEdit);
  const linkedReturns = (returns.data ?? []).filter(({ sourcePurchaseId }) => sourcePurchaseId === original?.id);
  const availablePackages = packages.data ?? [];
  const ingredientById = new Map((ingredients.data ?? []).map((ingredient) => [ingredient.id, ingredient]));
  const ingredientOptions = (ingredients.data ?? []).filter(({ isActive, preparationMode }) => isActive && preparationMode !== 'virtual')
    .map(({ id, name, category }) => ({ value: id, label: name, searchText: category ?? undefined, translate: false }));
  const mutations = usePurchaseMutations();
  const busy = readingInvoice || reloading || mutations.create.isPending || mutations.update.isPending || mutations.cancel.isPending;
  const subtotal = purchaseMoney(lines.reduce((total, line) => total + (Number.isFinite(purchaseLineGross(line)) ? purchaseLineGross(line) : 0), 0));
  const discountAmount = discount.trim() ? purchaseNumber(discount) : 0;
  const safeDiscount = Number.isFinite(discountAmount) ? discountAmount : 0;
  const taxTotal = !stockEditable && original ? purchaseMoney((original.items ?? []).reduce((sum, item) => sum + (item.taxAmount ?? 0), 0))
    : purchaseTaxTotal(lines.map((line) => ({ amount: Number.isFinite(purchaseLineGross(line)) ? purchaseLineGross(line) : 0, rate: rateFor(line) })), safeDiscount);
  const total = purchaseMoney(subtotal - safeDiscount + taxTotal);
  const signature = JSON.stringify({ supplier, note, invoiceTime, timing, lines, discount, warehouseSelection });
  const initialSignature = React.useRef(signature).current;

  const updateLine = (key: string, update: (line: PurchaseFormLine) => PurchaseFormLine) =>
    setLines((current) => current.map((line) => line.key === key ? update(line) : line));

  function selectTax(line: PurchaseFormLine, taxId: string): PurchaseFormLine {
    const change: Partial<PurchaseFormLine> = { taxId: taxId || null, taxReview: false };
    if (line.taxReview && line.sourceTax?.totalWithTax != null && !line.price.trim() && line.gross === undefined) {
      const rate = Number(taxOptions.data?.find((tax) => tax.id === taxId)?.rate ?? 0);
      change.gross = String(purchaseMoney(line.sourceTax.totalWithTax / (1 + rate / 100)));
      change.price = purchasePriceFromTotal(line.quantity, change.gross);
    }
    return { ...line, ...change };
  }

  function addInvoice(preview: InvoicePreview, filename: string, fileIds: string[]) {
    const entered = lines.filter((line) => line.ingredientId || line.quantity.trim() || line.price.trim() || line.gross?.trim() || line.sourceName);
    const added = invoiceRows(preview.lines, ingredients.data ?? [], taxOptions.data, () => Crypto.randomUUID())
      .map((line) => ({ ...line, invoiceFiles: fileIds }));
    setLines([...entered, ...added]);
    const known = invoiceSupplierMatch(preview.supplier, suppliers.data ?? []);
    if (!supplier.id && known) setSupplier({ id: known.id, name: known.name });
    if (preview.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(preview.invoiceDate)) setInvoiceTime((current) => ({ ...current, date: preview.invoiceDate }));
    setImported({ filename, preview, entireInvoice: entered.length === 0 });
    setErrorText('');
  }

  function printSupply() {
    const heading = original ? `Поставка ${formatPurchaseNumber(original.number)}${editable ? ' · черновик печати' : ''}` : 'Новая поставка · черновик печати';
    const operationAt = warehouseTimingValue(timing, original?.effectiveAt) ?? original?.effectiveAt ?? original?.postedAt ?? original?.date ?? new Date().toISOString();
    const locationName = locations.data?.locations.find(({ id }) => id === warehouseId)?.name ?? '—';
    const caption = `${warehouseTimeDisplay(operationAt)} · ${locationName} · ${supplier.name}`;
    const hasDiscount = stockEditable && safeDiscount > 0;
    const headings = ['Наименование', 'Фасовка', 'Количество', 'Цена за единицу', hasDiscount ? 'Сумма до скидки без налога' : 'Сумма без налога',
      ...(showTax ? ['Налог', ...(!hasDiscount ? ['Сумма с налогом'] : [])] : [])];
    const printed = lines.filter((line) => line.ingredientId || line.sourceName).map((line) => {
      const ingredient = ingredientById.get(line.ingredientId);
      const pack = availablePackages.find(({ id }) => line.unit === `package:${id}`);
      const customIndex = line.unit.startsWith('custom:') ? Number(line.unit.slice(7)) : undefined;
      const customPack = customIndex !== undefined ? purchaseCustomUnits(ingredient)[customIndex]?.name : undefined;
      const unit = line.saved?.packageName || pack?.name || customPack || (line.unit ? unitLabel(line.unit as UnitCode) : '—');
      const amount = !stockEditable && line.saved ? line.saved.total : purchaseLineGross(line);
      const rate = rateFor(line);
      const tax = !stockEditable && line.saved ? line.saved.taxAmount ?? 0 : purchaseMoney(amount * rate / 100);
      const taxName = line.saved?.taxId === line.taxId ? line.saved?.taxName : taxOptions.data?.find(({ id }) => id === line.taxId)?.name;
      return [ingredient?.name ?? line.saved?.ingredientName ?? line.sourceName ?? '—', unit,
        purchaseNumber(line.quantity).toLocaleString('ru-RU', { maximumFractionDigits: 3 }),
        line.price.trim() ? balanceMoney(purchaseNumber(line.price)) : '—', balanceMoney(amount),
        ...(showTax ? [line.taxId ? `${rate}%${taxName ? ` (${taxName})` : ''}` : 'Без налога',
          ...(!hasDiscount ? [balanceMoney(purchaseMoney(amount + tax))] : [])] : [])];
    });
    const summary = [
      safeDiscount > 0 ? `Скидка — ${balanceMoney(safeDiscount)}` : '',
      showTax ? `Налог — ${balanceMoney(taxTotal)}` : '',
      `Итого — ${balanceMoney(stockEditable ? total : original?.totalAmount ?? 0)}`,
      !editable && original?.debtAmount != null ? `К оплате — ${balanceMoney(original.debtAmount)}` : '',
      note.trim(),
    ].filter(Boolean).join('\n');
    void printWarehouseTable(heading, caption, headings, printed, { title: 'Итого по поставке', text: summary })
      .catch((error) => setErrorText(apiError(error)));
  }

  async function save(complete: boolean, processPayment = false) {
    if (busy || stale || !editable || working.current) return;
    const date = warehouseDateTimeIso(invoiceTime, original?.date);
    if (!date) {
      setErrorText('Укажите дату и время накладной.');
      return;
    }
    if (original && completed && !original.updatedAt) {
      setErrorText('Обновите поставку перед исправлением.');
      setStale(true);
      return;
    }
    if (stockEditable && (!warehouseId || !Number.isFinite(discountAmount) || discountAmount < 0 || discountAmount > subtotal)) {
      if (warehouseId) setDiscountVisible(true);
      setErrorText(warehouseId ? 'Скидка должна быть от 0 до суммы товаров.' : 'Выберите склад.');
      return;
    }
    const effectiveAt = warehouseTimingValue(timing, original?.effectiveAt);
    if (!completed && (effectiveAt === undefined || warehouseTimingError(timing))) {
      setErrorText(warehouseTimingError(timing) || 'Проверьте дату складской операции.');
      return;
    }
    // Keep the original link and label when editing other fields, even if the supplier is archived.
    const metadata = {
      ...(original && supplier.id === originalSupplier.id ? {} : { supplier: supplier.id ? supplier.name : '', supplierId: supplier.id || undefined }),
      date, note: note.trim() || null,
    };
    const enteredLines = lines.filter((line) => line.ingredientId || line.quantity.trim() || line.price.trim() || line.gross?.trim() || line.sourceName);
    if (stockEditable && enteredLines.some((line) => line.taxReview)) {
      setErrorText('Сверьте налог с накладной и выберите ставку.');
      return;
    }
    if (stockEditable && enteredLines.some((line) => line.ingredientId && !line.unit)) {
      setErrorText('Укажите единицу из накладной.');
      return;
    }
    const items = stockEditable ? enteredLines.map((line) => purchaseLineInput(line, ingredientById.get(line.ingredientId))) : undefined;
    if (stockEditable && (!items?.length || items.some((item) => item === null))) {
      setErrorText('Добавьте товары и проверьте количество, единицы и цену.');
      return;
    }
    const stock = items?.every((item) => item !== null) ? { items, discount: discountAmount, warehouseId } : {};
    setErrorText('');
    working.current = true;
    try {
      const saved = original ? await mutations.update.mutateAsync({
        id: original.id, expectedUpdatedAt: original.updatedAt, ...metadata, ...stock,
        ...(!completed ? { effectiveAt, complete } : {}),
      }) : items?.every((item) => item !== null) ? await mutations.create.mutateAsync({
        ...metadata, supplier: supplier.id ? supplier.name : '', requestKey, items, discount: discountAmount, warehouseId, effectiveAt, complete,
      }) : undefined;
      notify({ message: completed ? 'Исправления поставки сохранены' : complete
        ? 'Поставка проведена. Остатки обновлены.' : 'Черновик сохранён. Остатки не изменились.', type: 'success', at: new Date().toISOString() });
      if (processPayment && onProcessPayment && saved) onProcessPayment(saved.id);
      else onClose();
    } catch (error) {
      const message = apiError(error);
      setErrorText(message);
      setStale(!!original && isAxiosError(error) && error.response?.status === 409 && message.includes('Поставка изменилась'));
    } finally {
      working.current = false;
    }
  }

  async function reload() {
    setReloading(true);
    try { await onReload(); }
    catch (error) { setErrorText(apiError(error)); }
    finally { setReloading(false); }
  }

  function cancelDraft() {
    if (!original) return;
    Alert.alert('Отменить поставку?', 'Черновик будет отменён.', [
      { text: 'Назад', style: 'cancel' },
      { text: 'Отменить поставку', style: 'destructive', onPress: () => {
        void mutations.cancel.mutateAsync(original.id).then(onClose).catch((error) => setErrorText(apiError(error)));
      } },
    ]);
  }

  function close() {
    if (busy) return;
    if (!editable || signature === initialSignature) {
      onClose();
      return;
    }
    Alert.alert('Есть несохранённые изменения', 'Изменения в поставке ещё не сохранены.', [
      { text: 'Продолжить редактирование', style: 'cancel' },
      { text: 'Выйти без сохранения', style: 'destructive', onPress: onClose },
    ]);
  }

  const showCost = permissions.can('actions.warehouseCosts');
  const totalLabel = 'Итого: ' + balanceMoney(stockEditable ? total : original?.totalAmount ?? 0);
  const ready = !stockEditable || ingredients.isSuccess && (!compositionEditable || packages.isSuccess);
  const footer = <View style={styles.footer}>
    <View style={styles.actions}>
      {editable ? <>
        <Button title={completed ? 'Сохранить исправление' : 'Сохранить'} size="md" disabled={busy || stale || !ready}
          onPress={() => void save(true)} />
        {completed
          ? <Button title="Отменить изменения" size="md" variant="secondary" disabled={busy} onPress={() => onCorrecting(false)} />
          : <>
            {onProcessPayment && total > 0 && permissions.canEditSection('finance') && permissions.canEditSection('warehouse')
              ? <Button title="Сохранить и перейти к оплате" size="md" variant="secondary" disabled={busy || stale || !ready}
                onPress={() => void save(true, true)} /> : null}
            <Button title="Сохранить черновик" size="md" variant="secondary" disabled={busy || stale || !ready} onPress={() => void save(false)} />
          </>}
      </> : <>
        <Text style={styles.status} translate>{completed ? 'Поставка проведена' : original?.status === 'cancelled' ? 'Проведение отменено' : 'Черновик'}</Text>
        {completed && canEdit && <Button title={original.canCorrectStock ? 'Исправить' : 'Исправить реквизиты'} size="md"
          onPress={() => onCorrecting(true)} />}
        {completed && canEdit && <Button title="Возврат поставщику" size="md" variant="secondary"
          disabled={!purchase?.returnableItems?.some((item) => item.remainingQuantityBase > 0)}
          onPress={() => onStartReturn(original.id, original.warehouseId ?? warehouseId)} />}
      </>}
    </View>
    {showCost && <Text style={styles.label}>{totalLabel}</Text>}
  </View>;

  return <PurchasePanel title={title} inline={inline} onClose={close} footer={footer}>
    <View style={styles.stack}>
      {showCost && permissions.can('actions.exportReports') ? <View style={styles.tools}>
        <WarehouseToolButton icon="adminPrinter" label="Печать" disabled={busy || !lines.some((line) => line.ingredientId || line.sourceName)}
          onPress={printSupply} />
      </View> : null}
      {newSupplier ? <WarehouseSupplierForm onSaved={({ id, name }) => setSupplier({ id, name })} onClose={() => setNewSupplier(false)} /> : null}
      {completed ? <Text style={styles.muted}>
        {correcting ? (historical ? 'Изменение количества или цены пересчитает последующие движения. Склад, товары и фасовки закреплены.'
          : original.correctionBlockedReason ?? 'Исправление сохранит предыдущую версию в истории поставки.')
          : 'Поставка проведена' + (original.postedAt ? ' ' + warehouseTimeDisplay(original.postedAt) + ' (Бишкек)' : '') + '.'}
      </Text> : editable ? <Text style={styles.muted} translate>«Сохранить» оприходует товары с выбранного момента. Черновик не меняет остатки. Дата накладной хранится отдельно.</Text> : null}
      <Card style={styles.metadata}>
        {editable
          ? <WarehouseDateTimeField label="Дата накладной" value={invoiceTime} onChange={setInvoiceTime} disabled={busy} />
          : <ReadValue label="Дата накладной" value={original?.date ? warehouseTimeDisplay(original.date) : '—'} />}
        {editable && !completed ? <WarehouseTimingField label="Оприходовать товары" value={timing} onChange={setTiming} disabled={busy} />
          : <ReadValue label="Дата складской операции" value={original?.effectiveAt || original?.postedAt
            ? warehouseTimeDisplay((original.effectiveAt ?? original.postedAt)!) + ' · Бишкек'
            : 'На момент проведения'} />}
        {editable ? <View style={styles.fieldGroup}>
          <Text style={styles.smallLabel} translate>Поставщик</Text>
          <Select title="Поставщик" value={supplier.id} searchable placeholder="Выберите поставщика…" disabled={busy} style={styles.select}
            options={[...supplierOptions.map(({ id, name }) => ({ value: id, label: name, translate: !id })),
              ...(canCreateSupplier ? [{ value: addSupplier, label: '+ Добавить нового поставщика' }] : [])]}
            onChange={(id) => {
              if (id === addSupplier) { setNewSupplier(true); return; }
              const selected = supplierOptions.find((option) => option.id === id);
              if (selected) setSupplier(selected);
            }} />
          {suppliers.isPending ? <Text style={styles.muted} translate>Загрузка поставщиков…</Text> : null}
          {suppliers.isError && <View style={styles.actions}><Text style={styles.muted} translate>Список поставщиков не загрузился.</Text>
            <InlineAction label="Повторить загрузку" onPress={() => void suppliers.refetch()} /></View>}
        </View> : <ReadValue label="Поставщик" value={supplier.name} />}
        {compositionEditable ? <View style={styles.fieldGroup}>
          <Text style={styles.smallLabel} translate>Склад</Text>
          <Select title="Склад поставки" placeholder="Выберите склад" value={warehouseId ?? ''} disabled={busy} onChange={setWarehouseSelection}
            style={styles.select} options={(locations.data?.locations ?? []).map(({ id, name }) => ({ value: id, label: name, translate: false }))} />
        </View> : <ReadValue label="Склад" value={warehouseLabel(original?.warehouseId ?? warehouseId)} />}
        {editable ? <Field label="Комментарий" value={note} onChangeText={setNote} editable={!busy} maxLength={2000}
          multiline style={styles.note} /> : <ReadValue label="Комментарий" value={note || '—'} />}
      </Card>
      {compositionEditable && ingredients.isError && <Button title="Повторить загрузку товаров" variant="secondary"
        onPress={() => void ingredients.refetch()} />}
      {compositionEditable && packages.isError && <Button title="Повторить загрузку фасовок" variant="secondary"
        onPress={() => void packages.refetch()} />}
      {compositionEditable && !original ? <View style={styles.fieldGroup}>
        <WarehousePurchaseInvoiceImport initialOpen={importInvoice} disabled={busy || !ready || taxOptions.isPending}
          appliedFiles={new Set(lines.flatMap((line) => line.invoiceFiles ?? []))} onBusy={setReadingInvoice} onRead={addInvoice} />
        {imported ? <Card style={styles.advanced}>
          <Text style={styles.readValue}>Проверьте позиции из файла «{imported.filename}» перед сохранением. Распознано строк — {imported.preview.lines.length}.</Text>
          {imported.preview.supplier ? <Text style={styles.readValue}>Поставщик в накладной — {imported.preview.supplier}.{!supplier.id ? ' Выберите поставщика или оставьте поставку без него.' : ''}</Text> : null}
          {imported.preview.total != null ? <Text style={styles.readValue}>Итого в накладной — {balanceMoney(imported.preview.total)}</Text> : null}
          {imported.entireInvoice && imported.preview.total != null && Math.abs(total - imported.preview.total) >= 0.009
            ? <Text style={styles.warning}>Разница с итогом поставки — {balanceMoney(Math.abs(total - imported.preview.total))}. Проверьте строки, скидку и налог.</Text> : null}
          {imported.preview.warnings.length ? <>
            <Text style={styles.warning} translate>Замечания к распознаванию</Text>
            {imported.preview.warnings.map((line, index) => <Text key={index} style={styles.muted}>{line}</Text>)}
          </> : null}
        </Card> : null}
      </View> : null}
      <Card style={styles.products}>
        {taxOptions.isError ? <View style={styles.actions}><Text style={styles.error} translate>Не удалось загрузить ставки налога.</Text>
          <InlineAction label="Повторить" onPress={() => void taxOptions.refetch()} /></View> : null}
        {stockEditable && !ready && !ingredients.isError && !packages.isError &&
          <Text style={styles.muted} translate>Загрузка продуктов и фасовок…</Text>}
        {lines.map((line) => {
        const ingredient = ingredientById.get(line.ingredientId);
        const options = ingredientOptions.some(({ value }) => value === line.ingredientId) || !line.saved ? ingredientOptions
          : [...ingredientOptions, { value: line.ingredientId, label: line.saved.ingredientName, translate: false }];
        const compatible = availablePackages.filter((pack) => pack.isActive && pack.unitType === ingredient?.unitType);
        const unitOptions = [...(ingredient ? unitsForType(ingredient.unitType) : []), ...purchaseCustomUnits(ingredient)
          .map(({ name, factor }, index) => ({ value: `custom:${index}`, label: `${name} (${factor} ${ingredient?.unit ?? ''})`, translate: false })), ...compatible
          .map((pack) => ({ value: `package:${pack.id}`, label: `${pack.name} (${pack.quantity} ${unitLabel(pack.unit)})`, translate: false }))];
        const savedUnit = line.saved?.packageName
          ? line.saved.packageName + (line.saved.packageQuantity != null && line.saved.packageUnit
            ? ` (${line.saved.packageQuantity} ${unitLabel(line.saved.packageUnit)})` : '')
          : line.saved?.unit ?? '—';
        if (line.saved?.packageId && line.unit === `package:${line.saved.packageId}`) {
          const choice = unitOptions.find((option) => option.value === line.unit);
          if (choice) { choice.label = savedUnit; }
        }
        if (line.saved && !unitOptions.some(({ value }) => value === line.unit)) {
          unitOptions.push({ value: line.unit, label: savedUnit, translate: false });
        }
        const gross = purchaseLineGross(line);
        const previous = lastPrices.data?.find(({ ingredientId }) => ingredientId === line.ingredientId);
        const previousPrice = previous ? purchaseLastPrice(line, previous, ingredient, availablePackages) : undefined;
        const disabled = busy || !ready || !line.ingredientId;
        return <View key={line.key} style={styles.line}>
          <View style={styles.lineHeading}>
          <View style={styles.product}>
          {compositionEditable ? <Select title="Наименование продукта" placeholder="Наименование" value={line.ingredientId}
            options={options} searchable disabled={busy || !ready} style={styles.select}
            onChange={(ingredientId) => updateLine(line.key, (previous) => previous.ingredientId === ingredientId ? previous
              : previous.sourceName ? { ...previous, ingredientId, unit: invoiceUnit(previous.sourceUnit ?? '', ingredientById.get(ingredientId)) }
              : ({ ...newPurchaseLine(previous.key), ingredientId, unit: ingredientById.get(ingredientId)?.displayUnit ?? 'kg', quantity: '1' }))} />
            : <Text style={styles.label}>{ingredient?.name ?? line.saved?.ingredientName}</Text>}
          {line.sourceName ? <Text style={styles.muted}>В накладной — {line.sourceName}{line.sourceUnit ? ', ' + line.sourceUnit : ''}</Text> : null}
          </View>
          {compositionEditable && <FastPressable style={styles.remove} accessibilityRole="button" accessibilityLabel="Убрать строку" disabled={busy}
            onPress={() => setLines((current) => current.length > 1 ? current.filter(({ key }) => key !== line.key) : [newPurchaseLine(Crypto.randomUUID())])}>
            <PwaIcon name="close" size={16} color={colors.textMuted} />
          </FastPressable>}
          </View>
          <View style={[styles.columns, wide && styles.columnsWide]}>
            <View style={[styles.cell, wide && styles.cellWide]}>
              <Text style={styles.smallLabel} translate>Фасовки</Text>
              {compositionEditable ? <Select title="Единица закупки" placeholder="Выберите единицу" value={line.unit} options={unitOptions}
                disabled={disabled} style={styles.select}
                onChange={(unit) => updateLine(line.key, (value) => !value.unit && value.sourceName ? { ...value, unit }
                  : changePurchaseLineUnit(value, unit, ingredient, availablePackages))} />
                : <Text style={styles.readValue}>{savedUnit}</Text>}
              {line.ingredientId && !line.unit ? <Text style={styles.error} translate>Укажите единицу из накладной.</Text> : null}
            </View>
            <View style={[styles.cell, wide && styles.cellWide]}>
              {stockEditable ? <Field label="Количество" accessibilityLabel="Количество" value={line.quantity} keyboardType="decimal-pad"
                editable={!disabled} style={styles.numeric} onChangeText={(quantity) => updateLine(line.key, (value) => ({ ...value, quantity, gross: undefined }))} />
                : <ReadValue stacked label="Количество" value={line.quantity || '—'} />}
            </View>
            {showCost && <>
              <View style={[styles.cell, wide && styles.cellWide]}>
                {stockEditable ? <Field label="Цена за единицу" accessibilityLabel="Цена за единицу" value={line.price} keyboardType="decimal-pad"
                  editable={!disabled} style={styles.numeric} onChangeText={(price) => updateLine(line.key, (value) => ({ ...value, price, gross: undefined }))} />
                  : <ReadValue stacked label="Цена за единицу" value={line.price ? balanceMoney(Number(line.price)) : '—'} />}
                {stockEditable && previous && previousPrice !== undefined ? <PreviousPrice price={previousPrice} date={previous.date}
                  current={purchaseNumber(line.price)} disabled={disabled}
                  onApply={() => updateLine(line.key, (value) => ({ ...value, price: String(previousPrice), gross: undefined }))} /> : null}
                {line.sourcePrice != null ? <Text style={styles.warning}>В накладной цена {balanceMoney(line.sourcePrice)}. Проверьте расхождение с суммой строки.</Text> : null}
              </View>
              <View style={[styles.cell, wide && styles.cellWide]}>
                {stockEditable ? <Field label="Общая сумма" accessibilityLabel="Общая сумма" keyboardType="decimal-pad"
                  value={line.gross ?? (Number.isFinite(gross) ? String(gross) : '')}
                  editable={!disabled && purchaseNumber(line.quantity) > 0} style={styles.numeric} onChangeText={(sum) => updateLine(line.key, (value) => {
                    const amount = purchaseNumber(sum);
                    const quantity = purchaseQuantity(purchaseNumber(value.quantity));
                    const price = Number.isFinite(amount) && quantity > 0 ? String(Math.round(amount / quantity * 1e8) / 1e8) : value.price;
                    return { ...value, price, gross: sum };
                  })} /> : <ReadValue stacked label={showTax ? 'Сумма без налога' : 'Общая сумма'} value={Number.isFinite(gross) ? balanceMoney(gross) : '—'} />}
              </View>
              {showTax ? <View style={[styles.cell, wide && styles.cellWide]}>
                <Text style={styles.smallLabel} translate>Налог</Text>
                {stockEditable ? <Select title="Налог" placeholder="Выберите налог" value={line.taxReview ? '' : line.taxId || 'none'} style={styles.select}
                  disabled={busy || !line.ingredientId}
                  options={[{ value: 'none', label: 'Без налога' }, ...(taxOptions.data ?? []).filter((tax) => tax.id !== line.saved?.taxId)
                    .map((tax) => ({ value: tax.id, label: `${Number(tax.rate)}% (${tax.name})`, translate: false })),
                    ...(line.saved?.taxId ? [{ value: line.saved.taxId, label: `${line.saved.taxRate}% (${line.saved.taxName})`, translate: false }] : [])]}
                  onChange={(taxId) => updateLine(line.key, (value) => selectTax(value, taxId === 'none' ? '' : taxId))} />
                  : <Text style={styles.readValue}>{line.saved?.taxId ? `${line.saved.taxRate}% (${line.saved.taxName})` : 'Без налога'}</Text>}
                {line.sourceTax ? <Text style={styles.muted}>НДС в накладной{line.sourceTax.rate != null ? ' ' + line.sourceTax.rate + '%' : ''}
                  {line.sourceTax.amount != null ? ' · ' + balanceMoney(line.sourceTax.amount) : ''}
                  {line.sourceTax.totalWithTax != null ? ' · Всего ' + balanceMoney(line.sourceTax.totalWithTax) : ''}</Text> : null}
                {line.taxReview ? <Text style={styles.warning} translate>Сверьте налог с накладной и выберите ставку.</Text> : null}
                <ReadValue stacked label="Общая сумма" value={Number.isFinite(gross) ? balanceMoney(purchaseMoney(gross * (1 + rateFor(line) / 100))) : '—'} />
              </View> : null}
            </>}
          </View>
        </View>;
        })}
        <View style={styles.actions}>
          {compositionEditable && <InlineAction label="+ Добавить ещё" disabled={busy || !ready}
            onPress={() => setLines((current) => [...current, newPurchaseLine(Crypto.randomUUID())])} />}
          {stockEditable && !discountVisible && <InlineAction label="+ Скидка поставщика" disabled={busy} onPress={() => setDiscountVisible(true)} />}
        </View>
        {showCost && discountVisible && <View style={styles.fieldGroup}>
          {discountAmount > 0 && <Text style={styles.muted}>До скидки: {balanceMoney(subtotal)}</Text>}
          {stockEditable ? <Field label="Скидка поставщика" value={discount} onChangeText={setDiscount}
            keyboardType="decimal-pad" editable={!busy} style={styles.numeric} />
            : <ReadValue label="Скидка поставщика" value={balanceMoney(discountAmount)} />}
        </View>}
        {showCost && showTax ? <Text style={styles.taxSummary}>Сумма без налога — {balanceMoney(purchaseMoney(subtotal - safeDiscount))} · Налог — {balanceMoney(taxTotal)}</Text> : null}
      </Card>
      {purchase?.status === 'completed' && !correcting ? <WarehousePurchaseSettlement purchase={purchase} openPayment={openPayment} /> : null}
      {completed && canEdit && <Card style={styles.advanced}>
        <Text style={styles.label} translate>Возвраты по поставке</Text>
        {returns.isPending && <ActivityIndicator color={colors.primary} />}
        {returns.isError && <InlineAction label="Повторить загрузку возвратов" onPress={() => void returns.refetch()} />}
        {returns.isSuccess && !linkedReturns.length && <Text style={styles.muted} translate>Возвратов пока нет.</Text>}
        {linkedReturns.map((entry) => <View key={entry.id}>
          <ReadValue label={'Возврат · ' + warehouseTimeDisplay(entry.createdAt)}
            value={entry.status === 'posted' ? 'Проведён' : entry.status === 'reversed' ? 'Отменён' : entry.status === 'submitted' ? 'На проверке' : 'Черновик'} />
          <InlineAction label="Открыть возврат" onPress={() => onOpenReturn(entry.id)} />
        </View>)}
      </Card>}
      {!!original?.corrections?.length && <Card style={styles.advanced}>
        <SectionToggle title={`История исправлений (${original.corrections.length})`} open={correctionsOpen}
          onPress={() => setCorrectionsOpen((value) => !value)} />
        {correctionsOpen && original.corrections.map((entry) => <View key={entry.id} style={styles.line}>
          <Text style={styles.readValue}>{warehouseTimeDisplay(entry.createdAt)} · {entry.actorName ?? 'Сотрудник'}</Text>
          <Text style={styles.muted}>{entry.reason ?? 'Исправление реквизитов'}{showCost && entry.before.totalAmount !== entry.after.totalAmount
            ? ` · ${balanceMoney(entry.before.totalAmount)} → ${balanceMoney(entry.after.totalAmount)}` : ''}</Text>
        </View>)}
      </Card>}
      {errorText ? <Text accessibilityRole="alert" style={styles.error}>{errorText}</Text> : null}
      {stale && <Button title="Загрузить изменения" size="md" variant="secondary" loading={reloading} onPress={() => void reload()} />}
      {editable && original?.status === 'draft' && <Button title="Отменить поставку" size="md" variant="danger" disabled={busy} onPress={cancelDraft} />}
    </View>
  </PurchasePanel>;
}

function PreviousPrice({ price, date, current, disabled, onApply }: {
  price: number; date: string; current: number; disabled: boolean; onApply: () => void;
}) {
  const difference = Number.isFinite(current) ? Math.round((current - price) * 1e8) / 1e8 : null;
  const ratio = difference != null && price > 0 ? difference / price : null;
  const percent = ratio == null ? '' : ` (${ratio > 0 ? '+' : ratio < 0 ? '−' : ''}${Math.abs(ratio * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} %)`;
  return <View style={styles.previous}>
    <Text style={styles.mutedRight}>Прошлая цена — {balanceMoney(price)}{'\n'}{warehouseTimeDisplay(date)}</Text>
    {difference ? <Text style={[styles.mutedRight, difference > 0 ? styles.warning : styles.success]}>
      Цена {difference > 0 ? 'выросла' : 'снизилась'} на {balanceMoney(Math.abs(difference))}{percent}</Text> : null}
    {difference !== 0 ? <FastPressable accessibilityRole="button" accessibilityLabel={`Подставить предыдущую цену ${balanceMoney(price)}`}
      disabled={disabled} onPress={onApply} style={styles.applyPrice}><Text style={styles.link} translate>Применить прошлую цену</Text></FastPressable> : null}
  </View>;
}

function InlineAction({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  return <FastPressable style={styles.inlineAction} accessibilityRole="button" disabled={disabled} onPress={onPress}>
    <Text style={[styles.link, disabled && styles.muted]} translate>{label}</Text>
  </FastPressable>;
}

function ReadValue({ label, value, stacked = false }: { label: string; value: string; stacked?: boolean }) {
  return <View style={stacked ? styles.fieldGroup : styles.readRow}>
    <Text style={styles.smallLabel} translate>{label}</Text>
    <Text style={stacked ? styles.readValue : styles.readValueRight}>{value}</Text>
  </View>;
}

function SectionToggle({ title, open, onPress }: { title: string; open: boolean; onPress: () => void }) {
  return <FastPressable style={styles.lineHeading} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress}>
    <Text style={styles.label} translate>{title}</Text>
    <View style={open && { transform: [{ rotate: '180deg' }] }}><PwaIcon name="chevronDown" size={16} color={colors.textMuted} /></View>
  </FastPressable>;
}

const styles = StyleSheet.create({
  panel: { gap: spacing.lg },
  content: { padding: spacing.md, paddingBottom: spacing.lg },
  stack: { gap: spacing.md },
  metadata: { padding: 12, gap: 12 },
  products: { paddingHorizontal: 12, paddingVertical: 6, gap: 6 },
  advanced: { padding: 12, gap: 8 },
  fieldGroup: { gap: 5 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  columns: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', rowGap: spacing.sm },
  columnsWide: { flexWrap: 'nowrap' },
  cell: { width: '50%', paddingRight: 8, minWidth: 0, gap: 5 },
  cellWide: { width: '25%' },
  line: { paddingVertical: 8, gap: spacing.sm, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  lineHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
  product: { flex: 1, minWidth: 0 },
  remove: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.textPrimary, fontWeight: '600' },
  smallLabel: { color: colors.textSecondary, fontSize: 13 },
  select: { height: 36, borderRadius: radius.sm, paddingHorizontal: 9 },
  documentField: { height: 36, borderRadius: radius.sm },
  numeric: { height: 36, borderRadius: radius.sm, textAlign: 'right' },
  note: { minHeight: 56, height: 'auto', textAlignVertical: 'top', borderRadius: radius.sm, paddingTop: 8, paddingBottom: 8 },
  readRow: { flexDirection: 'row', gap: 10, justifyContent: 'space-between', alignItems: 'flex-start' },
  readValue: { color: colors.textPrimary, fontSize: 14, flexShrink: 1 },
  readValueRight: { color: colors.textPrimary, fontSize: 14, flexShrink: 1, textAlign: 'right' },
  inlineAction: { minHeight: 32, justifyContent: 'center' },
  link: { color: colors.primary, fontSize: 13 },
  status: { color: colors.textMuted, fontWeight: '600', alignSelf: 'center' },
  muted: { color: colors.textMuted, fontSize: 13 },
  error: { color: colors.danger },
  warning: { color: colors.warning, fontSize: 13 },
  success: { color: colors.success },
  tools: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  taxSummary: { textAlign: 'right', fontSize: 14, color: colors.textPrimary, paddingVertical: 6 },
  previous: { gap: 2, alignItems: 'flex-end' },
  mutedRight: { color: colors.textMuted, fontSize: 12, textAlign: 'right' },
  applyPrice: { minHeight: 28, justifyContent: 'center' },
});
