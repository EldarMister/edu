import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { push } from '@/push';
import type { News } from '@/push.types';
import type { Lang } from '@/lib/strings';
import { api, isDemo } from './client';

/** Nobody sends anything in the demo. */
const ready = push.ready && !isDemo;
/** `off` — the guest has turned them off in the profile; the permission of the phone stays. */
const KEY = 'push';

const wanted = async () => (await AsyncStorage.getItem(KEY)) !== 'off';
const isOn = async () => (await wanted()) && (await push.permission()) === 'yes';

/** The server is told the address at every start: it changes by itself, and so may the language. */
async function report(lang: Lang) {
  if (await isOn()) await api.setDevice({ token: await push.address(), platform: push.platform, language: lang });
}

/** Without internet the guest does not wait for it any longer. */
const PATIENCE_MS = 3000;

/** On sign-out: this phone gets no more news of the guest, even if the server cannot be told so now. */
export async function silencePhone() {
  if (!ready) return;
  const leave = async () => {
    if (await isOn()) await api.forgetDevice(await push.address()).catch(() => {});
    await push.leave();
  };
  await Promise.race([leave().catch(() => {}), new Promise((done) => setTimeout(done, PATIENCE_MS))]);
}

/**
 * Works while a guest is signed in. The phone is asked for the permission once the guest has a restaurant: before that there
 * is nothing to tell about.
 */
export function useNotifications({ lang, channel, hasRestaurant, open, quiet }: {
  lang: Lang; channel: string; hasRestaurant: boolean; open: (news: News) => void; quiet: (news: News) => boolean;
}) {
  const client = useQueryClient();
  useEffect(() => {
    if (!ready) return undefined;
    const tell = () => void report(lang).catch(() => {});
    void push.setName(channel).then(tell, tell);
    return push.listen({ moved: tell, came: () => void client.invalidateQueries(), opened: open, quiet });
  }, [channel, client, lang, open, quiet]);

  useEffect(() => {
    if (!ready || !hasRestaurant) return;
    void (async () => {
      if ((await wanted()) && (await push.permission()) === 'undecided' && (await push.ask())) await report(lang);
    })().catch(() => {});
  }, [hasRestaurant, lang]);
}

/** The switch in the profile; `on` is null where there is nothing to switch. */
export function useNotificationSwitch(lang: Lang) {
  const [on, setOn] = useState<boolean | null>(null);
  const look = useCallback(() => { if (ready) void isOn().then(setOn, () => setOn(false)); }, []);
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
        await api.forgetDevice(await push.address());
      }
    } catch { /* No internet: the server is told at the next start, or drops the address by itself. */ }
    look();
  }, [lang, look]);
  return { on, turn };
}
