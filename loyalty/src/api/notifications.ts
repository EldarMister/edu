import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { push } from '@/push';
import type { News } from '@/push.types';
import type { Lang } from '@/lib/strings';
import { api, isDemo } from './client';
import { demoNews } from './demo-news';
import type { PurchaseDetails } from './types';

/** In the demo there is no server to send them: the phone notifies itself. */
const ready = () => (isDemo() ? push.local : push.ready);
/** `off` — the guest has turned them off in the profile; the permission of the phone stays. */
const KEY = 'push';

/** Set once the guest has answered the screen that explains what the notifications are for. */
const ASKED_KEY = 'push-asked';

const wanted = async () => (await AsyncStorage.getItem(KEY)) !== 'off';
const isOn = async () => (await wanted()) && (await push.permission()) === 'yes';

/** The server is told the address at every start: it changes by itself, and so may the language. */
async function report(lang: Lang) {
  if (!isDemo() && await isOn()) await api().setDevice({ token: await push.address(), platform: push.platform, language: lang });
}

/** Without internet the guest does not wait for it any longer. */
const PATIENCE_MS = 3000;

/** On sign-out: this phone gets no more news of the guest, even if the server cannot be told so now. */
export async function silencePhone() {
  if (!ready() || isDemo()) return;
  const leave = async () => {
    if (await isOn()) await api().forgetDevice(await push.address()).catch(() => {});
    await push.leave();
  };
  await Promise.race([leave().catch(() => {}), new Promise((done) => setTimeout(done, PATIENCE_MS))]);
}

/** Is it time to explain and ask: once on a phone, and only while the phone can still ask. The demo shows the screen too. */
export async function mustAskNotifications() {
  try {
    if ((!ready() && !isDemo()) || await AsyncStorage.getItem(ASKED_KEY)) return false;
    return isDemo() || ((await wanted()) && (await push.permission()) === 'undecided');
  } catch { return false; }
}

/** The answer to that screen. After «not now» there is the switch in the profile. */
export async function answerNotifications(allow: boolean, channel: string, lang: Lang) {
  try {
    await AsyncStorage.setItem(ASKED_KEY, 'yes');
    if (!allow || !ready()) return;
    await push.setName(channel);
    await push.ask();
    if (isDemo()) await tellInDemo(lang);
  } catch { /* The guest goes on; the switch in the profile asks again. */ }
}

/** Only in the demo: about this purchase, or without one — the greeting, if the birthday is known. */
export async function tellInDemo(lang: Lang, bought?: PurchaseDetails) {
  if (!ready() || !(await isOn())) return;
  await (bought ? demoNews.purchase(bought, lang) : demoNews.birthday(lang));
}

const never = () => false;

/** Works while a guest is signed in. */
export function useNotifications({ lang, channel, open, quiet }: {
  lang: Lang; channel: string; open: (news: News) => void; quiet: (news: News) => boolean;
}) {
  const client = useQueryClient();
  useEffect(() => {
    if (!ready()) return undefined;
    const tell = () => void report(lang).catch(() => {});
    void push.setName(channel).then(tell, tell);
    return push.listen({ moved: tell, came: () => void client.invalidateQueries(), opened: open, quiet: isDemo() ? never : quiet });
  }, [channel, client, lang, open, quiet]);
}

/** The switch in the profile; `on` is null where there is nothing to switch. */
export function useNotificationSwitch(lang: Lang) {
  const [on, setOn] = useState<boolean | null>(null);
  const look = useCallback(() => { if (ready()) void isOn().then(setOn, () => setOn(false)); }, []);
  useEffect(() => {
    look();
    // Back from the settings of the phone.
    const back = AppState.addEventListener('change', (state) => { if (state === 'active') look(); });
    return () => back.remove();
  }, [look]);

  const turn = useCallback(async (next: boolean) => {
    setOn(next);
    try {
      if (next) {
        await AsyncStorage.removeItem(KEY);
        const allowed = await push.permission();
        // Refused once, the phone does not ask again: only its settings help.
        if (allowed === 'no') await Linking.openSettings();
        else if (allowed === 'yes' || (await push.ask())) await report(lang);
      } else {
        await AsyncStorage.setItem(KEY, 'off');
        if (!isDemo()) await api().forgetDevice(await push.address());
      }
    } catch { /* No internet: the server is told at the next start, or drops the address by itself. */ }
    look();
  }, [lang, look]);
  return { on, turn };
}
