import React from 'react';
import type { UsageTarget } from './MenuCatalogueDetails';
import { MenuEntryEditor } from './MenuEntryEditor';
import { ExistingSetPage } from './MenuScreen';
import { PreparationCardEditor } from './WarehousePreparationTab';

export function CatalogueUsageEditor({ target, warehouseId, onClose }: {
  target: UsageTarget; warehouseId?: string; onClose: () => void;
}) {
  if (target.kind === 'preparation') return <PreparationCardEditor id={target.id} warehouseId={warehouseId} onClose={onClose} />;
  if (target.kind === 'set') return <ExistingSetPage id={target.id} onClose={onClose} />;
  return <MenuEntryEditor id={target.id} kind={target.kind} initialVariantId={target.variantId ?? undefined}
    openComposition={target.kind === 'recipe'} onClose={onClose} />;
}
