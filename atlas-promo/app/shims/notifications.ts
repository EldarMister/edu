// Offers and messages reach the app through its socket; the simulated phone has no push service.
const subscription = { remove() {} }, permission = { status: 'granted', granted: true, canAskAgain: true };
export const setNotificationHandler = () => undefined, addNotificationReceivedListener = () => subscription, addNotificationResponseReceivedListener = () => subscription;
export const getPermissionsAsync = async () => permission, requestPermissionsAsync = async () => permission, getLastNotificationResponseAsync = async () => null;
export const clearLastNotificationResponseAsync = async () => undefined, setNotificationChannelAsync = async () => null, setNotificationCategoryAsync = async () => null;
export const getPresentedNotificationsAsync = async () => [], dismissNotificationAsync = async () => undefined, dismissAllNotificationsAsync = async () => undefined;
export const registerTaskAsync = async () => null, getExpoPushTokenAsync = async () => ({ data: '' }), addPushTokenListener = () => subscription;
export const deleteNotificationChannelAsync = async () => undefined, setBadgeCountAsync = async () => true;
export const AndroidImportance = { MIN: 1, LOW: 2, DEFAULT: 3, HIGH: 4, MAX: 5 }, AndroidAudioUsage = {}, AndroidAudioContentType = {}, AndroidNotificationVisibility = {}, AndroidNotificationPriority = {};
export const DEFAULT_ACTION_IDENTIFIER = 'default';
