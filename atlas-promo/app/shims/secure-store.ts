// Kept in memory: every simulation starts with a signed-in driver and no trip left over from the last one.
// The driver's own choices on the phone (theme, voice) do survive a reload.
const SAVED = /theme|voice|appearance|language|sound/i, PREFIX = 'atlas-simulator:';
const values = new Map<string, string>();
for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i)!; if (key.startsWith(PREFIX)) values.set(key.slice(PREFIX.length), localStorage.getItem(key)!); }
export const AFTER_FIRST_UNLOCK = 0, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1, WHEN_UNLOCKED = 2, WHEN_UNLOCKED_THIS_DEVICE_ONLY = 3;
export const getItem = (key: string) => values.get(key) ?? null;
export const setItem = (key: string, value: string) => { values.set(key, value); if (SAVED.test(key)) localStorage.setItem(PREFIX + key, value); };
export const getItemAsync = async (key: string) => getItem(key);
export const setItemAsync = async (key: string, value: string) => setItem(key, value);
export const deleteItemAsync = async (key: string) => { values.delete(key); localStorage.removeItem(PREFIX + key); };
export const isAvailableAsync = async () => true;
