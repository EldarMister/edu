// Разрешения выданы, адреса для пушей нет: шторку уведомлений рисует сам ролик.
const granted = { status: 'granted', granted: true, canAskAgain: true };
// Первый вход (window.__FIRST): разрешений ещё не спрашивали.
let asked = !(window as unknown as { __FIRST?: boolean }).__FIRST; const now = () => (asked ? granted : { status: 'undetermined', granted: false, canAskAgain: true });
export const setNotificationHandler = () => undefined, setNotificationChannelAsync = async () => null, getPermissionsAsync = async () => now(), requestPermissionsAsync = async () => { asked = true; return granted; };
export const getDevicePushTokenAsync = async () => ({ type: 'fcm', data: 'film' }), getExpoPushTokenAsync = async () => ({ type: 'expo', data: 'film' });
export const getLastNotificationResponseAsync = async () => null, getLastNotificationResponse = () => null, clearLastNotificationResponse = () => undefined, clearLastNotificationResponseAsync = async () => undefined;
const none = () => ({ remove() {} });
export const addNotificationReceivedListener = none, addNotificationResponseReceivedListener = none, addPushTokenListener = none;
export const setBadgeCountAsync = async () => true, dismissAllNotificationsAsync = async () => undefined, dismissNotificationAsync = async () => undefined, getPresentedNotificationsAsync = async () => [], scheduleNotificationAsync = async () => 'n';
export const AndroidImportance = { MAX: 5, HIGH: 4, DEFAULT: 3, LOW: 2 }, AndroidNotificationVisibility = { PUBLIC: 1 }, DEFAULT_ACTION_IDENTIFIER = 'default', IosAuthorizationStatus = { PROVISIONAL: 3, AUTHORIZED: 2 };
export const AndroidNotificationPriority = { MAX: 'max', HIGH: 'high', DEFAULT: 'default' }, addNotificationsDroppedListener = none;
