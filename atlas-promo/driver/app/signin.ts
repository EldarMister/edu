// Водитель уже вошёл. Эти значения понимает только подставной сервер этой страницы.
import * as SecureStore from '../../app/shims/secure-store';
export const DRIVER_ID = '7c0f1a52-6c1e-4b0e-9a55-5e1f0c7d1001';
const part = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = `${part({ alg: 'none' })}.${part({ sub: DRIVER_ID, role: 'DRIVER', exp: 4102444800 })}.film`;
SecureStore.setItem('taxi.session', JSON.stringify({ accessToken: token, refreshToken: 'film' }));
SecureStore.setItem(`taxi.permissionIntro.v2.driver.${DRIVER_ID}`, 'done');
