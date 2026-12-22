import { sessionToken } from '@/session';
import { demoApi } from './demo';
import { httpApi } from './http';

const baseUrl = process.env.EXPO_PUBLIC_API_URL;

/** No server address — invented data. The screens say so. */
export const isDemo = !baseUrl;

let ended = () => {};
/** The server knows this guest no more: the account is deleted, or the sign-in is a year old. */
export const onSessionEnd = (listener: () => void) => { ended = listener; };

export const api = baseUrl ? httpApi(baseUrl, sessionToken, () => ended()) : demoApi;
