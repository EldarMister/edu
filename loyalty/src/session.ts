import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'session';
const TOKEN_KEY = 'token';

/** `name` — signed in, but the guest has not said their name yet. */
export type Step = 'signIn' | 'name' | 'in';

/** What EDU POS knows this phone by. Every request carries it, so it is also kept in memory. */
let token: string | null = null;
export const sessionToken = () => token;

/** Where this phone stands. Asked once, before the first screen. */
export async function sessionStep(): Promise<Step> {
  const [saved, kept] = await Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem(TOKEN_KEY)]).catch(() => [null, null]);
  token = kept;
  return saved === null ? 'signIn' : saved === 'name' ? 'name' : 'in';
}

export async function startSession(given: string) {
  token = given;
  await AsyncStorage.multiSet([[KEY, 'name'], [TOKEN_KEY, given]]);
}

/** The name is known: from now on the app opens straight away. */
export const finishSignIn = () => AsyncStorage.setItem(KEY, 'in');

export async function forgetSession() {
  token = null;
  await AsyncStorage.multiRemove([KEY, TOKEN_KEY]);
}
