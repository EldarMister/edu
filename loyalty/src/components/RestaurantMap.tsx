import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { mapPage, type MapMessage, type MapState } from './map-page';

export function RestaurantMap({ state, onSelect }: { state: MapState; onSelect: (id: string) => void }) {
  const web = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) web.current?.injectJavaScript(`window.receive(${JSON.stringify(state)});true;`);
  }, [ready, state]);

  return (
    <WebView<object>
      ref={web}
      source={{ html: mapPage, baseUrl: 'https://localhost/' }}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={({ url }) => {
        // The map credits link to their sites: those open in the browser, not in place of the map.
        if (url.startsWith('https://localhost') || url.startsWith('about:') || url.startsWith('data:')) return true;
        void Linking.openURL(url);
        return false;
      }}
      onMessage={(event) => {
        const message = JSON.parse(event.nativeEvent.data) as MapMessage;
        if (message.type === 'ready') setReady(true);
        else onSelect(message.id);
      }}
      style={styles.map}
      overScrollMode="never"
      bounces={false}
    />
  );
}

const styles = StyleSheet.create({ map: { flex: 1, backgroundColor: 'transparent' } });
