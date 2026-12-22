import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const Context = createContext<(node: ReactNode) => void>(() => {});

/** Around the whole app: draws what a screen puts over everything, the tabs included. */
export function OverlayHost({ children }: { children: ReactNode }) {
  const [over, setOver] = useState<ReactNode>(null);
  return <Context.Provider value={setOver}>{children}{over}</Context.Provider>;
}

/** Its children are drawn over the whole app instead of here. One at a time. */
export function Overlay({ children }: { children: ReactNode }) {
  const show = useContext(Context);
  useEffect(() => { show(children); });
  useEffect(() => () => show(null), [show]);
  return null;
}
