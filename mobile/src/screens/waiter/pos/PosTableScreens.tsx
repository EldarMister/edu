import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { FastPressable } from '@/components/FastPressable';
import { Text } from '@/components/typography';
import { useT } from '@/lib/i18n';
import type { AvailableWaiter } from '@/services/api/waiter';
import { POS_STATUS_TONES, posLayout, usePos } from '@/theme/pos';
import { TABLE_STATUS } from '@/theme/status';
import type { Hall, Order, TableItem } from '@/types';
import { displayOrderNumber, money } from '@/utils/format';
import { stepHall, tableTile, tileType, type TileTone } from './posModel';
import { Chevron } from './PosIcons';
import { Joined, PagedGrid, PosEmpty, PosInfo, PosNotice, PosRow, PosScreen, Tile, type GridCell } from './PosParts';

const tableName = (table: Pick<TableItem, 'name' | 'number'>) => table.name || String(table.number);

/** A tile of a choice (PWA pos-order-tile): the name large, short lines under it. */
function ChoiceTile({ box, name, aside, lines, tone, selected, disabled, onPress }: {
  box: { width: number; height: number };
  name: string; aside?: string; lines: string[]; tone?: TileTone; selected: boolean; disabled: boolean; onPress: () => void;
}) {
  const c = usePos();
  const filled = !!tone && tone !== 'dim';
  const ink = selected || filled ? c.onColor : c.ink;
  const fill = filled ? POS_STATUS_TONES[tone] : selected ? c.accent : c.dark;
  const nameSize = tileType(22, 52, box.width - 20, box.height - 16, 0.18, 0.26);
  const lineSize = tileType(13, 20, box.width - 20, box.height - 16, 0.09, 0.13);
  return (
    <FastPressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
      accessibilityLabel={[name, ...lines, aside].filter(Boolean).join(' · ')}
      style={({ pressed }) => [styles.choice, { backgroundColor: fill, borderColor: selected ? filled ? c.onColor : c.accent : 'transparent' },
        disabled && styles.off, pressed && styles.pressed]}>
      <View style={styles.choiceTop}>
        <Text numberOfLines={1} style={[styles.choiceName, { color: ink, fontSize: nameSize, lineHeight: nameSize * 1.15 }]}>{name}</Text>
        {aside ? <Text numberOfLines={1} style={[styles.choiceAside, { color: ink, fontSize: lineSize }]}>{aside}</Text> : null}
      </View>
      {lines.map((line, index) => <Text key={index} numberOfLines={1}
        style={{ color: selected || filled ? 'rgba(255, 255, 255, 0.78)' : c.meta, fontSize: lineSize, lineHeight: lineSize * 1.3 }}>{line}</Text>)}
    </FastPressable>
  );
}

/** The tables of a hall as on the «Столы» board, with the halls on the arrows. */
export function PosTablePicker({ halls, excludeId, viewerId, ordersByTable, selectedId, unavailable, busy = false, columns = 5, onPick }: {
  halls: Hall[];
  /** The table that is moved from: it is not in the list. */
  excludeId: string;
  viewerId: string | null;
  ordersByTable: Map<string, Order>;
  selectedId: string | null;
  /** A table that cannot be picked; the tables of other waiters never can. */
  unavailable?: (table: TableItem) => boolean;
  busy?: boolean;
  columns?: number;
  onPick: (table: TableItem) => void;
}) {
  const t = useT();
  const groups = halls.map((hall) => ({ id: hall.id, name: hall.name, tables: hall.tables.filter((table) => table.id !== excludeId) }))
    .filter((group) => group.tables.length > 0);
  const [hallId, setHallId] = React.useState(() => halls.find((hall) => hall.tables.some(({ id }) => id === excludeId))?.id ?? '');
  const hall = groups.find(({ id }) => id === hallId) ?? groups[0];
  const step = (direction: 1 | -1) => setHallId(stepHall(groups, hall?.id, direction));

  const cell = (table: TableItem): GridCell => ({ key: table.id, render: (box) => {
    const { status, foreign, tone, order } = tableTile(table, ordersByTable, viewerId);
    return <ChoiceTile box={box} name={tableName(table)} aside={order ? money(order.finalAmount) : undefined}
      lines={[table.occupiedBy?.name ?? t('Свободен'), `${t(TABLE_STATUS[status].label)} • ${table.seats} ${t('мест')}`]}
      tone={status === 'free' ? undefined : tone} selected={table.id === selectedId} disabled={busy || foreign || !!unavailable?.(table)}
      onPress={() => onPick(table)} />;
  } });

  return <>
    <Joined>
      <Tile fixed square label="Предыдущий зал" disabled={groups.length < 2} onPress={() => step(-1)}>{(ink) => <Chevron direction="left" color={ink} />}</Tile>
      <Tile grow square lines={1} translate={!hall}>{hall?.name ?? 'Залы'}</Tile>
      <Tile fixed square label="Следующий зал" disabled={groups.length < 2} onPress={() => step(1)}>{(ink) => <Chevron direction="right" color={ink} />}</Tile>
    </Joined>
    {hall ? <PagedGrid free fit cells={hall.tables.map(cell)} columns={columns} minRow={96} resetKey={hall.id} label={t('Столы')} />
      : <PosEmpty>Нет доступных столов для переноса</PosEmpty>}
  </>;
}

/** The frame of a choice screen: the title with «Назад», the line of what is expected, the choice, «Отмена» and the action. */
function PosActionScreen({ title, facts, note, busy, actionLabel, canAct, onAct, onClose, children }: {
  title: string; facts: string[]; note: string; busy: boolean; actionLabel: string; canAct: boolean;
  onAct: () => void; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <PosScreen>
      <PosRow>
        <Tile fixed disabled={busy} onPress={onClose}>Назад</Tile>
        <PosInfo title={title} facts={facts} />
      </PosRow>
      <PosNotice hint>{note}</PosNotice>
      <View style={styles.fill}>{children}</View>
      <PosRow>
        <Tile grow kind="red" disabled={busy} onPress={onClose}>Отмена</Tile>
        <Tile grow kind="green" busy={busy} disabled={!canAct} onPress={onAct}>{actionLabel}</Tile>
      </PosRow>
    </PosScreen>
  );
}

const tableFacts = (t: (text: string) => string, table: TableItem, hallName?: string, order?: Order | null) =>
  [order ? `${t('Заказ')} ${displayOrderNumber(order.orderNumber)}` : '', `${t('Стол')}: ${tableName(table)}`, hallName ?? ''].filter(Boolean);

/** «Пересадить»: the whole table with every bill goes to a free one. */
export function PosMoveTable({ table, hallName, order, halls, viewerId, ordersByTable, busy, onConfirm, onClose }: {
  table: TableItem; hallName?: string; order?: Order | null; halls: Hall[]; viewerId: string | null; ordersByTable: Map<string, Order>;
  busy: boolean; onConfirm: (targetTableId: string) => void; onClose: () => void;
}) {
  const t = useT();
  const [target, setTarget] = React.useState<TableItem | null>(null);
  return (
    <PosActionScreen title={t('Перенести стол')} facts={tableFacts(t, table, hallName, order)} busy={busy} actionLabel="Перенести"
      note={target ? `${t('Заказ переедет на стол')} ${tableName(target)}.` : t('Выберите свободный стол: заказ переедет на него целиком.')}
      canAct={!!target} onAct={() => target && onConfirm(target.id)} onClose={onClose}>
      <PosTablePicker halls={halls} excludeId={table.id} viewerId={viewerId} ordersByTable={ordersByTable}
        selectedId={target?.id ?? null} busy={busy} unavailable={({ status }) => status !== 'free'} onPick={setTarget} />
    </PosActionScreen>
  );
}

/** «Передать стол»: the waiters as tiles. */
export function PosTransferTable({ table, hallName, order, waiters, loading, excludeWaiterId, busy, onConfirm, onClose }: {
  table: TableItem; hallName?: string; order?: Order | null; waiters: AvailableWaiter[]; loading: boolean; excludeWaiterId: string | null;
  busy: boolean; onConfirm: (waiter: AvailableWaiter) => void; onClose: () => void;
}) {
  const t = useT();
  const c = usePos();
  const [chosen, setChosen] = React.useState<AvailableWaiter | null>(null);
  const list = waiters.filter(({ id }) => id !== excludeWaiterId);
  const facts = tableFacts(t, table, hallName, order);
  if (order?.waiter?.name) facts.push(order.waiter.name);
  return (
    <PosActionScreen title={t('Передать стол')} facts={facts} busy={busy} actionLabel="Передать"
      note={chosen ? `${t('Стол перейдёт официанту')} ${chosen.name}` : t('Выберите официанта, которому нужно передать стол')}
      canAct={!!chosen} onAct={() => chosen && onConfirm(chosen)} onClose={onClose}>
      {loading ? <View style={styles.loading}><ActivityIndicator color={c.muted} /></View>
        : list.length ? <PagedGrid free columns={4} minRow={140} label={t('Официанты')} cells={list.map((waiter) => ({ key: waiter.id, render: (box) =>
          <ChoiceTile box={box} name={waiter.name} lines={[t('Официант')]} selected={waiter.id === chosen?.id} disabled={busy} onPress={() => setChosen(waiter)} /> }))} />
        : <PosEmpty>Нет доступных официантов для передачи</PosEmpty>}
    </PosActionScreen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0, gap: posLayout.gap },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  choice: { flex: 1, gap: 2, paddingVertical: 6, paddingHorizontal: 8, borderWidth: 2, borderRadius: posLayout.radius, overflow: 'hidden' },
  choiceTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  choiceName: { flexShrink: 1, fontWeight: '500' },
  choiceAside: { flexShrink: 0, fontWeight: '500' },
  off: { opacity: 0.45 },
  pressed: { opacity: 0.85 },
});
