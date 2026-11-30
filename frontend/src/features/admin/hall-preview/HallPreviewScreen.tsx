import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { useT } from '@/lib/i18n';
import { TablesGrid } from '@/features/waiter/TablesGrid';
import { TableActionsMenu } from '@/features/waiter/TableActions';
import { BottomNav, Panel } from '@/features/waiter/WaiterApp';
import { postHallPreview, readHallPreview, type HallPreviewMessage, type HallPreviewState } from './protocol';

const noop = () => {};

/**
 * The waiter's "Выбор стола" screen with the same components and markup as WaiterApp, fed by the
 * floor editor through postMessage. Rendered in a phone-sized iframe, so it lays out exactly like a waiter's phone.
 * No radio and no terminal menu: waiters don't get them on this screen either.
 */
export function HallPreviewScreen() {
  const t = useT();
  const [state, setState] = useState<HallPreviewState | null>(null);
  const send = (message: HallPreviewMessage) => postHallPreview(window.parent, message);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const message = readHallPreview(event, window.parent);
      if (message?.type === 'state') setState(message.state);
    };
    window.addEventListener('message', onMessage);
    postHallPreview(window.parent, { type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="relative shrink-0">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-white py-2 pl-2 pr-4 sm:pl-4 xl:flex-nowrap xl:gap-4">
          <div className="flex items-center gap-2">
            <BrandLogo />
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex shrink-0 items-center"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-success" /></span>
          </div>
        </header>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <main className="flex-1 overflow-hidden bg-white px-1 pb-0 pt-0.5 md:hidden">
          <Panel title={t('Выбор стола')} action={<TableActionsMenu disabled onCloseTable={noop} onMove={noop} onTransfer={noop} />}>
            {state && <TablesGrid halls={state.halls} hallId={state.hallId} useMap={state.useMap}
              onHallChange={(hallId) => send({ type: 'hall', hallId })}
              selectedTableId={state.selectedTableId} onSelect={(tableId) => send({ type: 'select', tableId })} />}
          </Panel>
        </main>
      </div>
      <BottomNav tab="tables" setTab={noop} ordersCount={0} />
    </div>
  );
}
