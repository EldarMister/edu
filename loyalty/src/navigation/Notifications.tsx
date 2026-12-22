import { useCallback } from 'react';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useLoadPurchase, useNotifications, usePlace } from '@/api';
import type { News } from '@/push.types';
import { useSettings } from '@/settings';
import { useCardOpen } from './qr';
import { screens } from './ref';
import type { StackParams } from './types';

/** Lives with the tabs, that is, while a guest is signed in. A tapped notification opens its purchase. */
export function Notifications() {
  const { lang, t } = useSettings();
  const { mine } = usePlace();
  const navigation = useNavigation<NavigationProp<StackParams>>();
  const load = useLoadPurchase();
  const cardOpen = useCardOpen();

  const open = useCallback(({ purchaseId }: News) => {
    if (!purchaseId) return;
    // A check that was returned whole is no longer among the purchases: then the guest stays where they are.
    load(purchaseId).then((purchase) => navigation.navigate('Purchase', { purchase }), () => {});
  }, [load, navigation]);
  // The card at the till shows the purchase itself, with a sound.
  const quiet = useCallback(
    ({ kind }: News) => kind === 'purchase' && (cardOpen.current || (screens.isReady() && screens.getCurrentRoute()?.name === 'Paid')),
    [cardOpen],
  );
  useNotifications({ lang, channel: t.notificationsName, hasRestaurant: !!mine?.length, open, quiet });
  return null;
}
