// The server's road sign service runs here as it is; only its framework and its files are replaced.
import snapshot from 'atlas:road-features';
export const Injectable = () => <T,>(value: T) => value;
export const readFileSync = () => JSON.stringify(snapshot);
export const resolve = (...parts: string[]) => parts.join('/');
export class BadRequestException extends Error {}
export class ForbiddenException extends Error {}
export const OrderStatus = {}, Role = {};
