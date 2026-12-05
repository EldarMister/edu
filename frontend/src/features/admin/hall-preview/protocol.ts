import type { Hall } from '@/types';

/** Page that renders the waiter's table picker inside the floor editor's phone preview. */
export const HALL_PREVIEW_PATH = '/hall-preview';
/** The preview is drawn at a real phone viewport so breakpoints and the map layout match a waiter's phone. */
export const HALL_PREVIEW_VIEWPORT = { width: 390, height: 844 };

const SOURCE = 'edu-hall-preview';

export type HallPreviewState = {
  halls: Hall[];
  hallId: string;
  selectedTableId: string | null;
  useMap?: boolean;
};

export type HallPreviewMessage =
  | { type: 'ready' }
  | { type: 'state'; state: HallPreviewState }
  | { type: 'select'; tableId: string }
  | { type: 'hall'; hallId: string };

export function postHallPreview(target: Window | null | undefined, message: HallPreviewMessage) {
  target?.postMessage({ source: SOURCE, ...message }, window.location.origin);
}

/** Accepts only same-origin messages of this protocol from the expected window. */
export function readHallPreview(event: MessageEvent, from: Window | null | undefined): HallPreviewMessage | null {
  if (event.origin !== window.location.origin || !from || event.source !== from) return null;
  const data = event.data as ({ source?: string } & HallPreviewMessage) | null;
  return data?.source === SOURCE ? data : null;
}
