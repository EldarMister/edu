import React from 'react';
import { StyleSheet } from 'react-native';
import { Text } from '@/components/typography';
import { useTillRefundRequests } from '@/features/refunds/api';
import { useT } from '@/lib/i18n';
import { IconBars, IconLock } from './PosIcons';
import { Joined, PosBadge, PosRow, Tile, tileText } from './PosParts';
import { VIEWS, type BoardView } from './posModel';

/** The bottom bar of the till's main screens: the functions, the screens and the lock. */
export function PosBar({ view, onView, functionsOpen, onFunctions, onLock }: {
  view: BoardView;
  onView: (view: BoardView) => void;
  functionsOpen: boolean;
  onFunctions?: () => void;
  onLock?: () => void;
}) {
  const t = useT();
  const refundRequests = useTillRefundRequests();
  return <PosRow>
    {onFunctions ? <Tile fixed label="Функции" onPress={onFunctions} pressed={functionsOpen}>{(ink) => <IconBars color={ink} />}</Tile> : null}
    <Joined style={styles.fill}>
      {VIEWS.map(({ key, label }) => <Tile key={key} grow square kind={view === key ? 'accent' : 'plain'} pressed={view === key} onPress={() => onView(key)}>
        {key === 'archive' && refundRequests ? (ink) => <>
          <Text translate numberOfLines={1} style={tileText(ink)}>{label}</Text>
          <PosBadge count={refundRequests} label={t('Заявки на возврат')} />
        </> : label}
      </Tile>)}
    </Joined>
    {onLock ? <Tile fixed label="Заблокировать кассу" onPress={onLock}>{(ink) => <IconLock color={ink} />}</Tile> : null}
  </PosRow>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
