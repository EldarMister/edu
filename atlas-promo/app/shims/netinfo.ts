import { onNetwork, networkOnline } from '../bridge';
const state = () => ({ type: networkOnline() ? 'cellular' : 'none', isConnected: networkOnline(), isInternetReachable: networkOnline(), details: null });
export const addEventListener = (listener: (value: ReturnType<typeof state>) => void) => { queueMicrotask(() => listener(state())); return onNetwork(() => listener(state())); };
export const fetch = async () => state();
export const configure = () => undefined;
export default { addEventListener, fetch, configure };
