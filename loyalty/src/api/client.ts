import { sessionToken } from '@/session';
import { demoApi } from './demo';
import { httpApi } from './http';

const baseUrl = process.env.EXPO_PUBLIC_API_URL;

/** What the phone of a store reviewer keeps instead of a token: the server gives none to them. */
export const REVIEW = 'review';

/** No server address, or the one who has signed in checks the app for a store — invented data. The screens say so. */
export const isDemo = () => !baseUrl || sessionToken() === REVIEW;

let ended = () => {};
/** The server knows this guest no more: the account is deleted, or the sign-in is a year old. */
export const onSessionEnd = (listener: () => void) => { ended = listener; };

const server = baseUrl ? httpApi(baseUrl, sessionToken, () => ended()) : demoApi;

/** Asked at every call: it changes with who has signed in. */
export const api = () => (isDemo() ? demoApi : server);
