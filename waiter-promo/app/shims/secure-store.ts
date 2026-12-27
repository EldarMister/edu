const values = new Map<string, string>(Object.entries((window as unknown as { __SECURE?: Record<string, string> }).__SECURE ?? {}));
export const AFTER_FIRST_UNLOCK = 0, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1, WHEN_UNLOCKED = 2, WHEN_UNLOCKED_THIS_DEVICE_ONLY = 3;
export const getItem = (key: string) => values.get(key) ?? null;
export const setItem = (key: string, value: string) => { values.set(key, value); };
export const getItemAsync = async (key: string) => getItem(key);
export const setItemAsync = async (key: string, value: string) => setItem(key, value);
export const deleteItemAsync = async (key: string) => { values.delete(key); };
export const isAvailableAsync = async () => true;
