import { AppleAuthenticationScope, signInAsync } from 'expo-apple-authentication';
import type { Apple } from './apple.types';

export const apple: Apple = {
  ready: true,
  async ask() {
    try {
      const answer = await signInAsync({ requestedScopes: [AppleAuthenticationScope.FULL_NAME, AppleAuthenticationScope.EMAIL] });
      if (!answer.identityToken) throw new Error('Apple: no identity token');
      return {
        identityToken: answer.identityToken,
        authorizationCode: answer.authorizationCode ?? undefined,
        // Apple says the name only the first time a guest signs in.
        firstName: answer.fullName?.givenName ?? undefined,
        lastName: answer.fullName?.familyName ?? undefined,
      };
    } catch (error) {
      if ((error as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
      throw error;
    }
  },
};
