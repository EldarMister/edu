// Port of PWA features/qr/i18n.tsx: the guest menu speaks the language chosen by the cafe, not the app's one.

export type QrLanguage = 'ru' | 'ky' | 'en';
export type QrForms = Record<QrLanguage, [string, string, string]>;

/** Русская плюрализация. */
function plural(n: number, forms: [string, string, string]): string {
  const abs = Math.abs(n) % 100;
  const d = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (d > 1 && d < 5) return forms[1];
  if (d === 1) return forms[0];
  return forms[2];
}

/** Ключ — русская строка, как в остальном приложении. */
const DICTIONARY: Record<string, { ky: string; en: string }> = {
  'Стол': { ky: 'Үстөл', en: 'Table' },
  'Ваш стол': { ky: 'Сиздин үстөл', en: 'Your table' },
  'за столом': { ky: 'үстөлдө', en: 'at the table' },
  'Отзыв': { ky: 'Пикир', en: 'Review' },
  'Оставить': { ky: 'Калтыруу', en: 'Leave one' },
  'Оставить отзыв': { ky: 'Пикир калтыруу', en: 'Leave a review' },
  'О заведении': { ky: 'Жай жөнүндө', en: 'About' },
  'Позвонить': { ky: 'Чалуу', en: 'Call' },
  'Варианты': { ky: 'Варианттар', en: 'Options' },
  'Меню не найдено или отключено.': { ky: 'Меню табылган жок же өчүрүлгөн.', en: 'This menu was not found or is turned off.' },
  'Проверьте ссылку или спросите её у заведения.': {
    ky: 'Шилтемени текшериңиз же жайдан сураңыз.',
    en: 'Check the link or ask the venue for it.',
  },
  'Поиск по меню': { ky: 'Менюдан издөө', en: 'Search the menu' },
  'Очистить поиск': { ky: 'Издөөнү тазалоо', en: 'Clear search' },
  'Тёмная тема': { ky: 'Караңгы тема', en: 'Dark theme' },
  'Светлая тема': { ky: 'Жарык тема', en: 'Light theme' },
  'Меню': { ky: 'Меню', en: 'Menu' },
  'Блюда не найдены': { ky: 'Тамактар табылган жок', en: 'No dishes found' },
  'Измените запрос.': { ky: 'Суроону өзгөртүңүз.', en: 'Try another search.' },
  'Меню скоро появится.': { ky: 'Меню жакында пайда болот.', en: 'The menu will appear soon.' },
  'Фото блюд могут незначительно отличаться от реального вида.': {
    ky: 'Тамактардын сүрөттөрү чыныгы көрүнүштөн бир аз айырмаланышы мүмкүн.',
    en: 'Dish photos may differ slightly from the real serving.',
  },
  'от': { ky: 'баштап', en: 'from' },
  'Добавить': { ky: 'Кошуу', en: 'Add' },
  'Добавляем…': { ky: 'Кошулууда…', en: 'Adding…' },
  'Добавить в заказ': { ky: 'Буйрутмага кошуу', en: 'Add to order' },
  'Уменьшить': { ky: 'Азайтуу', en: 'Decrease' },
  'Увеличить': { ky: 'Көбөйтүү', en: 'Increase' },
  'Закрыть': { ky: 'Жабуу', en: 'Close' },
  'Назад': { ky: 'Артка', en: 'Back' },
  'Выберите вариант': { ky: 'Вариантты тандаңыз', en: 'Choose an option' },
  'Комментарий к блюду': { ky: 'Тамакка комментарий', en: 'Note for this dish' },
  'Например, без лука': { ky: 'Мисалы, пиязсыз', en: 'For example, no onion' },
  'Вам может понравиться': { ky: 'Сизге жагышы мүмкүн', en: 'You may also like' },
  'Всё описание': { ky: 'Толук сүрөттөмө', en: 'Full description' },
  'Свернуть': { ky: 'Жыйноо', en: 'Collapse' },
  'Корзина': { ky: 'Себет', en: 'Cart' },
  'Общий заказ': { ky: 'Жалпы буйрутма', en: 'Shared order' },
  'Корзина пуста': { ky: 'Себет бош', en: 'The cart is empty' },
  'Добавьте блюда из меню.': { ky: 'Менюдан тамак кошуңуз.', en: 'Add dishes from the menu.' },
  'Вы': { ky: 'Сиз', en: 'You' },
  'Гость': { ky: 'Конок', en: 'Guest' },
  'Очистить мои позиции': { ky: 'Менин позицияларымды тазалоо', en: 'Remove my items' },
  'Убрать ваши позиции?': { ky: 'Позицияларыңызды алып салуубу?', en: 'Remove your items?' },
  'Позиции других гостей останутся в заказе.': {
    ky: 'Башка коноктордун позициялары буйрутмада калат.',
    en: 'Other guests’ items will stay in the order.',
  },
  'Убрать': { ky: 'Алып салуу', en: 'Remove' },
  'Комментарий к заказу': { ky: 'Буйрутмага комментарий', en: 'Order note' },
  'Готово': { ky: 'Даяр', en: 'Done' },
  'Что-то ещё?': { ky: 'Дагы бир нерсе?', en: 'Anything else?' },
  'Итого': { ky: 'Жалпы', en: 'Total' },
  'Округление': { ky: 'Тегеректөө', en: 'Rounding' },
  'Отправить заказ': { ky: 'Буйрутманы жөнөтүү', en: 'Send order' },
  'Отправляем…': { ky: 'Жөнөтүлүүдө…', en: 'Sending…' },
  'Отправить заказ?': { ky: 'Буйрутманы жөнөтөбүзбү?', en: 'Send the order?' },
  'Все позиции общего заказа будут отправлены официанту и на кухню.': {
    ky: 'Жалпы буйрутманын бардык позициялары официантка жана ашканага жөнөтүлөт.',
    en: 'All items of the shared order will be sent to the waiter and the kitchen.',
  },
  'Отмена': { ky: 'Жокко чыгаруу', en: 'Cancel' },
  'Отправить': { ky: 'Жөнөтүү', en: 'Send' },
  'Мои заказы': { ky: 'Менин буйрутмаларым', en: 'My orders' },
  'Заказ отправлен': { ky: 'Буйрутма жөнөтүлдү', en: 'Order sent' },
  'Ваш общий заказ принят': { ky: 'Жалпы буйрутмаңыз кабыл алынды', en: 'Your shared order is accepted' },
  'Номер заказа': { ky: 'Буйрутманын номери', en: 'Order number' },
  'Статус заказа': { ky: 'Буйрутманын абалы', en: 'Order status' },
  'Принят': { ky: 'Кабыл алынды', en: 'Accepted' },
  'Готовится': { ky: 'Даярдалууда', en: 'Cooking' },
  'Готов': { ky: 'Даяр', en: 'Ready' },
  'Подан': { ky: 'Берилди', en: 'Served' },
  'Оплачен': { ky: 'Төлөндү', en: 'Paid' },
  'Это предпросмотр: заказ не отправляется.': { ky: 'Бул алдын ала көрүү: буйрутма жөнөтүлбөйт.', en: 'This is a preview: the order is not sent.' },
  'Заказ оплачен': { ky: 'Буйрутма төлөндү', en: 'Order paid' },
  'Спасибо! Ждём вас снова': { ky: 'Рахмат! Дагы күтөбүз', en: 'Thank you! Come again' },
  'Отправлен на кухню': { ky: 'Ашканага жөнөтүлдү', en: 'Sent to the kitchen' },
  'Отказано': { ky: 'Четке кагылды', en: 'Declined' },
  'Отменено': { ky: 'Жокко чыгарылды', en: 'Cancelled' },
  'Состав заказа': { ky: 'Буйрутманын курамы', en: 'Order items' },
  'Итого к оплате': { ky: 'Төлөөгө жалпы', en: 'Total to pay' },
  'Вернуться в меню': { ky: 'Менюга кайтуу', en: 'Back to the menu' },
  'В меню': { ky: 'Менюга', en: 'To the menu' },
  'Заказ завершён': { ky: 'Буйрутма аяктады', en: 'Order completed' },
  'Спасибо, что были у нас! Этот заказ закрыт.': {
    ky: 'Бизде болгонуңуз үчүн рахмат! Бул буйрутма жабылды.',
    en: 'Thank you for visiting! This order is closed.',
  },
  'Чтобы заказать снова, начните новый заказ.': {
    ky: 'Кайра буйрутма берүү үчүн жаңы буйрутма баштаңыз.',
    en: 'Start a new order to order again.',
  },
  'Сделать новый заказ': { ky: 'Жаңы буйрутма берүү', en: 'Start a new order' },
  'Стол не найден или ссылка устарела.': {
    ky: 'Үстөл табылган жок же шилтеме эскирген.',
    en: 'The table was not found or the link is outdated.',
  },
  'Отсканируйте QR-код на столе ещё раз.': {
    ky: 'Үстөлдөгү QR-кодду кайра сканерлеңиз.',
    en: 'Scan the QR code on the table again.',
  },
  'Как вам у нас?': { ky: 'Бизде кандай болду?', en: 'How was your visit?' },
  'Поставьте оценку': { ky: 'Баа коюңуз', en: 'Tap to rate' },
  'Расскажите, что понравилось или что стоит улучшить': {
    ky: 'Эмне жакканын же эмнени жакшыртуу керектигин айтыңыз',
    en: 'Tell us what you liked or what we could improve',
  },
  'Ваше имя (необязательно)': { ky: 'Атыңыз (милдеттүү эмес)', en: 'Your name (optional)' },
  'Отправить отзыв': { ky: 'Пикирди жөнөтүү', en: 'Send review' },
  'Спасибо за отзыв!': { ky: 'Пикириңиз үчүн рахмат!', en: 'Thank you for your review!' },
  'Мы обязательно его прочитаем.': { ky: 'Биз аны сөзсүз окуйбуз.', en: 'We will definitely read it.' },
  'Адрес': { ky: 'Дарек', en: 'Address' },
  'Телефон': { ky: 'Телефон', en: 'Phone' },
  'Эл. почта': { ky: 'Эл. почта', en: 'Email' },
  'Сеть': { ky: 'Тармак', en: 'Network' },
  'Пароль': { ky: 'Сырсөз', en: 'Password' },
  'Скопировать': { ky: 'Көчүрүү', en: 'Copy' },
  'Скопировано': { ky: 'Көчүрүлдү', en: 'Copied' },
  'Мы в соцсетях': { ky: 'Биз социалдык тармактарда', en: 'Follow us' },
  'Не удалось выполнить действие': { ky: 'Аракет аткарылган жок', en: 'Something went wrong' },
  'Акции': { ky: 'Акциялар', en: 'Offers' },
  'ряд блюд': { ky: 'айрым тамактарга', en: 'on selected dishes' },
  'Выбрать блюда': { ky: 'Тамак тандоо', en: 'Choose dishes' },
  'Отзывы': { ky: 'Пикирлер', en: 'Reviews' },
  'Ваша оценка': { ky: 'Сиздин бааңыз', en: 'Your rating' },
  'Отзыв увидят другие гости.': { ky: 'Пикирди башка коноктор көрөт.', en: 'Other guests will see your review.' },
  'Смотреть': { ky: 'Көрүү', en: 'View' },
  'По умолчанию': { ky: 'Демейки', en: 'Default' },
  'Сначала новые': { ky: 'Алгач жаңылары', en: 'Newest first' },
  'Сначала хорошие': { ky: 'Алгач жакшылары', en: 'Best first' },
  'Сначала плохие': { ky: 'Алгач начарлары', en: 'Worst first' },
  'Сортировка отзывов': { ky: 'Пикирлерди иреттөө', en: 'Sort reviews' },
  'Отзывов пока нет': { ky: 'Азырынча пикирлер жок', en: 'No reviews yet' },
  'Здесь появятся отзывы гостей о заведении.': { ky: 'Бул жерде коноктордун пикирлери чыгат.', en: 'Guest reviews of the venue will appear here.' },
  'Не удалось загрузить отзывы': { ky: 'Пикирлерди жүктөө мүмкүн болгон жок', en: 'Could not load reviews' },
  'из 5': { ky: '5тен', en: 'out of 5' },
  'Повторить': { ky: 'Кайталоо', en: 'Retry' },
  'сом': { ky: 'сом', en: 'som' },
};

const ITEM_FORMS: QrForms = {
  ru: ['позиция', 'позиции', 'позиций'],
  ky: ['позиция', 'позиция', 'позиция'],
  en: ['item', 'items', 'items'],
};

const GUEST_FORMS: QrForms = {
  ru: ['гость', 'гостя', 'гостей'],
  ky: ['конок', 'конок', 'конок'],
  en: ['guest', 'guests', 'guests'],
};

function count(language: QrLanguage, n: number, forms: QrForms) {
  const set = forms[language];
  if (language === 'en') return `${n} ${n === 1 ? set[0] : set[1]}`;
  return `${n} ${plural(n, set)}`;
}

export interface QrTranslator {
  language: QrLanguage;
  t: (text: string) => string;
  /** «5 отзывов»: the word in the form its number wants. */
  counted: (n: number, forms: QrForms) => string;
  items: (n: number) => string;
  guests: (n: number) => string;
  /** «от 120 сом» — в кыргызском слово стоит после суммы. */
  from: (price: string) => string;
  /** Сумма для гостя: «1 444,15 сом». */
  money: (value: number | string) => string;
  locale: string;
}

export function createTranslator(language: QrLanguage): QrTranslator {
  const t = (text: string) => (language === 'ru' ? text : DICTIONARY[text]?.[language] ?? text);
  const amount = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'ru-RU', { maximumFractionDigits: 2 });
  const currency = t('сом');
  return {
    language,
    t,
    counted: (n, forms) => count(language, n, forms),
    items: (n) => count(language, n, ITEM_FORMS),
    guests: (n) => count(language, n, GUEST_FORMS),
    from: (price) => (language === 'ky' ? `${price} ${t('от')}` : `${t('от')} ${price}`),
    money: (value) => `${amount.format(Number(value) || 0)} ${currency}`,
    locale: language === 'en' ? 'en-GB' : language === 'ky' ? 'ky-KG' : 'ru-RU',
  };
}

export const RATING_FORMS: QrForms = {
  ru: ['оценка', 'оценки', 'оценок'],
  ky: ['баа', 'баа', 'баа'],
  en: ['rating', 'ratings', 'ratings'],
};
export const REVIEW_FORMS: QrForms = {
  ru: ['отзыв', 'отзыва', 'отзывов'],
  ky: ['пикир', 'пикир', 'пикир'],
  en: ['review', 'reviews', 'reviews'],
};

export function asQrLanguage(value: string | null | undefined): QrLanguage {
  return value === 'ky' || value === 'en' ? value : 'ru';
}
