import React from 'react';
import { StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import { swipeTarget } from '@/lib/swipe';
import { POS_STATUS_TONES, posLayout, usePos, type PosPalette } from '@/theme/pos';
import { ORDER_STATUS, TABLE_STATUS } from '@/theme/status';
import type { Hall, Order } from '@/types';
import { displayOrderNumber, money, timeHM } from '@/utils/format';
import { orderType, orderTypeLabel } from '../orderRules';
import { PosFloorMap } from './PosFloorMap';
import { PosKeyboard } from './PosKeyboard';
import { Chevron, IconBars, IconBell, IconLock, IconPencil, IconPlus, IconReceipt, IconSearch } from './PosIcons';
import {
  attentionHint, boardOrders, boardTables, boardWaiters, needsAttention, newTiles, nextSort, orderOwner, orderTone, placeNumber,
  SECTIONS, sectionCounts, showsLastClosed, SORTS, stepWaiter, tableTile, tileType, unclaimedQr,
  type BoardSection, type BoardSort, type BoardView, type TileTone,
} from './posModel';
import { Joined, PagedGrid, PosDialog, PosEmpty, PosPanel, PosRow, PosScreen, PosSearchRow, Tile, tileText, type GridCell } from './PosParts';

type Mark = { hint: string; icon: 'receipt' | 'alert' | 'note' };

/**
 * An order or a table on the board, in three levels: the number and the status large on top (with the marks that need a
 * look beside the number), whose it is and where in one middle line, and the time and the sum under a rule. The type
 * follows the tile, so a narrow tablet tile stays whole and a wide screen fills its tile.
 */
export function PosCard({ box, number, status, meta, marks = [], take, time, sum, tone, dark, selected, disabled, onPress, onMark }: {
  box: { width: number; height: number };
  number: string; status: string; meta: string; marks?: Mark[]; take?: string; time?: string; sum?: string;
  tone?: TileTone; dark?: boolean; selected?: boolean; disabled?: boolean; onPress: () => void;
  onMark?: (hint: string) => void;
}) {
  const c = usePos();
  const colors = cardColors(c, tone, !!dark);
  const { width, height } = box;
  const size = (min: number, max: number, w: number, h: number) => tileType(min, max, width - 24, height - 20, w, h);
  const step = Math.max(3, Math.min(8, height * 0.03));
  const numberSize = size(22, 64, 0.18, 0.22);
  const statusSize = size(15, 32, 0.11, 0.13);
  const metaSize = size(13, 22, 0.085, 0.095);
  return (
    <FastPressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
      accessibilityLabel={[number, status, meta, sum].filter(Boolean).join(' · ')}
      style={({ pressed }) => [styles.card, { backgroundColor: colors.fill, borderColor: selected ? tone && tone !== 'dim' ? c.onColor : c.accent : 'transparent' },
        disabled && styles.disabled, pressed && styles.pressed]}>
      <View style={styles.cardTop}>
        <Text numberOfLines={1} style={[styles.cardNumber, { color: colors.ink, fontSize: numberSize, lineHeight: numberSize * 1.1 }]}>{number}</Text>
        <View style={styles.flags}>
          {take ? <Text style={[styles.strong, { color: colors.ink, fontSize: size(12, 16, 0.07, 0.075) }]}>{take}</Text> : null}
          {marks.map(({ hint, icon }) => (
            // The mark explains itself on a tap, without opening the order.
            <FastPressable key={icon} accessibilityLabel={hint} accessibilityRole="button" onPress={() => onMark ? onMark(hint) : onPress()} hitSlop={6} style={styles.mark}>
              {icon === 'alert' ? <View style={styles.alert}><Text style={styles.alertText}>!</Text></View>
                : icon === 'receipt' ? <IconReceipt color={colors.ink} /> : <IconPencil color={tone && tone !== 'dim' ? c.onColor : c.note} />}
            </FastPressable>
          ))}
        </View>
      </View>
      <Text numberOfLines={2} style={[styles.strong, { color: colors.ink, fontSize: statusSize, lineHeight: statusSize * 1.18, marginTop: Math.max(2, Math.min(8, height * 0.02)) }]}>{status}</Text>
      <Text numberOfLines={1} style={[styles.cardMeta, { color: colors.meta, fontSize: metaSize, lineHeight: metaSize * 1.25 }]}>{meta}</Text>
      {time || sum ? <View style={[styles.cardFoot, { borderTopColor: colors.rule, marginTop: step, paddingTop: step }]}>
        <Text numberOfLines={1} style={{ color: colors.time, fontSize: size(12, 18, 0.075, 0.08) }}>{time ?? ''}</Text>
        {sum ? <Text numberOfLines={1} style={[styles.strong, { flexShrink: 1, color: colors.ink, fontSize: size(14, 26, 0.095, 0.1) }]}>{sum}</Text> : null}
      </View> : null}
    </FastPressable>
  );
}

function cardColors(c: PosPalette, tone: TileTone, dark: boolean) {
  if (tone === 'dim') return { fill: c.dim, ink: c.dimInk, meta: c.dimMeta, time: c.dimMeta, rule: c.hairline };
  if (tone) return { fill: POS_STATUS_TONES[tone], ink: c.onColor, meta: 'rgba(255, 255, 255, 0.88)', time: 'rgba(255, 255, 255, 0.75)', rule: 'rgba(255, 255, 255, 0.28)' };
  return { fill: dark ? c.dark : c.tile, ink: c.ink, meta: c.soft, time: c.meta, rule: c.hairline };
}

/** The terminal's home screen (PWA PosBoard): every open order as a tile, or the tables of a hall. */
export function PosBoard({
  view, onView, orders, lastClosed, halls, ordersByTable, selectedTableId, useMap, tableViewerId, attentionCount,
  canWork, onOpenOrder, onClaimQr, onOpenClosed, onSelectTable, onQuickCheck, onHandover, functionsOpen, onFunctions, onLock, banner, gate, loading,
}: {
  view: BoardView;
  onView: (view: BoardView) => void;
  orders: Order[];
  lastClosed?: Order | null;
  halls: Hall[];
  ordersByTable: Map<string, Order>;
  selectedTableId: string | null;
  useMap?: boolean;
  /** Set for a waiter: tables of other waiters show only as taken. */
  tableViewerId: string | null;
  attentionCount: number;
  canWork: boolean;
  onOpenOrder: (order: Order) => void;
  onClaimQr: (order: Order) => void;
  onOpenClosed: (order: Order) => void;
  onSelectTable: (tableId: string) => void;
  /** An order without a table: delivery or takeaway. */
  onQuickCheck?: () => void;
  /** Курьер Atlas пришёл за заказом: кассир вводит код выдачи, который он называет. */
  onHandover?: () => void;
  functionsOpen: boolean;
  /** Without it (a plain waiter) the burger does not show. */
  onFunctions?: () => void;
  onLock?: () => void;
  banner?: React.ReactNode;
  /** Shown instead of the tiles while the work shift is not started. */
  gate?: React.ReactNode;
  loading?: boolean;
}) {
  const t = useT();
  const c = usePos();
  const [waiterId, setWaiterId] = React.useState<string | null>(null);
  const [sort, setSort] = React.useState<BoardSort>('time');
  const [attentionOnly, setAttentionOnly] = React.useState(false);
  const [section, setSection] = React.useState<BoardSection>('all');
  const [search, setSearch] = React.useState<string | null>(null);
  const [hint, setHint] = React.useState<string | null>(null);
  const [hallId, setHallId] = React.useState(() => halls.find((hall) =>
    hall.tables.some(({ id }) => id === selectedTableId))?.id ?? '');
  const hall = halls.find(({ id }) => id === hallId) ?? halls[0];
  const query = (search ?? '').trim();

  const waiters = React.useMemo(() => boardWaiters(orders), [orders]);
  const waiter = waiters.find(({ id }) => id === waiterId) ?? null;
  const stepHall = (direction: 1 | -1) => {
    const next = swipeTarget(halls.map(({ id }) => id), hall?.id, direction);
    if (next) setHallId(next);
  };
  const counts = React.useMemo(() => sectionCounts(orders), [orders]);
  const filter = { section, waiterId: waiter?.id ?? null, attentionOnly, query };
  const shownOrders = React.useMemo(() => boardOrders(orders, { section, waiterId: waiter?.id ?? null, attentionOnly, query, sort }),
    [attentionOnly, orders, query, section, sort, waiter?.id]);

  const orderCell = (order: Order, closed = false): GridCell => {
    const type = orderType(order.source);
    const qr = unclaimedQr(order);
    const place = type === 'dine_in' ? order.table.hall?.name : t(orderTypeLabel(type));
    const marks: Mark[] = [];
    if (order.status === 'waiting_payment' || closed) marks.push({ icon: 'receipt', hint: t(closed ? 'Последний закрытый заказ' : 'Ждёт оплаты') });
    if (!closed && needsAttention(order)) marks.push({ icon: 'alert', hint: t(attentionHint(order)) });
    if (order.comment) marks.push({ icon: 'note', hint: `${t('Комментарий')}: ${order.comment}` });
    return { key: closed ? `closed-${order.id}` : order.id, render: (box) => <PosCard box={box} tone={orderTone(order, closed)} number={placeNumber(order)}
      status={t(ORDER_STATUS[order.status].label)} meta={[orderOwner(order, t), place].filter(Boolean).join(' · ')}
      time={timeHM(order.createdAt)} sum={money(order.finalAmount)} marks={marks} take={qr ? `QR · ${t('Взять')}` : undefined} onMark={setHint}
      onPress={() => closed ? onOpenClosed(order) : qr ? onClaimQr(order) : onOpenOrder(order)} /> };
  };

  const tables = boardTables(hall, query);
  const showMap = view === 'tables' && !!hall && !!hall.tables.length && !!(hall.useFloorPlan ?? useMap) && !query;
  const tableCell = (table: Hall['tables'][number]): GridCell => {
    const { status, foreign, tone, order } = tableTile(table, ordersByTable, tableViewerId);
    const meta = table.occupiedBy
      ? [table.occupiedBy.name, order ? `${t('Заказ')} ${displayOrderNumber(order.orderNumber)}` : ''].filter(Boolean).join(' · ')
      : table.seats ? `${table.seats} ${t('мест')}` : '';
    const marks: Mark[] = [];
    if (status === 'waiting_payment' && !foreign) marks.push({ icon: 'receipt', hint: t('Ждёт оплаты') });
    if (status === 'ready' && !foreign) marks.push({ icon: 'alert', hint: t('Заказ готов: отнесите гостям') });
    if (order?.comment) marks.push({ icon: 'note', hint: `${t('Комментарий')}: ${order.comment}` });
    return { key: table.id, render: (box) => <PosCard box={box} tone={tone} dark={status === 'free'} selected={table.id === selectedTableId}
      number={table.name || String(table.number)} status={t(TABLE_STATUS[status].label)} meta={meta} marks={marks} onMark={setHint}
      time={order ? timeHM(order.createdAt) : undefined} sum={order ? money(order.finalAmount) : undefined} onPress={() => onSelectTable(table.id)} /> };
  };

  const greenCell = (kind: 'new' | 'quick'): GridCell => ({ key: kind, render: () => (
    <Tile kind="green" disabled={!canWork} style={styles.newTile} onPress={kind === 'new' ? () => onView('tables') : onQuickCheck}>
      {(ink) => <><IconPlus size={30} color={ink} /><Text translate style={tileText(ink)}>{kind === 'new' ? 'Новый заказ' : 'Быстрый чек'}</Text></>}
    </Tile>
  ) });
  const cells: GridCell[] = view === 'orders'
    ? [...newTiles(view, section, query, !!onQuickCheck).map(greenCell), ...shownOrders.map((order) => orderCell(order)),
      ...(showsLastClosed(lastClosed, filter) ? [orderCell(lastClosed!, true)] : [])]
    : tables.map(tableCell);
  const onOrders = view === 'orders';

  return (
    <PosScreen keyboard={search !== null}>
      {search === null ? (
        <PosRow>
          <Joined style={styles.stepper}>
            <Tile fixed square label={onOrders ? 'Предыдущий официант' : 'Предыдущий зал'} disabled={onOrders ? !waiters.length : halls.length < 2}
              onPress={() => onOrders ? setWaiterId(stepWaiter(waiters, waiter?.id ?? null, -1)) : stepHall(-1)}>
              {(ink) => <Chevron direction="left" color={ink} />}
            </Tile>
            <Tile grow square lines={1} translate={onOrders ? !waiter : !hall}>{onOrders ? waiter?.name ?? 'Все официанты' : hall?.name ?? 'Залы'}</Tile>
            <Tile fixed square label={onOrders ? 'Следующий официант' : 'Следующий зал'} disabled={onOrders ? !waiters.length : halls.length < 2}
              onPress={() => onOrders ? setWaiterId(stepWaiter(waiters, waiter?.id ?? null, 1)) : stepHall(1)}>
              {(ink) => <Chevron direction="right" color={ink} />}
            </Tile>
          </Joined>
          {onOrders ? <Tile grow onPress={() => setSort(nextSort(sort))}>{SORTS.find(({ key }) => key === sort)!.label}</Tile>
            : onQuickCheck ? <Tile grow disabled={!canWork} onPress={onQuickCheck}>
              {(ink) => <><IconPlus size={20} color={ink} /><Text translate style={tileText(ink)}>Быстрый чек</Text></>}
            </Tile> : <Tile grow />}
          <Tile fixed kind={attentionOnly && onOrders ? 'accent' : 'plain'} pressed={attentionOnly} label={`${t('Требуют внимания')}: ${attentionCount}`}
            onPress={() => { setAttentionOnly(onOrders ? !attentionOnly : true); onView('orders'); }}>
            {(ink) => <><IconBell color={ink} /><Text style={tileText(ink)}>{attentionCount}</Text></>}
          </Tile>
          <Tile fixed label="Поиск" onPress={() => setSearch('')}>{(ink) => <IconSearch color={ink} />}</Tile>
        </PosRow>
      ) : <PosSearchRow value={search} onChange={setSearch} onClose={() => setSearch(null)}
        placeholder={onOrders ? 'Стол, номер заказа или официант' : 'Номер или название стола'} />}

      {onOrders && search === null && !gate ? <PosRow style={styles.sections}>
        <Joined style={styles.fill} label={t('Раздел заказов')}>
          {SECTIONS.map(({ value, label }) => {
            const active = section === value;
            return <Tile key={value} grow square kind={active ? 'accent' : 'dark'} pressed={active} minHeight={posLayout.sections} onPress={() => setSection(value)}>
              {(ink) => <>
                <Text translate numberOfLines={1} style={tileText(ink)}>{label}</Text>
                <Text style={[styles.count, { color: active ? 'rgba(255, 255, 255, 0.75)' : c.muted }]}>{counts[value]}</Text>
              </>}
            </Tile>;
          })}
        </Joined>
        {onHandover ? <Tile kind="dark" minHeight={posLayout.sections} onPress={onHandover} style={styles.handover}>Выдать по коду</Tile> : null}
      </PosRow> : null}

      {banner}
      {gate ? <PosPanel style={styles.gate}>{gate}</PosPanel>
        : showMap ? <PosPanel><PosFloorMap hall={hall!} selectedTableId={selectedTableId} onSelect={onSelectTable} viewerId={tableViewerId} /></PosPanel>
        : cells.length ? <PagedGrid free pairedArrows fit={!onOrders} cells={cells} columns={5} minRow={onOrders ? 180 : 104}
          resetKey={[view, hall?.id, section, waiter?.id, sort, attentionOnly, query].join(':')} label={t(onOrders ? 'Заказы' : 'Столы')} />
        : <PosEmpty>{loading ? 'Загрузка…' : onOrders ? 'Активных заказов нет' : query ? 'Ничего не найдено' : 'В этом зале пока нет столов'}</PosEmpty>}

      {search === null ? <PosRow>
        {onFunctions ? <Tile fixed label="Функции" onPress={onFunctions} pressed={functionsOpen}>{(ink) => <IconBars color={ink} />}</Tile> : null}
        <Joined style={styles.fill}>
          {(['orders', 'tables'] as const).map((key) => <Tile key={key} grow square kind={view === key ? 'accent' : 'plain'} pressed={view === key}
            onPress={() => onView(key)}>{key === 'orders' ? 'Заказы' : 'Столы'}</Tile>)}
        </Joined>
        {onLock ? <Tile fixed label="Заблокировать кассу" onPress={onLock}>{(ink) => <IconLock color={ink} />}</Tile> : null}
      </PosRow> : <PosKeyboard initial="digits" onKey={(key) => setSearch((value) => ((value ?? '') + key).slice(0, 60))}
        onBackspace={() => setSearch((value) => (value ?? '').slice(0, -1))} />}
      {hint !== null ? <PosDialog title="Заказ" width={420} onClose={() => setHint(null)}>
        <Text style={[styles.hint, { color: c.ink }]}>{hint}</Text>
      </PosDialog> : null}
    </PosScreen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stepper: { flex: 2 },
  sections: { minHeight: posLayout.sections },
  handover: { paddingHorizontal: 16 },
  count: { fontSize: 14 },
  newTile: { flex: 1, flexDirection: 'column', gap: 6 },
  gate: { paddingVertical: 0, paddingHorizontal: 0, overflow: 'hidden' },
  hint: { fontSize: 17, lineHeight: 24 },
  card: { flex: 1, minHeight: 0, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 2, borderRadius: posLayout.radius, overflow: 'hidden' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.85 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardNumber: { flexShrink: 1, fontWeight: '600' },
  strong: { fontWeight: '600' },
  flags: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  mark: { minWidth: 24, minHeight: 24, alignItems: 'center', justifyContent: 'center' },
  alert: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FEFEFE' },
  alertText: { color: '#C41200', fontSize: 13, lineHeight: 16, fontWeight: '700' },
  cardMeta: { marginTop: 'auto', fontWeight: '500' },
  cardFoot: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, borderTopWidth: 1 },
});
