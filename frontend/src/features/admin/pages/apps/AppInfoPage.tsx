import { useState, type ReactNode } from 'react';
import { Modal } from '@/components/Modal';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { onlineMenuLink, useOnlineMenuMutations, useOnlineMenuStatus, useQrMenuMutations, useQrMenuStatus } from '../qr/api';
import { useQrEditable, useQrNotify } from '../qr/useQrSettingsDraft';
import { WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AiArt, AppIcon, AtlasArt, OnlineMenuArt, OrdoArt, QrMenuArt, QueueBoardArt } from './AppArt';
import { aiNumber, useAiAppMutations, useAiStatus } from '../ai/ai-api';
import { AppVideo } from './AppVideo';
import type { AppKey } from './AppsPage';
import { useAtlasMutations, useAtlasStatus } from './atlas-api';
import { useOrdoMutations, useOrdoStatus } from './ordo-api';
import { queueDisplayLink, useQueueDisplayMutations, useQueueDisplayStatus } from './queue-api';
import './apps.css';

/** Что рассказано о приложении на его странице. */
export interface AppStory {
  name: string;
  /** Абзацы вступления; **так** выделяется главное. */
  about: string[];
  features: { title: string; text: string }[];
  steps?: { title: string; text: string }[];
  /** Инструкция по сценариям (вместо общего списка шагов). */
  guide?: { title: string; steps: string[] }[];
  /** Видео о приложении: показывается первым, вместо рисунка «Как это выглядит». */
  video?: { src: string; poster: string };
}

interface AppCopy extends AppStory {
  category: string;
  /** Чьё приложение; без значения — EDU POS. */
  developer?: string;
  /** Сообщения о подключении и отключении и текст подтверждения отключения. */
  connected: string;
  disconnected: string;
  offTitle: string;
  offText: string;
}

/** Приложения, которые подключают к заведению. Кассу для Windows не подключают, а скачивают — см. TillAppPage. */
export type ConnectedAppKey = Exclude<AppKey, 'till'>;

const COPY: Record<ConnectedAppKey, AppCopy> = {
  qr: {
    name: 'QR-меню',
    category: 'Меню и заказы',
    about: [
      '**QR-меню** — меню вашего заведения в телефоне гостя. Гость сканирует QR-код на столе, смотрит блюда с фото и ценами и отправляет заказ сам, не дожидаясь официанта.',
      'Подключение — **бесплатно**.',
    ],
    features: [
      { title: 'Заказ со стола', text: 'Гости одного стола собирают общий заказ со своих телефонов. Заказ сразу приходит на кассу, кухню и бар.' },
      { title: 'Меню из EDU POS', text: 'Блюда, цены и стоп-лист берутся из вашего меню автоматически. Останется выбрать, что показывать гостю, добавить фото и описания.' },
      { title: 'Дизайн под заведение', text: 'Загрузите логотип, выберите акцентный цвет и добавьте слайдер с акциями и новинками.' },
      { title: 'Отзывы и статистика', text: 'Гости ставят оценку и пишут отзыв после заказа. Оценку и отзывы видят все, кто открыл меню, а вы видите, сколько человек его открывали.' },
    ],
    steps: [
      { title: 'Подключите приложение', text: 'Нажмите «Подключить» — это бесплатно. В боковом меню появится раздел «QR-меню».' },
      { title: 'Проверьте меню', text: 'На вкладке «Меню» отметьте, какие категории и блюда видит гость, расставьте их по порядку, добавьте фото и описания.' },
      { title: 'Настройте оформление', text: 'На вкладке «Дизайн» загрузите логотип, выберите цвет и добавьте слайды. Справа — предпросмотр на телефоне.' },
      { title: 'Распечатайте QR-коды', text: 'На вкладке «QR-код» у каждого стола свой код. Распечатайте их и поставьте на столы.' },
      { title: 'Принимайте заказы', text: 'Гость сканирует код и отправляет заказ — он появляется у официанта, на кухне и в баре, как обычный заказ стола.' },
      { title: 'Читайте отзывы', text: 'Оценки и отзывы гостей собираются на вкладке «Отзывы».' },
    ],
    connected: 'QR-меню подключено',
    disconnected: 'QR-меню отключено',
    offTitle: 'Отключить QR-меню?',
    offText: 'QR-коды на столах перестанут открывать меню, гости не смогут отправлять заказы. Настройки, меню и отзывы сохранятся — приложение можно подключить снова.',
  },
  online: {
    name: 'Онлайн-меню',
    category: 'Меню и продвижение',
    about: [
      '**Онлайн-меню** — страница с меню вашего заведения по одной ссылке. Разместите её в профиле Instagram, TikTok, Telegram или отправьте гостю в мессенджере: меню откроется в браузере, без приложений и регистрации.',
      'Это то же меню, что и QR-меню, но для соцсетей: гость смотрит блюда и цены, а заказ делает уже в заведении. Подключение — **бесплатно**.',
    ],
    features: [
      { title: 'Одна ссылка для всех соцсетей', text: 'Короткий адрес с названием заведения и QR-код к нему — для шапки профиля, сторис, визиток и витрины.' },
      { title: 'Всегда актуальные цены', text: 'Меню берётся из EDU POS: изменили цену или поставили блюдо на стоп — страница обновилась сама.' },
      { title: 'Настраивается как QR-меню', text: 'Свои видимость и порядок блюд, логотип, цвет и слайдер. При подключении всё копируется из QR-меню — настраивать заново не нужно.' },
      { title: 'Контакты под рукой', text: 'Адрес, телефон и соцсети заведения — в карточке «О заведении», а кнопка «Позвонить» всегда на экране.' },
      { title: 'Статистика', text: 'Видно, сколько человек открыли меню и сколько раз — по дням.' },
    ],
    steps: [
      { title: 'Подключите приложение', text: 'Нажмите «Подключить». Меню, оформление и контакты скопируются из QR-меню, а странице сразу выдаётся адрес.' },
      { title: 'Проверьте меню и дизайн', text: 'На вкладках «Меню» и «Дизайн» можно скрыть лишнее и изменить оформление — отдельно от QR-меню.' },
      { title: 'Скопируйте ссылку', text: 'На вкладке «Ссылка» скопируйте адрес страницы, при желании измените его и скачайте QR-код.' },
      { title: 'Разместите в соцсетях', text: 'Вставьте ссылку в шапку профиля Instagram или TikTok, в описание Telegram-канала, в 2ГИС и на карты.' },
      { title: 'Следите за статистикой', text: 'На вкладке «Статистика» видно, сколько гостей открывают меню.' },
    ],
    connected: 'Онлайн-меню подключено',
    disconnected: 'Онлайн-меню отключено',
    offTitle: 'Отключить онлайн-меню?',
    offText: 'Ссылка перестанет открываться у гостей. Настройки, меню и адрес страницы сохранятся — приложение можно подключить снова.',
  },
  queue: {
    name: 'Табло заказов',
    category: 'Зал и обслуживание',
    about: [
      '**Табло заказов** — экран «Готовятся / Готовы» для монитора или ТВ в зале. Гость видит, что его заказ приняли и когда его можно забирать, — и не подходит к кассе с вопросом «скоро ли?».',
      'Подходит для фастфуда, кофеен, фудкортов и самовывоза. Подключение — **бесплатно**.',
    ],
    features: [
      { title: 'Работает само', text: 'Заказ попадает на табло, как только его отправили на кухню, переходит в «Готовы», когда кухня и бар всё приготовили, и исчезает, когда заказ забрали, подали или оплатили.' },
      { title: 'Нужен только браузер', text: 'Табло открывается по короткой ссылке на любом мониторе, ТВ или планшете. Вход и установка приложений не нужны.' },
      { title: 'Номера столов или заказов', text: 'Покажите номера столов, если гости сидят в зале, или номера заказов из чека — для самовывоза.' },
      { title: 'Голосовое объявление', text: 'Табло может объявить готовый заказ голосом: «Заказ номер 12 готов».' },
    ],
    steps: [
      { title: 'Подключите приложение', text: 'Нажмите «Подключить» — это бесплатно. В боковом меню появится раздел «Табло заказов», а табло получит свою ссылку.' },
      { title: 'Выберите, что показывать', text: 'Номера столов или номера заказов — переключается в кабинете приложения в любой момент.' },
      { title: 'Откройте ссылку на мониторе', text: 'Наберите короткий адрес в браузере ТВ или монитора в зале и разверните страницу на весь экран.' },
      { title: 'Включите звук', text: 'Чтобы табло объявляло готовые заказы, нажмите на значок динамика на экране табло.' },
      { title: 'Работайте как обычно', text: 'Официант и кухня ничего не делают дополнительно: табло следит за статусами заказов само.' },
    ],
    connected: 'Табло заказов подключено',
    disconnected: 'Табло заказов отключено',
    offTitle: 'Отключить табло заказов?',
    offText: 'Экран в зале перестанет показывать заказы. Ссылка и настройки сохранятся — приложение можно подключить снова.',
  },
  atlas: {
    name: 'Atlas',
    category: 'Доставка еды',
    developer: 'Atlas',
    about: [
      '**Atlas** — сервис доставки еды. После подключения ваше кафе в приложении Atlas работает прямо из EDU POS: меню и наличие блюд берутся из вашего меню, а заказы доставки приходят сюда и уходят на вашу кухню.',
      'Подключение в EDU POS — **бесплатно**. Условия работы с Atlas — по вашему договору с сервисом.',
    ],
    features: [
      { title: 'Меню ведётся в одном месте', text: 'Блюда, цены, порции, модификаторы и фото транслируются из EDU POS в Atlas. Изменили цену или добавили блюдо — в Atlas оно обновится само.' },
      { title: 'Остатки и стоп-лист', text: 'Блюдо поставили на стоп или оно закончилось на складе — в Atlas оно сразу показывается как недоступное. Вернулось в продажу — снова доступно.' },
      { title: 'Заказы приходят в EDU POS', text: 'Менеджер видит новый заказ доставки, принимает его и указывает время приготовления — или отказывает с причиной. Можно включить автоприём.' },
      { title: 'Обычная кухня', text: 'Принятый заказ уходит на кухню и в бар как обычный заказ доставки, с пометкой «Atlas». Поварам ничего нового осваивать не нужно.' },
      { title: 'Курьер Atlas', text: 'Кухня отметила заказ готовым — Atlas узнаёт об этом и вызывает курьера. Имя, телефон и статус курьера видны в заказе.' },
      { title: 'Аналитика', text: 'Выручка, средний чек, время приёма и приготовления, доставка и самовывоз, популярные блюда, часы пик и причины отмен.' },
    ],
    steps: [
      { title: 'Получите ключ в Atlas', text: 'В кабинете кафе Atlas откройте «Настройки» → «EDU POS» и нажмите «Создать ключ». Ключ показывается один раз — скопируйте его.' },
      { title: 'Подключите приложение', text: 'Нажмите «Подключить» и вставьте ключ. Меню из EDU POS сразу отправится в Atlas и заменит меню, которое было там раньше.' },
      { title: 'Проверьте меню', text: 'На вкладке «Меню» видно, сколько блюд ушло в Atlas и когда. Дальше меню и наличие блюд обновляются сами.' },
      { title: 'Принимайте заказы', text: 'Новые заказы появляются на вкладке «Заказы» со звуком. Примите заказ — он уйдёт на кухню.' },
      { title: 'Отдавайте заказ', text: 'Когда кухня отметит заказ готовым, Atlas вызовет курьера. Самовывоз отметьте кнопкой «Выдан клиенту».' },
      { title: 'Смотрите аналитику', text: 'Вкладка «Аналитика» показывает продажи через Atlas за день, неделю и месяц.' },
    ],
    connected: 'Atlas подключён',
    disconnected: 'Atlas отключён',
    offTitle: 'Отключить Atlas?',
    offText: 'Меню перестанет обновляться в Atlas, новые заказы доставки перестанут приходить в EDU POS. Меню в Atlas останется таким, каким было в момент отключения, — дальше его ведут в кабинете кафе Atlas. История заказов и аналитика сохранятся.',
  },
  ordo: {
    name: 'ordo +',
    category: 'Лояльность',
    about: [
      '**ordo +** — приложение для ваших гостей. В телефоне у гостя одна карта с QR-кодом: он показывает её при оплате, копит бонусы и оплачивает ими часть следующих чеков.',
      'Клиенты, группы, проценты и отчёты ведутся в EDU POS, в разделе «Маркетинг». Подключение — **бесплатно**.',
    ],
    features: [
      { title: 'Карта всегда с собой', text: 'Гость входит через Google или Apple и сразу получает карту. Пластик и анкеты не нужны, но свои карты заведения тоже работают.' },
      { title: 'Бонусы или скидка — решаете вы', text: 'В группе клиентов задаётся процент: бонусами с чека или скидкой сразу. Гость с большими покупками сам переходит в группу выше.' },
      { title: 'Оплата без лишних действий', text: 'Кассир сканирует код, видит имя гостя и его бонусы и списывает нужную сумму. Начисление и списание попадают в чек.' },
      { title: 'Возврат ничего не ломает', text: 'Если блюдо вернули, начисленные за него бонусы снимаются, а потраченные возвращаются гостю.' },
      { title: 'Клиенты и отчёты', text: 'Список гостей с суммой покупок и бонусами, отчёт по каждому: выручка, прибыль, средний чек, любимые блюда и способы оплаты.' },
      { title: 'Исключения', text: 'Категории и блюда, которые не участвуют в программе: бонусы за них не начисляются и ими нельзя расплатиться.' },
    ],
    steps: [
      { title: 'Подключите приложение', text: 'Нажмите «Подключить». Заведение появится в ordo + в списке и на карте, а в «Маркетинге» откроются новые разделы.' },
      { title: 'Проверьте страницу заведения', text: 'В кабинете ordo + вкладка «Дизайн» показывает её такой, какой увидит гость. Там же задаются меню, адрес, точка на карте и контакты.' },
      { title: 'Задайте процент', text: '«Маркетинг» → «Группы клиентов». Сначала там одна группа «Гости» с 5% бонусами: измените процент или добавьте свои группы.' },
      { title: 'Настройте программу', text: '«Маркетинг» → «Программы лояльности»: какую часть чека можно оплатить бонусами, приветственный бонус и переход между группами.' },
      { title: 'Принимайте карту на кассе', text: 'На экране оплаты нажмите «Клиент» и отсканируйте код гостя сканером или камерой. Можно ввести номер карты или найти гостя по имени и телефону.' },
      { title: 'Смотрите результат', text: '«Маркетинг» → «Клиенты»: кто приходит чаще, кто давно не был и сколько бонусов на руках.' },
    ],
    video: { src: '/videos/ordo-plus.mp4', poster: '/videos/ordo-plus.jpg' },
    connected: 'ordo + подключён',
    disconnected: 'ordo + отключён',
    offTitle: 'Отключить ordo +?',
    offText: 'Заведение исчезнет из приложения гостей, карту нельзя будет применить на кассе, а разделы о клиентах — открыть в «Маркетинге». Клиенты, их бонусы и настройки сохранятся: после подключения всё будет на месте.',
  },
  ai: {
    name: 'EDU AI',
    category: 'Помощник',
    guide: [
      { title: 'Чтобы начать работу в чате с EDU AI:', steps: [
        'В боковом меню админки нажмите **EDU AI**.',
        'Напишите запрос обычными словами, например: «Что принесло больше всего выручки за прошлую неделю?».',
        'Нажмите **↑** или клавишу Enter.',
      ] },
      { title: 'Чтобы перенести меню с фото, нажмите **Меню с фото**:', steps: [
        'Выберите до 6 чётких фото, PDF или таблицу Excel. EDU AI прочитает каждую страницу, разделы меню станут категориями.',
        'Проверьте названия и цены. То, что прочитано неуверенно или без цены, отмечено — включите «Только то, что нужно проверить».',
        'Для новой категории выберите, где её готовят, или добавьте раздел в уже существующую.',
        'Нажмите **Подтвердить**. Следом EDU AI предложит составить техкарты и описания.',
      ] },
      { title: 'Чтобы изменить сразу много позиций:', steps: [
        'Напишите правило: «Подними цены на напитки на 10% и округли до 5 сом», «Убери супы в стоп-лист», «Напиши описания для блюд».',
        'Снимите отметку с того, что менять не нужно, и нажмите **Подтвердить**.',
      ] },
      { title: 'Чтобы добавить поставку по фото, нажмите **Распознать накладную**:', steps: [
        'Выберите чёткое фото или PDF накладной — EDU AI начнёт распознавание. Не закрывайте страницу, пока оно не завершится.',
        'Проверьте поставщика, номер, дату и суммы. Позиции, которые EDU AI не нашёл на складе, сопоставьте с товарами вручную.',
        'Нажмите **Сохранить черновик поставки**.',
        'Откройте черновик по ссылке и проведите поставку в разделе «Склад» → «Поставки».',
      ] },
      { title: 'Чтобы добавить блюдо или изменить техкарту:', steps: [
        'Нажмите **Добавить блюдо** или напишите, что изменить: «Добавь в техкарту Пиццы Пепперони 50 г пепперони».',
        'Если EDU AI задаст уточняющий вопрос, ответьте или выберите готовый вариант.',
        'Проверьте превью: состав, нормы, цену и себестоимость можно исправить прямо в нём.',
        'Нажмите **Подтвердить** — изменение сохранится, а в чате появится ссылка на карточку.',
      ] },
      { title: 'Чтобы следить за лимитом и оплатой:', steps: [
        'Нажмите на процент использования в правом верхнем углу раздела **EDU AI**.',
        'Когда пробный период закончится, владелец нажимает **Получить счёт** и оплачивает его в «Настройки» → «Оплата подписки».',
      ] },
    ],
    about: [
      '**EDU AI** — помощник в админке EDU POS. Напишите обычными словами, что нужно сделать: добавить блюдо, изменить техкарту, принять накладную или показать отчёт. Он найдёт нужные карточки в вашем заведении и подготовит изменение.',
      'Ничего не меняется без вас: сначала вы видите **превью**, можете его поправить и только потом нажимаете «Подтвердить».',
    ],
    features: [
      { title: 'Меню с фото за минуту', text: 'Сфотографируйте бумажное меню или приложите PDF либо Excel. Блюда, размеры, цены и описания заполнятся сами, а разделы меню станут категориями. Блюда, которые уже есть, не задвоятся — для них EDU AI предложит только новую цену.' },
      { title: 'Много изменений за один раз', text: 'Цены на проценты с округлением, описания, стоп-лист, перенос в другую категорию — у десятков позиций сразу. EDU AI составит техкарты для блюд, у которых их нет, и заменит ингредиент во всех техкартах, а операции из банковской выписки занесёт в финансы.' },
      { title: 'Подсказывает сам', text: 'На главной видно, на что обратить внимание: выручка ниже обычной, заканчивается сырьё, высокий фудкост, блюда без техкарт. Просьбу «Запомни: …» помощник учитывает в каждом новом диалоге.' },
      { title: 'Блюдо и техкарта одним сообщением', text: 'Создаёт блюдо, товар, ингредиент, фасовку и полуфабрикат, меняет состав техкарты. Если данных не хватает — задаёт конкретный вопрос, а не угадывает. Себестоимость и фудкост считает EDU POS.' },
      { title: 'Накладная по фото', text: 'Привезли товар? Сфотографируйте накладную. EDU AI распознаёт фото или PDF накладной, сопоставляет позиции с товарами склада, сверяет суммы и предупреждает о дубле. Спорные поля отмечает для проверки. Результат — черновик поставки, который проводите вы.' },
      { title: 'Отчёт по одному вопросу', text: 'Какие блюда принесли больше всего выручки? У каких фудкост выше 30%? Просто спросите. EDU AI отвечает на вопросы о выручке, продажах блюд, остатках, поставках и фудкосте. Цифры берутся из штатных отчётов EDU POS, под каждой таблицей — период и ссылка на экран отчёта.' },
      { title: 'Только в пределах ваших прав', text: 'Помощник видит и меняет только то, что разрешено сотруднику в EDU POS, и только в вашем заведении. Диалоги видит только их автор.' },
      { title: 'Понятная оплата', text: 'Лимит показан в процентах: простой вопрос расходует меньше, большой отчёт или накладная — больше. Сколько израсходовано и когда лимит обновится, видно в разделе «Использование и оплата».' },
    ],
    steps: [
      { title: 'Подключите приложение', text: 'Нажмите «Подключить». В боковом меню появится раздел «EDU AI», начнётся пробный период.' },
      { title: 'Напишите запрос', text: 'Например: «Добавь в техкарту Пиццы Пепперони 50 г пепперони» или «Что принесло больше всего выручки за прошлую неделю?».' },
      { title: 'Ответьте на уточнения', text: 'Если помощнику не хватает данных — блюда, количества или единицы, — он спросит и предложит варианты кнопками.' },
      { title: 'Проверьте превью', text: 'Изменённые строки отмечены. Нормы и цены, которые предложил помощник, помечены «проверьте» — их можно исправить прямо в превью.' },
      { title: 'Подтвердите', text: 'После «Подтвердить» изменение сохраняется, а в чате появляется ссылка на карточку или документ.' },
      { title: 'Следите за лимитом', text: 'Когда пробный лимит закончится, владелец получает счёт в разделе «Использование и оплата».' },
    ],
    connected: 'EDU AI подключён',
    disconnected: 'EDU AI отключён',
    offTitle: 'Отключить EDU AI?',
    offText: 'Раздел «EDU AI» исчезнет из бокового меню. История диалогов и всё, что уже сохранено в меню и на складе, останется. Оплаченный период не сгорает: при повторном подключении он продолжится.',
  },
};

/** «**важное**» → жирный текст. */
function rich(text: string): ReactNode[] {
  return text.split('**').map((part, index) => (index % 2 === 1 ? <b key={index}>{part}</b> : part));
}

function Spark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden>
      <path d="M12 3c.6 4.6 4.4 8.4 9 9-4.6.6-8.4 4.4-9 9-.6-4.6-4.4-8.4-9-9 4.6-.6 8.4-4.4 9-9Z" />
    </svg>
  );
}

/** Общий вид страницы приложения: слева значок и кнопки, справа вкладки «О приложении» и «Инструкция» и рисунок. */
export function AppInfoFrame({ app, story, side, art, compare, onBack, children }: {
  app: AppKey;
  story: AppStory;
  /** Под значком: кнопки, цена и сведения. */
  side: ReactNode;
  art: ReactNode;
  /** Между вступлением и возможностями. */
  compare?: ReactNode;
  onBack: () => void;
  children?: ReactNode;
}) {
  const t = useT();
  const [tab, setTab] = useState<'about' | 'guide'>('about');
  return (
    <div className="app-info">
      <WorkspaceHeaderTitle>
        <div className="app-info-head">
          <button type="button" aria-label={t('Назад ко всем приложениям')} title={t('Все приложения')} onClick={onBack}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m15 5-7 7 7 7" />
            </svg>
          </button>
          <h1>{t(story.name)}</h1>
        </div>
      </WorkspaceHeaderTitle>

      <aside className="app-info-side">
        <div className="app-info-icon"><AppIcon app={app} size={132} /></div>
        {side}
      </aside>

      <div className="app-info-main-col">
        {story.video && (
          <section className="app-info-card">
            <h2 className="app-info-card-title">{t('Как это выглядит')}</h2>
            <AppVideo {...story.video} title={t(story.name)} />
          </section>
        )}
        <section className="app-info-card">
          <div className="app-info-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'about'} onClick={() => setTab('about')}>{t('О приложении')}</button>
            <button type="button" role="tab" aria-selected={tab === 'guide'} onClick={() => setTab('guide')}>{t('Инструкция')}</button>
          </div>
          {tab === 'about' ? (
            <div className="app-info-text" role="tabpanel">
              {story.about.map((paragraph) => <p key={paragraph}>{rich(t(paragraph))}</p>)}
              {compare}
              {story.features.map((feature) => (
                <div key={feature.title}>
                  <h2><Spark />{t(feature.title)}</h2>
                  <p>{t(feature.text)}</p>
                </div>
              ))}
            </div>
          ) : story.guide ? (
            <div className="app-info-guide" role="tabpanel">
              {story.guide.map((group) => (
                <section key={group.title}>
                  <h2>{rich(t(group.title))}</h2>
                  <ol>{group.steps.map((step) => <li key={step}>{rich(t(step))}</li>)}</ol>
                </section>
              ))}
            </div>
          ) : (
            <ol className="app-info-steps" role="tabpanel">
              {story.steps?.map((step, index) => (
                <li key={step.title}>
                  <span aria-hidden>{index + 1}</span>
                  <div>
                    <h2>{t(step.title)}</h2>
                    <p>{t(step.text)}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        {!story.video && (
          <section className="app-info-card">
            <h2 className="app-info-card-title">{t('Как это выглядит')}</h2>
            <div className={`app-info-shot app-info-shot--${app}`}>{art}</div>
          </section>
        )}
      </div>
      {children}
    </div>
  );
}

/**
 * Страница приложения, как в каталоге Poster: значок, кнопка «Открыть» или «Подключить», цена,
 * вкладки «О приложении» и «Инструкция» и рисунок с экраном гостя.
 * Приложения по умолчанию не подключены: их подключает и отключает владелец.
 */
export function AppInfoPage({ app, onBack, onOpen }: {
  app: ConnectedAppKey;
  onBack: () => void;
  /** Открыть кабинет приложения; justConnected — сразу после подключения. */
  onOpen: (app: AppKey, justConnected?: boolean) => void;
}) {
  const t = useT();
  const copy = COPY[app];
  const menuEditable = useQrEditable();
  const notify = useQrNotify();
  const onlineStatus = useOnlineMenuStatus(app === 'online');
  const qrStatus = useQrMenuStatus(app === 'qr');
  const queueStatus = useQueueDisplayStatus(app === 'queue');
  const atlasStatus = useAtlasStatus(app === 'atlas');
  const ordoStatus = useOrdoStatus(app === 'ordo');
  const aiStatus = useAiStatus(app === 'ai');
  const ai = useAiAppMutations();
  const online = useOnlineMenuMutations();
  const qr = useQrMenuMutations();
  const queue = useQueueDisplayMutations();
  const atlas = useAtlasMutations();
  const ordo = useOrdoMutations();
  const status = app === 'qr' ? qrStatus : app === 'online' ? onlineStatus : app === 'queue' ? queueStatus : app === 'ai' ? aiStatus : app === 'ordo' ? ordoStatus : atlasStatus;
  const { connect, disconnect } = app === 'qr' ? qr : app === 'online' ? online : app === 'ai' ? ai : app === 'ordo' ? ordo : queue;
  const [confirmOff, setConfirmOff] = useState(false);
  // Atlas подключается ключом кафе из его кабинета.
  const [keyOpen, setKeyOpen] = useState(false);
  const [key, setKey] = useState('');
  // Ошибка ключа остаётся в окне: по всплывающему сообщению её не успеть прочитать.
  const [keyError, setKeyError] = useState<string | null>(null);
  const connecting = app === 'atlas' ? atlas.connect.isPending : connect.isPending;
  const disconnecting = app === 'atlas' ? atlas.disconnect.isPending : disconnect.isPending;

  // EDU AI — платное приложение: его подключает и отключает владелец.
  const editable = app === 'ai' ? !!aiStatus.data?.canManage && aiStatus.data.enabled : menuEditable;
  const connected = !!status.data?.connected;
  const pending = status.isPending;
  const onlineLink = app === 'online' && connected ? onlineMenuLink(onlineStatus.data?.slug) : null;
  const queueLink = app === 'queue' && connected ? queueDisplayLink(queueStatus.data?.code) : null;
  const link = onlineLink ? { href: `${onlineLink}?preview=1`, text: onlineLink } : queueLink ? { href: queueLink, text: queueLink } : null;

  function connectApp() {
    if (app === 'atlas') {
      setKeyError(null);
      setKeyOpen(true);
      return;
    }
    connect.mutate(undefined, {
      onSuccess: () => {
        notify.success(t(copy.connected));
        onOpen(app, true);
      },
      onError: notify.error,
    });
  }

  function connectAtlas() {
    setKeyError(null);
    atlas.connect.mutate(key.trim(), {
      onSuccess: () => {
        setKeyOpen(false);
        setKey('');
        notify.success(t(copy.connected));
        onOpen(app, true);
      },
      onError: (error) => setKeyError(apiError(error)),
    });
  }

  function disconnectApp() {
    const done = {
      onSuccess: () => {
        setConfirmOff(false);
        notify.success(t(copy.disconnected));
      },
      onError: notify.error,
    };
    if (app === 'atlas') atlas.disconnect.mutate(undefined, done);
    else disconnect.mutate(undefined, done);
  }

  return (
    <AppInfoFrame app={app} story={copy} onBack={onBack}
      art={app === 'qr' ? <QrMenuArt /> : app === 'online' ? <OnlineMenuArt /> : app === 'queue' ? <QueueBoardArt /> : app === 'ai' ? <AiArt /> : app === 'ordo' ? <OrdoArt /> : <AtlasArt />}
      side={<>
        {connected ? (
          <button type="button" className="btn-primary btn-md app-info-main" onClick={() => onOpen(app)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
            </svg>
            {t('Открыть')}
          </button>
        ) : (
          <button type="button" className="btn-primary btn-md app-info-main" disabled={pending || !editable || connecting} onClick={connectApp}>
            {t(connecting ? 'Подключаем…' : 'Подключить')}
          </button>
        )}
        {connected && editable && (
          <button type="button" className="app-info-off" onClick={() => setConfirmOff(true)}>{t('Отключить')}</button>
        )}
        {!connected && !pending && !editable && (
          <p className="app-info-note">{t(app !== 'ai' ? 'Подключить приложение может сотрудник с правом изменять раздел «Меню».'
            : aiStatus.data && !aiStatus.data.enabled ? 'Приложение скоро станет доступно.' : 'Подключить приложение может владелец заведения.')}</p>
        )}

{app === 'ai' && aiStatus.data && !aiStatus.data.free ? (
          <>
            {(aiStatus.data.plans ?? [{ plan: 'basic', name: 'Базовый', price: aiStatus.data.price, times: 1 }]).map((plan) => (
              <p key={plan.plan} className="app-info-price">«{t(plan.name)}» — {aiNumber(plan.price)} {t('сом')}/{t('мес.')}{plan.plan === 'pro' && plan.times ? `, ×${aiNumber(plan.times, 1)} ${t('к лимиту «Базового»')}` : ''}</p>
            ))}
            <p className="app-info-price-note">
              {t('Пробный период')}: {aiStatus.data.trialDays} {t('дней')} — {t('бесплатно, один раз для заведения')}.
            </p>
          </>
        ) : <p className="app-info-price">{t('Бесплатно')}</p>}
        <dl className="app-info-meta">
          <dt>{t('Категория')}</dt>
          <dd>{t(copy.category)}</dd>
          <dt>{t('Разработчик')}</dt>
          <dd>{copy.developer ?? 'EDU POS'}</dd>
          {app === 'atlas' && connected && atlasStatus.data?.restaurant && (
            <>
              <dt>{t('Кафе в Atlas')}</dt>
              <dd>{atlasStatus.data.restaurant.name}</dd>
            </>
          )}
          {link && (
            <>
              <dt>{t('Ссылка')}</dt>
              <dd><a href={link.href} target="_blank" rel="noopener noreferrer">{link.text.replace(/^https?:\/\//, '')}</a></dd>
            </>
          )}
        </dl>
      </>}>

      {confirmOff && (
        <Modal
          kind="dialog"
          open
          onClose={() => setConfirmOff(false)}
          title={t(copy.offTitle)}
          manageFocus
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary btn-md" onClick={() => setConfirmOff(false)}>{t('Отмена')}</button>
              <button type="button" className="btn-danger btn-md" disabled={disconnecting} onClick={disconnectApp}>
                {t(disconnecting ? 'Отключаем…' : 'Отключить')}
              </button>
            </div>
          }
        >
          <p className="text-sm leading-6 text-text-secondary">
            {t(copy.offText)}
          </p>
        </Modal>
      )}

      {keyOpen && (
        <Modal
          kind="sheet"
          open
          onClose={() => setKeyOpen(false)}
          title={t('Подключить Atlas')}
          manageFocus
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary btn-md" onClick={() => setKeyOpen(false)}>{t('Отмена')}</button>
              <button type="submit" form="atlas-connect" className="btn-primary btn-md" disabled={key.trim().length < 20 || connecting}>
                {t(connecting ? 'Подключаем…' : 'Подключить')}
              </button>
            </div>
          }
        >
          <form id="atlas-connect" className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (key.trim().length >= 20 && !connecting) connectAtlas(); }}>
            <p className="text-sm leading-6 text-text-secondary">
              {t('В кабинете кафе Atlas откройте «Настройки» → «EDU POS», нажмите «Создать ключ» и вставьте его сюда.')}
            </p>
            <label className="block text-sm font-medium" htmlFor="atlas-key">{t('Ключ кафе Atlas')}</label>
            <input
              id="atlas-key" className="input font-mono" value={key}
              onChange={(event) => { setKey(event.target.value); setKeyError(null); }}
              placeholder="atlaspos_…" autoComplete="off" spellCheck={false} autoFocus
              aria-invalid={keyError ? true : undefined} aria-describedby={keyError ? 'atlas-key-error' : undefined}
            />
            {keyError && <p id="atlas-key-error" role="alert" className="text-sm leading-6 text-danger">{keyError}</p>}
            <p className="text-sm leading-6 text-text-muted">
              {t('Меню из EDU POS сразу отправится в Atlas и заменит меню, которое там было. Пока приложение подключено, меню в Atlas меняется только через EDU POS.')}
            </p>
          </form>
        </Modal>
      )}
    </AppInfoFrame>
  );
}
