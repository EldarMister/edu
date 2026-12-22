import { useEffect, useRef, useState } from 'react';
import { useStrings } from '@/settings';
import { mapPage, type MapMessage, type MapState } from './map-page';

export function RestaurantMap({ state, onSelect }: { state: MapState; onSelect: (id: string) => void }) {
  const t = useStrings();
  const frame = useRef<HTMLIFrameElement>(null);
  // Not srcDoc: the map cannot load its tiles in a page whose address is about:srcdoc.
  const [url] = useState(() => URL.createObjectURL(new Blob([mapPage], { type: 'text/html' })));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const message = JSON.parse(event.data as string) as MapMessage;
      if (message.type === 'ready') setReady(true);
      else onSelect(message.id);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [onSelect]);
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage(state, '*');
  }, [ready, state]);

  return <iframe ref={frame} title={t.map} src={url} style={{ border: 0, width: '100%', height: '100%', display: 'block' }} />;
}
