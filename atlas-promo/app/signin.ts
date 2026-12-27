// Клиент уже вошёл. Эти значения понимает только подставной сервер этой страницы.
import * as SecureStore from './shims/secure-store';
export const CLIENT_ID = '7c0f1a52-6c1e-4b0e-9a55-5e1f0c7d2001';
const part = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = `${part({ alg: 'none' })}.${part({ sub: CLIENT_ID, role: 'CLIENT', exp: 4102444800 })}.film`;
SecureStore.setItem('taxi.session', JSON.stringify({ accessToken: token, refreshToken: 'film' }));
SecureStore.setItem(`taxi.permissionIntro.v2.client.${CLIENT_ID}`, 'done');
SecureStore.setItem(`taxi.permissionIntro.v2.${CLIENT_ID}`, 'done');
