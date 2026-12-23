import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { sign } from 'jsonwebtoken';
import { connect } from 'node:http2';
import { firebaseMessaging } from '../push/firebase';
import { guestCafes } from './loyalty-cafe';
import { ordoApp } from './ordo-app';

type Db = Prisma.TransactionClient;
type Money = Prisma.Decimal | number;
type Language = 'ru' | 'ky';
type Message = { title: string; body: string; data: Record<string, string> };
/** Sends to the phones and names the tokens that lead to no phone any more. */
type Sender = (tokens: string[], message: Message) => Promise<string[]>;

/** What has happened to the guest's bonuses. `level` — the percent of the group they have just reached. */
export type GuestNews =
  | { kind: 'purchase'; orderId: string; level?: number }
  | { kind: 'refund'; orderId: string; amount: Money }
  | { kind: 'bonuses' | 'welcome'; clientId: string; amount: Money }
  | { kind: 'birthday'; clientId: string; offer: { percent: boolean; value: Money; from: string | null } };

const logger = new Logger('OrdoPush');
const TIMEOUT_MS = 10_000;

/** 1250.5 → «1 250,5 сом», the way the app writes sums. */
export function som(value: Money) {
  const [whole, part] = String(Math.round(Math.abs(Number(value)) * 100) / 100).split('.');
  return `${whole.replace(/\B(?=(\d{3})+$)/g, '\u00A0')}${part ? `,${part}` : ''}\u00A0сом`;
}

type Facts = { paid: Money; earned: Money; spent: Money; balance: Money; discount: boolean; cafe: string };
type Offer = Extract<GuestNews, { kind: 'birthday' }>['offer'];
const gift = (offer: Offer) => (offer.percent ? `${percent(Number(offer.value))}%` : som(offer.value));

const TEXTS: Record<Language, (news: GuestNews, facts: Facts) => string[]> = {
  ru: (news, { paid, earned, spent, balance, discount, cafe }) => {
    if (news.kind === 'birthday') return lines(`${cafe} поздравляет вас с днём рождения!`,
      `🎁 Сегодня для вас скидка ${gift(news.offer)}${news.offer.from ? ` при заказе от ${news.offer.from}` : ''}. Приходите, ждём вас.`);
    const left = !discount && `На карте ${som(balance)}.`;
    if (news.kind === 'purchase') return lines(`Покупка на ${som(paid)}.`,
      sentence(Number(spent) > 0 && `списано ${som(spent)}`, Number(earned) > 0 && `кешбэк +${som(earned)}`),
      news.level && (discount ? `🎉 Теперь ваша скидка ${percent(news.level)}%.` : `🎉 Теперь ваш кешбэк ${percent(news.level)}%.`));
    if (news.kind === 'refund') return lines(`Возврат ${som(news.amount)}.`, left);
    if (news.kind === 'welcome') return lines(`Дарим ${som(news.amount)} за знакомство.`);
    return lines(Number(news.amount) > 0 ? `Вам начислено ${som(news.amount)}.` : `Списано ${som(news.amount)}.`, left);
  },
  ky: (news, { paid, earned, spent, balance, discount, cafe }) => {
    if (news.kind === 'birthday') return lines(`${cafe} сизди туулган күнүңүз менен куттуктайт!`,
      `🎁 Бүгүн сизге ${gift(news.offer)} арзандатуу${news.offer.from ? ` (${news.offer.from} жогору буйрутмага)` : ''}. Келиңиз, күтөбүз.`);
    const left = !discount && `Картада ${som(balance)}.`;
    if (news.kind === 'purchase') return lines(`${som(paid)} сатып алуу.`,
      sentence(Number(spent) > 0 && `${som(spent)} жумшалды`, Number(earned) > 0 && `кешбэк +${som(earned)}`),
      news.level && (discount ? `🎉 Эми арзандатууңуз ${percent(news.level)}%.` : `🎉 Эми кешбэгиңиз ${percent(news.level)}%.`));
    if (news.kind === 'refund') return lines(`${som(news.amount)} кайтарылды.`, left);
    if (news.kind === 'welcome') return lines(`Таанышуу үчүн ${som(news.amount)} белек.`);
    return lines(Number(news.amount) > 0 ? `Сизге ${som(news.amount)} кошулду.` : `${som(news.amount)} жумшалды.`, left);
  },
};
/** Stands first: a closed notification shows only the beginning of the text. */
function emoji(news: GuestNews, { earned }: Facts) {
  if (news.kind === 'birthday') return '🎂';
  if (news.kind === 'purchase') return Number(earned) > 0 ? '💸' : '🧾';
  if (news.kind === 'refund') return '↩️';
  return Number(news.amount) > 0 ? '🎁' : '💳';
}
const lines = (...parts: (string | false | 0 | undefined)[]) => parts.filter((part): part is string => !!part);
const sentence = (...parts: (string | false)[]) => {
  const text = lines(...parts).join(', ');
  return text && `${text[0].toUpperCase()}${text.slice(1)}.`;
};
const percent = (value: number) => String(value).replace('.', ',');

export const newsText = (language: string, news: GuestNews, facts: Facts) =>
  [emoji(news, facts), ...(TEXTS[language as Language] ?? TEXTS.ru)(news, facts)].join(' ');

/**
 * Tells the guest of ordo + what has happened. Called once everything is saved and never awaited by the till: a payment
 * does not wait for a notification and does not fail with it. Without the keys of Firebase and Apple it does nothing.
 */
export async function tellGuest(db: Db, news: GuestNews) {
  try {
    const on = Object.entries(senders()).flatMap(([platform, send]) => send ? [{ platform, send }] : []);
    if (!on.length) return;
    const order = 'orderId' in news ? await db.order.findUnique({ where: { id: news.orderId },
      select: { loyaltyClientId: true, finalAmount: true, loyaltyEarned: true, loyaltySpent: true } }) : null;
    const id = 'clientId' in news ? news.clientId : order?.loyaltyClientId;
    const client = id ? await db.loyaltyClient.findUnique({ where: { id },
      select: { cafeId: true, balance: true, group: { select: { program: true } }, guest: { select: { devices: true } } } }) : null;
    if (!client?.guest?.devices.length) return;
    const [cafe] = await guestCafes(db, { cafeId: client.cafeId });
    const facts: Facts = { paid: order?.finalAmount ?? 0, earned: order?.loyaltyEarned ?? 0, spent: order?.loyaltySpent ?? 0,
      balance: Prisma.Decimal.max(0, client.balance), discount: client.group.program === 'discount', cafe: cafe?.name ?? 'ordo +' };
    const data = { kind: news.kind, restaurantId: client.cafeId, ...('orderId' in news && { purchaseId: news.orderId }) };
    const dead = await Promise.all(on.flatMap(({ platform, send }) => ['ru', 'ky'].map((language) => {
      const tokens = client.guest!.devices.filter((device) => device.platform === platform && device.language === language).map(({ token }) => token);
      return tokens.length ? send(tokens, { title: cafe?.name ?? 'ordo +', body: newsText(language, news, facts), data }) : [];
    })));
    if (dead.flat().length) await db.loyaltyDevice.deleteMany({ where: { token: { in: dead.flat() } } });
  } catch (error) {
    logger.warn(`Уведомление гостю не отправлено: ${(error as Error).message}`);
  }
}

// ---- Доставка ----

let ready: Record<'android' | 'ios', Sender | null> | undefined;
const senders = () => ready ??= { android: androidSender(), ios: iosSender() };
/** For the tests: other senders, or none — read the keys again. */
export const useSenders = (other?: typeof ready) => { ready = other; };

/** Its own Firebase project if there is one, otherwise the one of the staff app. */
function androidSender(): Sender | null {
  const own = process.env.ORDO_FIREBASE_SERVICE_ACCOUNT_BASE64;
  const messaging = own ? firebaseMessaging(logger, own, undefined, 'ordo')
    : firebaseMessaging(logger, process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  return messaging && (async (tokens, { title, body, data }) => {
    const { responses } = await messaging.sendEachForMulticast({ tokens, notification: { title, body }, data,
      android: { priority: 'high', notification: { channelId: 'purchases', sound: 'default' } } });
    return tokens.filter((_, index) => {
      const code = responses[index].error?.code;
      if (code && !DEAD.has(code)) logger.warn(`FCM: ${code}`);
      return !!code && DEAD.has(code);
    });
  });
}
const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

/** Straight to Apple. Its key for notifications is usually not the one for the sign-in: that one Apple refuses here. */
function iosSender(): Sender | null {
  const { ORDO_APNS_KEY_ID: keyid, ORDO_APNS_PRIVATE_KEY: key } = process.env;
  if (!keyid || !key) return null;
  const issuer = ordoApp.appleTeamId();
  const topic = ordoApp.appleClientId();
  let pass = { at: 0, token: '' };
  return (tokens, { title, body, data }) => new Promise((resolve, reject) => {
    // Apple takes a pass that is at most an hour old and asks not to make a new one for every message.
    if (Date.now() - pass.at > 45 * 60_000) pass = { at: Date.now(), token: sign({}, key.replace(/\\n/g, '\n'), { algorithm: 'ES256', keyid, issuer }) };
    const session = connect(process.env.ORDO_APNS_URL ?? 'https://api.push.apple.com');
    const timer = setTimeout(() => session.destroy(new Error('APNs: нет ответа')), TIMEOUT_MS);
    session.on('error', reject).on('close', () => clearTimeout(timer));
    const payload = JSON.stringify({ aps: { alert: { title, body }, sound: 'default' }, body: data });
    void Promise.all(tokens.map((token) => new Promise<string[]>((done, fail) => {
      const request = session.request({ ':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${pass.token}`,
        'apns-topic': topic, 'apns-push-type': 'alert', 'apns-priority': '10' });
      let status = 0, answer = '';
      request.setEncoding('utf8').on('response', (headers) => { status = Number(headers[':status']); })
        .on('data', (chunk) => { answer += chunk; }).on('error', fail)
        .on('end', () => {
          const gone = status === 410 || /BadDeviceToken|DeviceTokenNotForTopic/.test(answer);
          if (status !== 200 && !gone) logger.warn(`APNs: ${status} ${answer.slice(0, 100)}`);
          done(gone ? [token] : []);
        }).end(payload);
    }))).then((gone) => resolve(gone.flat()), reject).finally(() => session.close());
  });
}
