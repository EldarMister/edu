import { som } from '@/lib/format';
import type { Lang } from '@/lib/strings';
import { push } from '@/push';
import type { News } from '@/push.types';
import { demoApi } from './demo';
import type { PurchaseDetails } from './types';

/** Time enough to lock the phone or to leave the app, as it would be with a real one. */
const AFTER_S = 6;
const GIFT = 15;

const TEXTS = {
  ru: {
    purchase: (paid: string, earned: string, spent: string | null) => `💸 Покупка на ${paid}. ${spent ? `Списано ${spent}, кешбэк` : 'Кешбэк'} +${earned}.`,
    birthday: (cafe: string) => `🎂 ${cafe} поздравляет вас с днём рождения! 🎁 Сегодня для вас скидка ${GIFT}%. Приходите, ждём вас.`,
  },
  ky: {
    purchase: (paid: string, earned: string, spent: string | null) => `💸 ${paid} сатып алуу. ${spent ? `${spent} жумшалды, кешбэк` : 'Кешбэк'} +${earned}.`,
    birthday: (cafe: string) => `🎂 ${cafe} сизди туулган күнүңүз менен куттуктайт! 🎁 Бүгүн сизге ${GIFT}% арзандатуу. Келиңиз, күтөбүз.`,
  },
};

const tell = (title: string, body: string, news: News) => push.show({ title, body, news, after: AFTER_S });

/**
 * The demo has no server to send anything, so the phone notifies itself, in the words of the server (EDU POS,
 * src/loyalty/guest-push.ts).
 */
export const demoNews = {
  purchase: ({ id, restaurantName, total, earned, spent }: PurchaseDetails, lang: Lang) =>
    tell(restaurantName, TEXTS[lang].purchase(som(total - spent), som(earned), spent ? som(spent) : null), { kind: 'purchase', purchaseId: id }),
  /** The real one comes on the day itself. */
  async birthday(lang: Lang) {
    const cafe = (await demoApi.getRestaurants()).find((place) => place.joined);
    if (cafe && (await demoApi.getCard()).birthday) await tell(cafe.name, TEXTS[lang].birthday(cafe.name), { kind: 'birthday' });
  },
};
