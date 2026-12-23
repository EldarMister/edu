import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import type { News, Push } from './push.types';

const ios = Platform.OS === 'ios';
/** The server sends to it by this name. */
const CHANNEL = 'purchases';

const newsOf = ({ request }: Notifications.Notification) => request.content.data as unknown as News;
const permissionOf = ({ granted, canAskAgain, status }: Notifications.NotificationPermissionsStatus) =>
  granted ? 'yes' : status === 'undetermined' && canAskAgain ? 'undecided' : 'no';

export const push: Push = {
  ready: ios || !!Constants.expoConfig?.extra?.push,
  local: true,
  platform: ios ? 'ios' : 'android',
  permission: async () => permissionOf(await Notifications.getPermissionsAsync()),
  ask: async () => (await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })).granted,
  address: async () => String((await Notifications.getDevicePushTokenAsync()).data),
  leave: () => Notifications.unregisterForNotificationsAsync(),
  show: async ({ title, body, news, after }) => {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data: { ...news }, sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: after, channelId: CHANNEL },
    });
  },
  // Android 13 asks the guest only once there is a channel.
  setName: async (name) => {
    if (!ios) await Notifications.setNotificationChannelAsync(CHANNEL, { name, importance: Notifications.AndroidImportance.HIGH });
  },
  listen({ moved, came, opened, quiet }) {
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const shown = !quiet(newsOf(notification));
        return { shouldShowBanner: shown, shouldShowList: shown, shouldPlaySound: shown, shouldSetBadge: false };
      },
    });
    const open = (response: Notifications.NotificationResponse) => {
      Notifications.clearLastNotificationResponse();
      const news = newsOf(response.notification);
      if (news?.kind) opened(news);
    };
    // The one that has started the app was tapped before anybody listened.
    const first = Notifications.getLastNotificationResponse();
    if (first) open(first);
    const all = [
      Notifications.addPushTokenListener(moved),
      Notifications.addNotificationReceivedListener(came),
      Notifications.addNotificationResponseReceivedListener(open),
    ];
    return () => all.forEach((one) => one.remove());
  },
};
