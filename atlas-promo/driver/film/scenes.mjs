// Что показывать в каждой съёмке: куда смотрит камера и какая часть экрана выделена. Всё привязано к словам диктора и к касаниям из съёмки.
export const FULL = [422, 1.72];
const LOW = [700, 2.35], SHEET = [600, 2.2], TOP = [200, 2.35];

/** `w(фраза, начало слова, какое по счёту)`, `b(фраза)` — {at, to}, `tap(имя)` и `drag(n)` — секунды ролика. */
export function scenes(c, { w, b, tap, drag }) {
  const slider = (on, n = 0) => ['slider', on, drag(n) + 0.62, { r: 36 }];
  const to = (id) => b(id).to + 0.2;
  const S = {
    home: () => ({ cam: [[b('line1').at + 0.1, LOW], [b('line3').at - 0.3, [690, 2.45]], [tap('leave') + 0.05, [420, 2.2]], [tap('quit') + 0.35, FULL]],
      light: [slider(w('line1', 'смену')), ['head', w('line1', 'линии') - 0.1, to('line1'), { r: 18, grow: [4, 2, 4, 2] }], ['orders', w('line2', 'сколько'), w('line2', 'доход') - 0.15], ['cash', w('line2', 'доход') - 0.1, to('line2')], ['leave', b('line3').at + 0.4, tap('leave') + 0.05]] }),
    need: () => ({ cam: [[w('line4', 'проверенные') - 0.5, [420, 2.2]], [tap('tab3') + 0.1, [220, 2.2]]],
      light: [['docs', w('line4', 'проверенные') - 0.1, tap('tab3') - 0.35], ['deposit', tap('tab3') + 0.5, to('line4'), { r: 22 }]] }),
    offer: () => ({ cam: [[w('offer1', 'сверху') - 0.6, [640, 2.35]], [tap('accept') + 0.35, FULL]],
      light: [['way', w('offer1', 'сверху'), w('offer1', 'ниже') - 0.1, { grow: [6, 4, 6, 4] }], ['route', w('offer1', 'откуда') - 0.1, w('offer1', 'комментарий') - 0.1, { grow: [6, 4, 6, 4] }], ['note', w('offer1', 'комментарий') - 0.05, w('offer1', 'рейтинг') - 0.1, { r: 12, grow: [8, 9, 8, 9] }], ['who', w('offer1', 'рейтинг') - 0.05, to('offer1'), { box: [10, 676, 370, 50] }], ['accept', w('offer2', 'кнопке') - 0.1, tap('accept') + 0.05, { r: 34 }]] }),
    skip: () => ({ cam: [[b('offer3').at - 0.3, TOP], [tap('skip') + 0.5, FULL], [b('offer4').at + 0.1, [650, 2.3]]],
      light: [['skip', w('offer3', 'подходит'), tap('skip') + 0.05, { r: 26 }], ['accept', w('offer4', 'оставляйте') - 0.1, w('offer4', 'приложение'), { r: 34 }], ['head', w('offer4', 'снимет') + 0.4, c.to - 0.15, { r: 18, grow: [4, 2, 4, 2] }]] }),
    pickup: () => ({ cam: [[w('pickup1', 'навигатор') - 0.5, TOP], [b('pickup3').at - 0.2, FULL], [w('pickup3', 'коснитесь') - 0.7, [690, 2.2]], [tap('more') + 0.1, SHEET]],
      light: [['turn', w('pickup1', 'навигатор'), to('pickup1'), { r: 14 }], ['speed', b('pickup2').at, w('pickup2', 'рядом') - 0.1, { r: 24, grow: [5, 5, 3, 5] }], ['sign', w('pickup2', 'рядом'), w('pickup2', 'превысите') - 0.1, { r: 14, grow: [6, 6, 6, 84] }], ['short', w('pickup3', 'коснитесь') - 0.2, tap('short') + 0.05, { r: 18 }], ['call', w('pickup4', 'звонок') - 0.1, w('pickup4', 'чат') - 0.12, { r: 14 }], ['chat', w('pickup4', 'чат') - 0.1, w('pickup4', 'отмена') - 0.12, { r: 14 }], ['cancel', w('pickup4', 'отмена') - 0.1, c.to - 0.2, { r: 14 }]] }),
    arrive: () => ({ cam: [[b('arrive1').at - 0.4, LOW], [tap('more') + 0.1, SHEET], [tap('chat') + 0.1, [150, 2.3]]],
      light: [slider(w('arrive1', 'приехали')), ['wait', w('arrive2', 'отсчёт'), w('arrive2', 'цене') - 0.15, { r: 14 }], ['pay', w('arrive2', 'цене') - 0.1, to('arrive2'), { grow: [4, 0, 4, 0] }], ['who', w('arrive3', 'увидите') - 0.2, w('arrive3', 'чате') - 0.5], ['chat', w('arrive3', 'чате') - 0.45, tap('chat') - 0.12, { r: 14 }]] }),
    start: () => ({ cam: [[b('ride1').at - 0.4, LOW], [drag(0) + 1.0, FULL]], light: [slider(b('ride1').at + 0.2)] }),
    stop: () => ({ cam: [[b('ride2').at - 0.2, LOW], [drag(1) + 1.0, FULL]],
      light: [slider(w('ride2', 'отметьте')), slider(w('ride2', 'продолжить') - 0.1, 1), ['wait', w('ride2', 'ожидание') - 0.05, to('ride2') - 0.15, { grow: [6, 4, 6, 4] }]].sort((x, y) => x[1] - y[1]) }),
    finish: () => ({ cam: [[b('ride3').at - 0.4, LOW], [drag(0) + 0.8, [540, 1.95]], [tap('rate') + 0.15, [650, 2.2]]],
      light: [slider(w('ride3', 'конце')), ['sum', w('ride3', 'наличные') - 0.1, to('ride3'), { r: 14 }], ['rate', b('ride4').at - 0.5, tap('rate') + 0.05, { r: 14 }]] }),
    next: () => ({ cam: [[w('next1', 'предлагает') + 0.2, [620, 2.25]], [tap('accept') + 0.3, FULL], [w('next3', 'новый') - 0.4, [680, 2.2]], [tap('chip') + 0.1, SHEET]],
      light: [['way', w('next2', 'расстояние') - 0.1, w('next2', 'подходит') - 0.1, { grow: [6, 4, 6, 4] }], ['accept', w('next2', 'подходит'), tap('accept') + 0.05, { r: 34 }], ['chip', w('next3', 'новый') + 0.1, to('next3'), { r: 22 }], ['chip', b('next4').at, tap('chip') + 0.05, { r: 22 }], ['places', w('next4', 'адреса') - 0.05, w('next4', 'чат') - 0.12, { grow: [6, 4, 6, -270] }], ['chat', w('next4', 'чат') - 0.1, w('next4', 'отмена') - 0.12, { r: 14 }], ['cancel', w('next4', 'отмена') - 0.1, w('next4', 'звонок') - 0.2, { r: 14 }]] }),
    nextdone: () => ({ cam: [[c.from, LOW], [drag(0) + 0.9, FULL], [w('next6', 'маршрут') - 0.4, TOP]], light: [slider(c.from + 0.1), ['turn', w('next6', 'маршрут'), c.to - 0.3, { r: 14 }]] }),
    nextpause: () => ({ cam: [[c.from, [620, 2.2]], [w('next7', 'встанут') - 0.3, TOP], [tap('ready') + 0.35, FULL]], light: [['accept', c.from + 0.3, w('next7', 'предложений') + 0.1, { r: 34 }], ['card', w('next7', 'паузу') - 0.1, tap('ready') + 0.05, { r: 19 }]] }),
    nextoff: () => ({ cam: [[c.from, [220, 2.25]]], light: [['row', w('next8', 'выключите') - 0.3, c.to - 0.25, { grow: [318, 24, 14, 26] }]] }),
    parcel: () => ({ cam: [[b('parcel1').at - 0.1, [640, 2.35]], [tap('accept') + 0.35, FULL]],
      light: [['door', w('parcel1', 'от') - 0.1, w('parcel1', 'забрать') - 0.1, { r: 10, grow: [8, 6, 8, 6] }], ['route', w('parcel1', 'забрать') - 0.05, to('parcel1') - 0.2, { grow: [6, 4, 6, 4] }], ['accept', to('parcel1') - 0.15, tap('accept') + 0.05, { r: 34 }]] }),
    parcelget: () => ({ cam: [[c.from, LOW]], light: [slider(w('parcel2', 'приехали')), slider(w('parcel2', 'подтвердите') - 0.15, 1)] }),
    parcelgive: () => ({ cam: [[c.from, LOW], [drag(1) + 0.8, [640, 2.3]], [tap('paid') + 0.3, [540, 1.95]]],
      light: [slider(w('parcel3', 'снова')), ['sum', w('parcel3', 'оплату') - 0.1, w('parcel3', 'подтвердите') - 0.15, { r: 12, grow: [8, 4, 8, 4] }], ['paid', w('parcel3', 'подтвердите') - 0.1, tap('paid') + 0.05, { r: 14 }]] }),
    offline: () => ({ cam: [[c.from, FULL], [w('trouble1', 'завершайте') - 0.7, LOW], [w('trouble1', 'вернётся') + 0.1, [540, 1.95]]],
      light: [slider(w('trouble1', 'завершайте') - 0.2), ['saved', w('trouble1', 'сохранит') - 0.1, w('trouble1', 'вернётся') - 0.15, { r: 18 }]] }),
    cancel: () => ({ cam: [[b('trouble2').at + 0.2, SHEET]], light: [['cancel', w('trouble2', 'нажмите') - 0.1, tap('cancel') + 0.05, { r: 14 }], ['text', w('trouble2', 'пассажиру') - 0.1, c.to - 0.25, { r: 10, grow: [8, 6, 8, 6] }]] }),
    money: () => ({ cam: [[tap('tab2') + 0.1, [220, 2.05]], [w('money1', 'каждая') - 0.5, [560, 2.1]], [tap('tab3') + 0.1, [330, 2.05]], [tap('out') + 0.15, [640, 2.2]]],
      light: [['bars', w('money1', 'доход') - 0.1, w('money1', 'каждая') - 0.1, { r: 18 }], ['trip', w('money1', 'каждая'), w('money1', 'наличные') - 0.12, { grow: [54, 6, 300, 6] }], ['cash', w('money1', 'наличные') - 0.1, w('money1', 'бонусы') - 0.12, { r: 18, grow: [13, 8, 13, 8] }], ['bonus', w('money1', 'бонусы') - 0.1, w('money1', 'комиссия') - 0.12, { r: 18, grow: [13, 8, 13, 8] }], ['fee', w('money1', 'комиссия') - 0.1, to('money1'), { r: 18, grow: [13, 8, 13, 8] }],
        ['deposit', w('money2', 'депозит') - 0.05, w('money2', 'бонусы') - 0.12, { r: 22 }], ['gifts', w('money2', 'бонусы') - 0.1, w('money2', 'наличные') - 0.12, { grow: [6, 0, 6, 0] }], ['inform', w('money2', 'наличные') - 0.1, to('money2'), { grow: [6, 0, 6, 0] }],
        ['out', b('money3').at, tap('out') + 0.05, { r: 20 }], ['mbank', w('money3', 'эм') - 0.05, w('money3', 'о') - 0.1, { grow: [6, 0, 6, 0] }], ['obank', w('money3', 'о') - 0.05, w('money3', 'или') - 0.05, { grow: [6, 0, 6, 0] }], ['kompanion', w('money3', 'компаньон') - 0.1, w('money3', 'депозит') - 0.15, { grow: [6, 0, 6, 0] }], ['can', w('money3', 'депозит') - 0.05, c.to - 0.2, { r: 10, grow: [8, 1, 8, 6] }]] }),
    settings: () => ({ cam: [[b('settings1').at - 0.2, [420, 2.05]], [w('settings1', 'здесь') - 0.3, [220, 2.05]], [w('settings1', 'язык') - 0.5, [640, 2.05]], [tap('dark') + 0.4, FULL]],
      light: [['eco', w('settings1', 'эконом') - 0.1, w('settings1', 'комфорт') - 0.12, { grow: [318, 13, 14, 13] }], ['comfort', w('settings1', 'комфорт') - 0.1, w('settings1', 'доставку') - 0.12, { grow: [318, 13, 14, 13] }], ['parcel', w('settings1', 'доставку') - 0.1, w('settings1', 'здесь') - 0.1, { grow: [318, 13, 14, 13] }], ['voice', w('settings1', 'озвучка') - 0.05, w('settings1', 'язык') - 0.12, { grow: [318, 13, 14, 13] }], ['lang', w('settings1', 'язык') - 0.1, w('settings1', 'тёмная') - 0.15]] }),
    profile: () => ({ cam: [[c.from + 0.1, [330, 2.1]]], light: [['docs', w('settings2', 'документы') - 0.1, w('settings2', 'автомобиль') - 0.12], ['car', w('settings2', 'автомобиль') - 0.1, w('settings2', 'поддержка') - 0.15], ['help', w('settings2', 'поддержка') - 0.12, c.to - 0.1]] }),
  }[c.name]();
  return S;
}
