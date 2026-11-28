import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, Pressable, StatusBar, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { WEB_URL } from '@/config/env';
import { createBrowserCompatibility } from './browserCompatibility';
import { installShell } from './installShell';
import { externalUrl, incomingPwaUrl, isPwaUrl, pwaOrigin } from './navigation';
import { usePwaPush } from './usePwaPush';

type LoadState = 'loading' | 'ready' | 'error';

const origin = pwaOrigin(WEB_URL);

export function PwaScreen() {
  return origin ? <PosWebView origin={origin} /> : (
    <SafeAreaView style={styles.light}>
      <LoadError message="Проверьте веб-адрес EDU POS в настройках сборки." dark={false} />
    </SafeAreaView>
  );
}

function PosWebView({ origin }: { origin: string }) {
  const webView = useRef<WebView>(null);
  const currentPage = useRef('');
  const documentCanGoBack = useRef(false);
  const routeCanGoBack = useRef(false);
  const renderProcessGone = useRef(false);
  const [nonce] = useState(randomUUID);
  const [source, setSource] = useState<{ uri: string }>();
  const [webViewVersion, setWebViewVersion] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const deviceDark = useColorScheme() === 'dark';
  const [pageDark, setPageDark] = useState<boolean>();
  const dark = pageDark ?? deviceDark;

  const injectJavaScript = useCallback((script: string) => webView.current?.injectJavaScript(script), []);
  const bridge = useMemo(() => createBrowserCompatibility({ origin, injectJavaScript }), [origin, injectJavaScript]);
  const shell = useMemo(() => installShell(origin, nonce), [origin, nonce]);
  const sendToWeb = useCallback((eventName: string, detail: object) => {
    if (!webView.current || !isPwaUrl(currentPage.current, origin)) return false;
    injectJavaScript(`if (location.origin === ${JSON.stringify(origin)} && window === window.top) {
      window.dispatchEvent(new CustomEvent(${JSON.stringify(eventName)}, { detail: ${JSON.stringify(detail)} }));
    } true;`);
    return true;
  }, [injectJavaScript, origin]);
  const { handlePushMessage, resetPushPage } = usePwaPush(sendToWeb);

  const navigate = useCallback((url: string) => {
    if (!isPwaUrl(currentPage.current, origin)) {
      setSource({ uri: url });
      return;
    }
    injectJavaScript(`if (location.origin === ${JSON.stringify(origin)}) location.assign(${JSON.stringify(url)}); true;`);
  }, [injectJavaScript, origin]);

  useEffect(() => {
    let active = true;
    let receivedLink = false;
    const subscription = Linking.addEventListener('url', ({ url }) => {
      const target = incomingPwaUrl(url, origin);
      if (target) {
        receivedLink = true;
        navigate(target);
      }
    });
    void Linking.getInitialURL().catch(() => null).then((url) => {
      if (active && !receivedLink) setSource({ uri: incomingPwaUrl(url, origin) ?? origin });
    });

    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if ((!documentCanGoBack.current && !routeCanGoBack.current) || !webView.current) return false;
      webView.current.goBack();
      return true;
    });
    return () => {
      active = false;
      subscription.remove();
      back.remove();
    };
  }, [navigate, origin]);

  const openExternal = (value: string) => {
    const target = externalUrl(value);
    if (target) void Linking.openURL(target).catch(() => {});
  };

  function onMessage({ nativeEvent: { data, url } }: WebViewMessageEvent) {
    if (!isPwaUrl(url, origin)) return;
    if (bridge.handleMessage(data, url) || data.length > 2048) return;
    try {
      const envelope = JSON.parse(data);
      if (envelope?.nonce !== nonce || !envelope.message || typeof envelope.message !== 'object') return;
      const message = envelope.message;
      if (message.type === 'EDU_WEB_DOCUMENT') {
        resetPushPage();
        currentPage.current = url;
      } else if (message.type === 'EDU_WEB_HISTORY' && typeof message.canGoBack === 'boolean') {
        routeCanGoBack.current = message.canGoBack;
      } else if (message.type === 'EDU_WEB_THEME' && typeof message.dark === 'boolean') {
        setPageDark(message.dark);
      } else {
        handlePushMessage(message);
      }
    } catch {
      // Ignore messages outside the native bridge protocol.
    }
  }

  return (
    <SafeAreaView style={dark ? styles.dark : styles.light}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={dark ? '#101010' : '#ffffff'} />
      {source && <WebView
        key={webViewVersion}
        ref={webView}
        source={source}
        style={dark ? styles.dark : styles.light}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={(request) => {
          if (isPwaUrl(request.url, origin)) return true;
          if (request.isTopFrame === false) return request.url === 'about:blank';
          openExternal(request.url);
          return false;
        }}
        onOpenWindow={({ nativeEvent: { targetUrl } }) => {
          if (isPwaUrl(targetUrl, origin)) navigate(targetUrl);
          else openExternal(targetUrl);
        }}
        onLoadStart={({ nativeEvent }) => {
          currentPage.current = isPwaUrl(nativeEvent.url, origin) ? nativeEvent.url : '';
          documentCanGoBack.current = nativeEvent.canGoBack;
          routeCanGoBack.current = false;
          setLoadState((state) => state === 'error' ? 'loading' : state);
        }}
        onLoad={() => setLoadState((state) => state === 'error' ? state : 'ready')}
        onError={() => setLoadState('error')}
        onHttpError={({ nativeEvent }) => {
          if (nativeEvent.url === currentPage.current) setLoadState('error');
        }}
        onContentProcessDidTerminate={() => setLoadState('error')}
        onRenderProcessGone={() => {
          renderProcessGone.current = true;
          setLoadState('error');
        }}
        onMessage={onMessage}
        injectedJavaScriptBeforeContentLoaded={shell}
        injectedJavaScript={`${shell}\n${bridge.injectedJavaScript}`}
        javaScriptCanOpenWindowsAutomatically
        allowFileAccess={false}
        mixedContentMode="never"
        allowsLinkPreview={false}
        allowsInlineMediaPlayback
        allowsBackForwardNavigationGestures
        mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
        geolocationEnabled
      />}
      {loadState === 'loading' && <View style={[styles.overlay, dark ? styles.dark : styles.light]}>
        <ActivityIndicator size="large" color={dark ? '#80aeff' : '#005bff'} accessibilityLabel="Загрузка EDU POS" />
      </View>}
      {loadState === 'error' && <LoadError dark={dark} message="Проверьте подключение к интернету и повторите попытку." retry={() => {
        setLoadState('loading');
        if (renderProcessGone.current) {
          renderProcessGone.current = false;
          setSource({ uri: currentPage.current || origin });
          setWebViewVersion((version) => version + 1);
        } else {
          webView.current?.reload();
        }
      }} />}
    </SafeAreaView>
  );
}

function LoadError({ dark, message, retry }: { dark: boolean; message: string; retry?: () => void }) {
  const textColor = dark ? '#f4f4f5' : '#171717';
  return (
    <View style={[styles.overlay, dark ? styles.dark : styles.light]} accessibilityViewIsModal>
      <Text accessibilityRole="header" style={[styles.errorTitle, { color: textColor }]}>Не удалось открыть EDU POS</Text>
      <Text style={[styles.errorBody, { color: textColor }]}>{message}</Text>
      {retry && <Pressable onPress={retry} accessibilityRole="button" style={styles.retry}>
        <Text style={styles.retryText}>Повторить</Text>
      </Pressable>}
    </View>
  );
}

const styles = StyleSheet.create({
  light: { flex: 1, backgroundColor: '#ffffff' },
  dark: { flex: 1, backgroundColor: '#101010' },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: 24 },
  errorTitle: { fontSize: 20, fontWeight: '600', textAlign: 'center' },
  errorBody: { marginTop: 8, fontSize: 15, textAlign: 'center' },
  retry: { backgroundColor: '#005bff', marginTop: 20, paddingHorizontal: 24, paddingVertical: 13, borderRadius: 10 },
  retryText: { color: '#ffffff', fontWeight: '600', fontSize: 15 },
});
