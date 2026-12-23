import { createContext, Fragment, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react';

type Show = (id: string, node?: ReactNode) => void;

const Context = createContext<Show>(() => {});

/** Around the whole app: draws what the screens put over everything, the tabs included. */
export function OverlayHost({ children }: { children: ReactNode }) {
  const [layers, setLayers] = useState<{ id: string; node: ReactNode }[]>([]);
  const show = useCallback<Show>((id, node) => setLayers((all) => {
    if (node === undefined) return all.filter((layer) => layer.id !== id);
    return all.some((layer) => layer.id === id) ? all.map((layer) => (layer.id === id ? { id, node } : layer)) : [...all, { id, node }];
  }), []);
  return (
    <Context.Provider value={show}>
      {children}
      {layers.map(({ id, node }) => <Fragment key={id}>{node}</Fragment>)}
    </Context.Provider>
  );
}

/** Its children are drawn over the whole app instead of here. Screens that stay mounted keep their own layers. */
export function Overlay({ children = null }: { children?: ReactNode }) {
  const id = useId();
  const show = useContext(Context);
  useEffect(() => { show(id, children); });
  useEffect(() => () => show(id), [id, show]);
  return null;
}
