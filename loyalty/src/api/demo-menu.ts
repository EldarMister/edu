import type { Dish, Menu, Promotion } from './types';

/** What the invented restaurants of `demo.ts` cook. The first word is the one the invented checks call a dish by. */
type Line = [name: string, price: number, description?: string, more?: Partial<Pick<Dish, 'oldPrice' | 'per' | 'variants'>>];

/** Pictures of the demo by their links: every one is CC0 or in the public domain. A dish without one shows how a cafe without photos looks. */
const flickr = (path: string) => `https://live.staticflickr.com/${path}_z.jpg`;
const commons = (path: string) => `https://upload.wikimedia.org/wikipedia/commons/thumb/${path}/960px-${path.split('/')[2]}`;
const PHOTOS: Record<string, string> = {
  steak: 'https://images.rawpixel.com/editor_1024/czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvdXB3azYxNjY2NjEzLXdpa2ltZWRpYS1pbWFnZS1rb3diNTZqdS5qcGc.jpg',
  fries: commons('2/2f/French_fries_and_spices.jpg'),
  tea: commons('5/5b/Teapot_2010_G1.jpg'),
  plov: flickr('65535/51668055761_3d5b8e21c7'),
  chicken: flickr('1442/24244253091_6203731590'),
  manty: 'https://pd.w.org/2025/01/2986790d9d29c9a47.10830959-768x1024.jpeg',
  achik: 'https://cdn.stocksnap.io/img-thumbs/960w/2033C482D4.jpg',
  bread: 'https://pd.w.org/2025/04/383680fd2d7e78282.86511398-768x1024.jpg',
  guiru: flickr('65535/51668073866_5c9167eb37'),
  boso: 'https://pd.w.org/2026/01/100696db549a95517.10715569-1024x768.jpg',
  dumplings: flickr('1744/40970284160_35f76338cb'),
};
PHOTOS.osh = PHOTOS.plov!;
PHOTOS.salad = PHOTOS.achik!;
/** The covers of the pages; the other restaurants have none. */
export const COVERS: Record<string, string> = { maanai: PHOTOS.steak!, chaykhana: PHOTOS.chicken! };

const size = (name: string, price: number) => ({ name, price, oldPrice: null });

const DISHES: Record<string, Record<string, Record<string, Line>>> = {
  maanai: {
    'Горячее': {
      steak: ['Стейк из говядины', 690, 'Мраморная говядина, печёный перец и соус демиглас.'],
      pasta: ['Паста с курицей', 420, 'Сливочный соус, шампиньоны и пармезан.'],
      ribs: ['Рёбра барбекю', 640, 'Томлёные шесть часов, с кукурузой и капустным салатом.', { oldPrice: 760 }],
      fish: ['Форель на гриле', 180, 'Иссык-Кульская форель с лимоном и травами.', { per: { amount: 100, unit: 'g' } }],
    },
    'Салаты и закуски': {
      caesar: ['Салат «Цезарь»', 380, 'Курица, романо, гренки и соус на анчоусах.'], greek: ['Греческий салат', 340, 'Брынза, маслины и оливковое масло.'],
      fries: ['Картофель фри', 180], wings: ['Крылышки острые', 390, 'Восемь штук, с соусом из голубого сыра.'],
    },
    'Пицца': {
      margarita: ['Маргарита', 420, 'Томаты, моцарелла и базилик.', { variants: [size('25 см', 420), size('33 см', 590)] }],
      pepperoni: ['Пепперони', 480, 'Острая колбаса и двойная моцарелла.', { variants: [size('25 см', 480), size('33 см', 670)] }],
    },
    'Напитки': {
      latte: ['Латте', 190], raf: ['Раф ванильный', 230, 'Эспрессо, сливки и ванильный сахар.'],
      lemonade: ['Лимонад домашний', 220, 'Лимон, мята и имбирь.', { variants: [size('Стакан, 0,4 л', 220), size('Кувшин, 1 л', 480)] }],
    },
    'Десерты': { cheesecake: ['Чизкейк', 260, 'Нью-йоркский, с ягодным соусом.'], honey: ['Медовик', 240, undefined, { oldPrice: 290 }] },
  },
  chaykhana: {
    'Горячее': {
      plov: ['Плов праздничный', 320, 'Узгенский рис, баранина, нут и барбарис.'], manty: ['Манты', 260, 'Пять штук, с рубленой бараниной и луком.'],
      kuurdak: ['Куурдак', 390, 'Жареная баранина с картофелем и луком.'],
    },
    'Мангал': { shashlyk: ['Шашлык из баранины', 280, 'Палочка, на углях из арчи.'], chicken: ['Шашлык из курицы', 210] },
    'Салаты': { achik: ['Салат «Ачик-чучук»', 140, 'Помидоры, лук и острый перец.'] },
    'Чай и хлеб': { tea: ['Чай зелёный, чайник', 100], bread: ['Лепёшка тандырная', 40] },
  },
  lagman: {
    'Лагман': {
      guiru: ['Гюро-лагман', 330, 'Тянутая лапша, говядина и овощи в густом соусе.'], boso: ['Босо-лагман', 350, 'Жареная лапша с яйцом и мясом.'],
      ganfan: ['Ганфан', 340, 'Рис с говядиной и овощами.'],
    },
    'Ещё': {
      dumplings: ['Пельмени домашние', 290], ashlyan: ['Ашлян-фу', 180, 'Холодный суп с крахмальной лапшой, острый.'], tea: ['Чай чёрный, чайник', 80],
    },
  },
  piala: {
    'Кофе': {
      cappuccino: ['Капучино', 180, undefined, { variants: [size('250 мл', 180), size('350 мл', 220)] }], flat: ['Флэт уайт', 210], syrup: ['Сироп', 40],
    },
    'Выпечка': { croissant: ['Круассан', 160, 'Слоёный, на сливочном масле.'], cheesecake: ['Чизкейк', 240] },
  },
  plov: {
    'Плов': {
      osh: ['Плов по-ошски', 290, 'Красный узгенский рис, баранина и жёлтая морковь.', { variants: [size('Половина', 180), size('Порция', 290)] }],
      choi: ['Чайханский плов', 340, 'С нутом, изюмом и казы.'],
    },
    'К плову': { salad: ['Салат «Ачик-чучук»', 120], tea: ['Чай зелёный, чайник', 80] },
  },
  burger: {
    'Бургеры': {
      classic: ['Классический', 320, 'Котлета из говядины, соленья и фирменный соус.'], cheese: ['Двойной чизбургер', 450, 'Две котлеты и двойной чеддер.', { oldPrice: 520 }],
    },
    'К бургерам': { fries: ['Картофель фри', 150], cola: ['Кола', 90] },
  },
  pekarnya: {
    'Выпечка': { samsa: ['Самса с мясом', 90, 'Из тандыра, с говядиной и луком.'], bun: ['Булочка с корицей', 110], pie: ['Яблочный пирог', 130, 'Кусок.'] },
    'Хлеб': { tokoch: ['Токоч', 45], rye: ['Хлеб ржаной', 80] },
  },
};

const plain: Omit<Promotion, 'id' | 'name'> = {
  birthday: false, percent: null, amount: null, until: null, weekdays: [], hours: null, minAmount: 0, minQuantity: 1, only: [], except: [],
};
const PROMOTIONS: Record<string, (Partial<Promotion> & { name: string })[]> = {
  maanai: [
    { name: 'Счастливые часы', percent: 20, weekdays: [1, 2, 3, 4, 5], hours: { from: '15:00', to: '17:00' }, only: ['Напитки', 'Десерты'] },
    { name: 'Подарок имениннику', percent: 15, birthday: true, except: ['Стейк из говядины'] },
  ],
  chaykhana: [{ name: 'Большая компания', percent: 10, minAmount: 3000 }],
  burger: [{ name: 'Обед за углями', amount: 100, weekdays: [1, 2, 3, 4, 5], hours: { from: '12:00', to: '15:00' }, minAmount: 500 }],
};

/** The dish an invented check names. */
export function demoDish(place: string, key: string): [name: string, price: number] {
  const line = Object.values(DISHES[place]!).find((dishes) => key in dishes)![key]!;
  return [line[0], line[1]];
}

export function demoMenu(place: string): Menu {
  return {
    // Nobody's number: the call goes nowhere.
    phone: place === 'maanai' ? '+996 000 000 000' : null,
    email: null,
    socials: [],
    promotions: (PROMOTIONS[place] ?? []).map((rule, i) => ({ ...plain, ...rule, id: `${place}-${i}` })),
    categories: Object.entries(DISHES[place] ?? {}).map(([name, dishes]) => ({
      id: name, name,
      dishes: Object.entries(dishes).map(([id, [dish, price, description = null, more]]) => ({
        id, name: dish, price, description, photo: PHOTOS[id] ?? null, oldPrice: null, per: null, variants: [], ...more,
      })),
    })),
  };
}
