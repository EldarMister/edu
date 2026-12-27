const networks = new Set<() => void>(); let online = true;
export const networkOnline = () => online;
export const onNetwork = (listener: () => void) => { networks.add(listener); return () => { networks.delete(listener); }; };
export function setNetwork(value: boolean) { if (online === value) return; online = value; [...networks].forEach(l => l()); }
