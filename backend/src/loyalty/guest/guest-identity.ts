import { Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, createPublicKey, timingSafeEqual, type JsonWebKey } from 'node:crypto';
import { decode, sign, verify, type JwtPayload } from 'jsonwebtoken';
import { ordoApp } from '../ordo-app';

type Keys = { url: string; issuers: [string, ...string[]] };
const GOOGLE: Keys = { url: 'https://www.googleapis.com/oauth2/v3/certs', issuers: ['https://accounts.google.com', 'accounts.google.com'] };
const APPLE: Keys = { url: 'https://appleid.apple.com/auth/keys', issuers: ['https://appleid.apple.com'] };
const APPLE_API = 'https://appleid.apple.com/auth';
const KEYS_FOR_MS = 3_600_000;
const REFRESH_AFTER_MS = 60_000;
const TIMEOUT_MS = 10_000;
const REVIEW_PASSWORD_MIN = 16;
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

/** Checks the sign-in tokens of Google and Apple, and leaves Apple when a guest deletes the account. */
@Injectable()
export class GuestIdentity {
  private readonly logger = new Logger('OrdoSignIn');
  private readonly cache = new Map<string, { at: number; keys: (JsonWebKey & { kid?: string })[] }>();

  async google(idToken: string) {
    const claims = await this.check(idToken, GOOGLE, ordoApp.googleClientId());
    return { id: claims.sub!, email: claims.email_verified === true && typeof claims.email === 'string' ? claims.email : null };
  }

  async apple(identityToken: string) {
    const claims = await this.check(identityToken, APPLE, ordoApp.appleClientId());
    return { id: claims.sub!, email: typeof claims.email === 'string' ? claims.email : null };
  }

  /**
   * The people who check the app in the stores have no way past the codes of Google. Without both variables, or with a short
   * password, nobody gets in this way.
   */
  review(login: string, password: string) {
    const own = process.env.ORDO_REVIEW_LOGIN?.trim(), secret = process.env.ORDO_REVIEW_PASSWORD?.trim();
    const open = !!own && !!secret && secret.length >= REVIEW_PASSWORD_MIN;
    const right = open && [same(login, own), same(password, secret)].every(Boolean);
    if (!right) throw new UnauthorizedException('Неверный логин или пароль');
  }

  private async key({ url }: Keys, kid: string) {
    const known = this.cache.get(url);
    const find = () => this.cache.get(url)?.keys.find((key) => key.kid === kid);
    const age = known ? Date.now() - known.at : Infinity;
    if (age > KEYS_FOR_MS || (!find() && age > REFRESH_AFTER_MS)) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!response.ok) throw new Error(String(response.status));
        this.cache.set(url, { at: Date.now(), keys: ((await response.json()) as { keys: JsonWebKey[] }).keys });
      } catch (error) {
        // The keys change rarely: the ones already known go on working.
        this.logger.warn(`Ключи входа не загрузились (${url}): ${(error as Error).message}`);
        if (!known) throw new ServiceUnavailableException('Не удалось проверить вход. Попробуйте ещё раз');
      }
    }
    return find();
  }

  private async check(token: string, from: Keys, audience: string): Promise<JwtPayload> {
    const denied = new UnauthorizedException('Не удалось подтвердить вход. Попробуйте ещё раз');
    const header = decode(token, { complete: true })?.header;
    if (header?.alg !== 'RS256' || !header.kid) throw denied;
    const jwk = await this.key(from, header.kid);
    if (!jwk) throw denied;
    try {
      const claims = verify(token, createPublicKey({ key: jwk, format: 'jwk' }), {
        algorithms: ['RS256'], issuer: from.issuers, audience,
      });
      if (typeof claims === 'string' || !claims.sub) throw denied;
      return claims;
    } catch {
      throw denied;
    }
  }

  // ---- Отзыв входа Apple при удалении аккаунта (требование App Store) ----

  /** Needs the key «Sign in with Apple»: without it the sign-in works, but cannot be revoked. */
  private appleSecret() {
    const key = process.env.ORDO_APPLE_PRIVATE_KEY;
    if (!key) return null;
    return sign({}, key.replace(/\\n/g, '\n'), { algorithm: 'ES256', keyid: ordoApp.appleKeyId(), issuer: ordoApp.appleTeamId(), subject: ordoApp.appleClientId(),
      audience: 'https://appleid.apple.com', expiresIn: '5m' });
  }

  private async applePost(path: string, fields: Record<string, string>) {
    const secret = this.appleSecret();
    if (!secret) return null;
    const response = await fetch(`${APPLE_API}/${path}`, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
      body: new URLSearchParams({ client_id: ordoApp.appleClientId(), client_secret: secret, ...fields }) });
    if (!response.ok) throw new Error(`Apple ${path}: ${response.status}`);
    return response;
  }

  /** The one-time code of the sign-in → the token by which it can be revoked later. */
  async appleRefreshToken(code: string) {
    try {
      const response = await this.applePost('token', { grant_type: 'authorization_code', code });
      return response ? ((await response.json()) as { refresh_token?: string }).refresh_token ?? null : null;
    } catch (error) {
      this.logger.warn((error as Error).message);
      return null;
    }
  }

  async revokeApple(refreshToken: string) {
    try {
      await this.applePost('revoke', { token: refreshToken, token_type_hint: 'refresh_token' });
    } catch (error) {
      this.logger.warn((error as Error).message);
    }
  }
}
