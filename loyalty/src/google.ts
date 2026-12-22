import { Platform } from 'react-native';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import type { Google } from './google.types';

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const ready = !!webClientId && (Platform.OS !== 'ios' || !!iosClientId);

// The token is made out to the web client: that is the one EDU POS checks it against.
if (ready) GoogleSignin.configure({ webClientId, iosClientId });

export const google: Google = {
  ready,
  async ask() {
    if (!ready) throw new Error('Google: this build has no client IDs');
    await GoogleSignin.hasPlayServices();
    const answer = await GoogleSignin.signIn();
    if (answer.type === 'cancelled') return null;
    if (!answer.data.idToken) throw new Error('Google: no ID token');
    return answer.data.idToken;
  },
  name() {
    const user = ready ? GoogleSignin.getCurrentUser()?.user : null;
    return user ? { firstName: user.givenName ?? '', lastName: user.familyName ?? '' } : null;
  },
  async leave() {
    if (ready) await GoogleSignin.signOut();
  },
  async revoke() {
    if (ready) await GoogleSignin.revokeAccess();
  },
};
