import React from 'react';
import { StaffShiftGate } from '@/components/StaffShiftGate';
import { KitchenBoardScreen } from '@/screens/kitchen/KitchenBoardScreen';
import { WarehouseStaffScreen } from '@/screens/admin/WarehouseStaffScreen';

/** Кухня и бар — единый экран без нижней навигации (как в PWA, выход в шапке). */
export function KitchenNavigator() {
  return <ProductionWorkplace station="kitchen" />;
}

export function BarNavigator() {
  return <ProductionWorkplace station="bar" />;
}

/** PWA /warehouse: «Склад и техкарты» replaces the board until «← Назад». */
function ProductionWorkplace({ station }: { station: 'kitchen' | 'bar' }) {
  const [warehouse, setWarehouse] = React.useState(false);
  return <StaffShiftGate>
    {warehouse ? <WarehouseStaffScreen onBack={() => setWarehouse(false)} />
      : <KitchenBoardScreen defaultStation={station} onOpenWarehouse={() => setWarehouse(true)} />}
  </StaffShiftGate>;
}
