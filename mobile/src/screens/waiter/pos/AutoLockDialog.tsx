import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/typography';
import { AUTO_LOCK_MINUTES, useTerminalLock } from '@/store/terminalLock';
import { posLayout, usePos } from '@/theme/pos';
import { PosDialog, Tile, TileBlock } from './PosParts';

/** PWA AutoLockDialog: the till locks itself after a time without a touch. The choice is kept on this device. */
export function AutoLockDialog({ onClose }: { onClose: () => void }) {
  const c = usePos();
  const minutes = useTerminalLock((state) => state.autoLockMinutes);
  const setAutoLock = useTerminalLock((state) => state.setAutoLock);
  return (
    <PosDialog flat title="Автоблокировка кассы" width={672} onClose={onClose} footer={<Tile onPress={onClose}>Закрыть</Tile>}>
      <Text translate style={[styles.hint, { color: c.soft }]}>
        Касса сама уйдёт на экран блокировки, если её не трогать выбранное время. Нужен ПИН-код хотя бы у одного сотрудника.
      </Text>
      <View style={styles.grid}><TileBlock columns={3}>
        {AUTO_LOCK_MINUTES.map((value) => (
          <Tile key={value} grow square kind={value === minutes ? 'accent' : 'plain'} pressed={value === minutes} style={styles.option} onPress={() => setAutoLock(value)}
            textStyle={styles.off}>
            {value ? (ink) => <>
              <Text style={[styles.value, { color: ink }]}>{value}</Text>
              <Text translate style={[styles.unit, { color: value === minutes ? 'rgba(255, 255, 255, 0.78)' : c.muted }]}>мин</Text>
            </> : 'Выключена'}
          </Tile>
        ))}
      </TileBlock></View>
    </PosDialog>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 15, lineHeight: 20 },
  grid: { height: 108 * 2 + posLayout.joined, borderRadius: posLayout.radius, overflow: 'hidden' },
  option: { flexDirection: 'column', gap: 4 },
  value: { fontSize: 36, lineHeight: 40, fontWeight: '300' },
  unit: { fontSize: 14 },
  off: { fontSize: 18 },
});
