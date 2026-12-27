import * as React from 'react';
const loaded = new Map<string, Promise<unknown>>();
export function loadAsync(fonts: Record<string, string | { uri: string }>) {
  return Promise.all(Object.entries(fonts).map(([name, source]) => {
    if (!loaded.has(name)) loaded.set(name, new FontFace(name, `url("${typeof source === 'string' ? source : source.uri}")`).load().then(face => { document.fonts.add(face); }));
    return loaded.get(name);
  }));
}
export function useFonts(fonts: Record<string, string | { uri: string }>) {
  const [ready, setReady] = React.useState(false), [error, setError] = React.useState<Error | null>(null);
  React.useEffect(() => { void loadAsync(fonts).then(() => setReady(true), setError); }, []);
  return [ready, error] as const;
}
export const isLoaded = (name: string) => loaded.has(name);
