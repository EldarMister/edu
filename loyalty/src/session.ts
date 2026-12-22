import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'session';

/** `name` — signed in, but the guest has not said their name yet. */
export type Step = 'signIn' | 'name' | 'in';

/** Where this phone stands. The token of the server will live here too. */
export async function sessionStep(): Promise<Step> {
  const saved = await AsyncStorage.getItem(KEY).catch(() => null);
  return saved === null ? 'signIn' : saved === 'name' ? 'name' : 'in';
}

/** STUB: asks Google nothing and lets everyone in. The real sign-in will get a Google token and trade it for one of EDU POS. */
export const signInWithGoogle = () => AsyncStorage.setItem(KEY, 'name');

/** The name is known: from now on the app opens straight away. */
export const finishSignIn = () => AsyncStorage.setItem(KEY, 'demo');

export const forgetSession = () => AsyncStorage.removeItem(KEY);
