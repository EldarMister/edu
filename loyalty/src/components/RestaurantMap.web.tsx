import { useEffect, useMemo, useRef, useState } from 'react';
import { nameLayers, namesOf } from '@/lib/map';
import { mapStyle } from '@/lib/map-style';
import { useStrings } from '@/settings';
import { mapPage, type MapMessage, type MapState } from './map-page';
import type { MapProps } from './RestaurantMap.types';

export function RestaurantMap({ places, selectedId, dark, lang, top, bottom, onSelect, onDrawn }: MapProps) {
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
      else if (message.type === 'drawn') onDrawn();
      else onSelect(message.id);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [onSelect, onDrawn]);
  const state = useMemo<MapState>(() => ({
    places, selectedId, dark, top, bottom, look: `${dark} ${lang}`, style: mapStyle(dark, lang), names: namesOf(places, selectedId), layers: nameLayers(dark),
  }), [places, selectedId, dark, lang, top, bottom]);
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage(state, '*');
  }, [ready, state]);

  return <iframe ref={frame} title={t.map} src={url} style={{ border: 0, width: '100%', height: '100%', display: 'block' }} />;
}
