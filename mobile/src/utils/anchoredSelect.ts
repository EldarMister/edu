export type SelectAnchor = { x: number; y: number; width: number; height: number };

export function anchoredSelectPosition(
  anchor: SelectAnchor,
  viewport: { width: number; height: number },
  desired: { width: number; height: number },
  insets: { left: number; right: number; top: number; bottom: number },
  gap = 6,
) {
  const leftEdge = insets.left + 8;
  const rightEdge = viewport.width - insets.right - 8;
  const topEdge = insets.top + 8;
  const bottomEdge = viewport.height - insets.bottom - 8;
  const width = Math.max(1, Math.min(rightEdge - leftEdge, Math.max(anchor.width, desired.width)));
  const left = Math.max(leftEdge, Math.min(anchor.x, rightEdge - width));
  const above = anchor.y - gap - topEdge;
  const below = bottomEdge - anchor.y - anchor.height - gap;
  const opensUp = below < desired.height && above > below;
  const height = Math.max(1, Math.min(desired.height, opensUp ? above : below, bottomEdge - topEdge));
  const preferredTop = opensUp ? anchor.y - gap - height : anchor.y + anchor.height + gap;
  const top = Math.max(topEdge, Math.min(preferredTop, bottomEdge - height));
  return { left, top, width, height };
}

/**
 * A content-sized popup (measured `contentHeight`, null before the first layout) below or above its trigger. It stays
 * attached to that side and may grow into all the room there up to `maxHeight` when its content changes; above the
 * trigger it is pinned by its bottom edge.
 */
export function anchoredFitPosition(
  anchor: SelectAnchor,
  viewport: { width: number; height: number },
  desired: { width: number; maxHeight: number; contentHeight: number | null },
  insets: { left: number; right: number; top: number; bottom: number },
  gap = 6,
) {
  const topEdge = insets.top + 8;
  const bottomEdge = viewport.height - insets.bottom - 8;
  const placed = anchoredSelectPosition(anchor, viewport,
    { width: desired.width, height: Math.min(desired.contentHeight ?? desired.maxHeight, desired.maxHeight) }, insets, gap);
  const up = placed.top < anchor.y;
  const room = up ? anchor.y - gap - topEdge : bottomEdge - anchor.y - anchor.height - gap;
  const maxHeight = Math.max(1, Math.min(desired.maxHeight, room, bottomEdge - topEdge));
  return up
    ? { left: placed.left, width: placed.width, bottom: viewport.height - placed.top - placed.height, maxHeight }
    : { left: placed.left, top: placed.top, width: placed.width, maxHeight };
}

export function anchoredSidePosition(
  anchor: SelectAnchor,
  viewport: { width: number; height: number },
  desired: { width: number; height: number },
  insets: { left: number; right: number; top: number; bottom: number },
  align: 'start' | 'end' = 'start',
) {
  // PWA SidebarFlyout: rect.right + gap * 2; align end puts the flyout's bottom level with the anchor's.
  const left = anchor.x + anchor.width + 16;
  const topEdge = insets.top + 8;
  const bottomEdge = viewport.height - insets.bottom - 8;
  const height = Math.max(1, Math.min(desired.height, bottomEdge - topEdge));
  const preferredTop = align === 'end' ? anchor.y + anchor.height - height : anchor.y;
  const top = Math.max(topEdge, Math.min(preferredTop, bottomEdge - height));
  const width = Math.max(1, Math.min(desired.width, viewport.width - insets.right - 8 - left));
  return { top, left, width, height };
}

export function selectSearchMatches(option: { label: string; searchText?: string }, query: string) {
  const normalized = query.trim().toLocaleLowerCase();
  return !normalized || (option.label + ' ' + (option.searchText ?? '')).toLocaleLowerCase().includes(normalized);
}
