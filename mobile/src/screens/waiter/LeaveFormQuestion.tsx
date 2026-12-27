import React from 'react';
import { BottomSheet } from '@/components/BottomSheet';
import { Button, DialogNote } from '@/components/ui';
import { PosRow } from './pos/PosParts';

/** What the till asks before a form with something typed in it closes: its own window, not the system's (PWA LeaveFormQuestion). */
export function LeaveFormQuestion({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  return <BottomSheet visible modal={384} dialogFrom={0} title="Закрыть форму без сохранения?" onClose={onStay} footer={<PosRow>
    <Button title="Отмена" variant="secondary" onPress={onStay} />
    <Button title="Закрыть" fontWeight="600" onPress={onLeave} />
  </PosRow>}>
    <DialogNote>Введённые данные не сохранятся.</DialogNote>
  </BottomSheet>;
}
