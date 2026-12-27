// Port of PWA features/admin/pages/apps/AppInfoPage.tsx (+ the `.app-info` rules of apps.css). The back button and the
// app's name go into the admin header, as in the PWA (WorkspaceHeaderTitle).
import React, { useState } from 'react';
import { BackHandler, Linking, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { BottomSheet } from '@/components/BottomSheet';
import { FastPressable } from '@/components/FastPressable';
import { ScrollView, View } from '@/components/themed';
import { Text, TextInput } from '@/components/typography';
import { Button } from '@/components/ui';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, ThemeScope, useThemeColor } from '@/theme';
import {
  onlineMenuLink, useOnlineMenuMutations, useOnlineMenuStatus, useQrMenuMutations, useQrMenuStatus, type AppKey,
} from '@/services/api/qrMenu';
import { aiNumber, useAiAppMutations, useAiAppStatus, useAtlasLinkMutations, useAtlasLinkStatus } from '@/services/api/appLinks';
import { useOrdoMutations, useOrdoStatus } from '@/services/api/ordo';
import { queueDisplayLink, useQueueDisplayMutations, useQueueDisplayStatus } from '@/services/api/queueDisplay';
import { useQrEditable, useQrNotify } from '../qr/useQrSettingsDraft';
import { WorkspaceHeaderTitle } from '../WorkspaceHeader';
import { AiArt, AppIcon, AtlasArt, OnlineMenuArt, OrdoArt, QrMenuArt, QueueBoardArt } from './AppArt';

/** Что рассказано о приложении на его странице. */
export interface AppStory {
  name: string;
  /** Абзацы вступления; **так** выделяется главное. */
  about: string[];
  features: { title: string; text: string }[];
  steps?: { title: string; text: string }[];
  /** Инструкция по сценариям (вместо общего списка шагов). */
  guide?: { title: string; steps: string[] }[];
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

/** Приложения, которые подключают к заведению. Кассу для Windows не подключают, а ставят на компьютер — см. TillAppPage. */
export type ConnectedAppKey = Exclude<AppKey, 'till'>;

export const APP_COPY: Record<ConnectedAppKey, AppCopy> = {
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

/** Цвет рисунка «Как это выглядит» — как у карточки в каталоге. */
const SHOT_COLORS: Record<AppKey, string> = { qr: '#5a22d6', online: '#ffcfae', queue: '#c9efd9', atlas: '#cfe2ff', ordo: '#e7e7ec', ai: '#dedcff', till: '#1f5ad0' };

/** «**важное**» → жирный текст. */
function rich(text: string): React.ReactNode[] {
  return text.split('**').map((part, index) => (index % 2 === 1 ? <Text key={index} style={styles.bold}>{part}</Text> : part));
}

function Spark() {
  const map = useThemeColor();
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={map(colors.textPrimary)} strokeWidth={1.9} strokeLinejoin="round">
      <Path d="M12 3c.6 4.6 4.4 8.4 9 9-4.6.6-8.4 4.4-9 9-.6-4.6-4.4-8.4-9-9 4.6-.6 8.4-4.4 9-9Z" />
    </Svg>
  );
}

/** Общий вид страницы приложения: слева значок и кнопки, справа вкладки «О приложении» и «Инструкция» и рисунок. */
export function AppInfoFrame({ app, story, side, art, compare, onBack, children }: {
  app: AppKey;
  story: AppStory;
  /** Под значком: кнопки, цена и сведения. */
  side: React.ReactNode;
  art: React.ReactNode;
  /** Между вступлением и возможностями. */
  compare?: React.ReactNode;
  /** Ко всем приложениям: кнопка «Назад» в шапке и системная «Назад» Android. */
  onBack: () => void;
  children?: React.ReactNode;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const [tab, setTab] = useState<'about' | 'guide'>('about');

  React.useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => subscription.remove();
  }, [onBack]);

  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.content, wide && styles.contentWide]} keyboardShouldPersistTaps="handled">
      <WorkspaceHeaderTitle title={t(story.name)} onBack={onBack} backLabel={t('Назад ко всем приложениям')} backHint={t('Все приложения')} />
      <View style={[styles.box, styles.side, wide && styles.sideWide]}>
        <View style={styles.icon}><View style={styles.iconShadow}><AppIcon app={app} size={132} /></View></View>
        {side}
      </View>

      <View style={[styles.mainCol, wide && styles.mainColWide]}>
        <View style={[styles.box, styles.card]}>
          <View style={styles.tabs} accessibilityRole="tablist">
            {(['about', 'guide'] as const).map((key) => (
              <FastPressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}
                style={[styles.tab, tab === key && styles.tabSelected]} onPress={() => setTab(key)}>
                <Text style={[styles.tabText, tab === key && styles.tabTextSelected]} translate>{key === 'about' ? 'О приложении' : 'Инструкция'}</Text>
              </FastPressable>
            ))}
          </View>
          {tab === 'about' ? (
            <View style={styles.text}>
              {story.about.map((paragraph) => <Text key={paragraph} style={styles.paragraph}>{rich(t(paragraph))}</Text>)}
              {compare}
              {story.features.map((feature) => (
                <View key={feature.title}>
                  <View style={styles.featureHead}>
                    <Spark />
                    <Text accessibilityRole="header" style={styles.featureTitle}>{t(feature.title)}</Text>
                  </View>
                  <Text style={styles.featureText}>{t(feature.text)}</Text>
                </View>
              ))}
            </View>
          ) : story.guide ? (
            <View style={styles.guide}>
              {story.guide.map((group) => (
                <View key={group.title}>
                  <Text accessibilityRole="header" style={styles.guideTitle}>{rich(t(group.title))}</Text>
                  <View style={styles.guideSteps}>
                    {group.steps.map((step, index) => (
                      <View key={step} style={styles.guideStep}>
                        <Text style={styles.guideNumber}>{`${index + 1}.`}</Text>
                        <Text style={styles.guideText}>{rich(t(step))}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.steps}>
              {story.steps?.map((step, index) => (
                <View key={step.title} style={styles.step}>
                  <View style={styles.stepNumber}><Text style={styles.stepNumberText}>{index + 1}</Text></View>
                  <View style={styles.stepText}>
                    <Text accessibilityRole="header" style={styles.stepTitle}>{t(step.title)}</Text>
                    <Text style={styles.stepBody}>{t(step.text)}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        <View style={[styles.box, styles.card]}>
          <Text accessibilityRole="header" style={styles.cardTitle} translate>Как это выглядит</Text>
          <ThemeScope mode="light">
            <View style={[styles.shot, { backgroundColor: SHOT_COLORS[app] },
              app === 'till' && [styles.shotTill, { padding: Math.max(18, Math.min(width * 0.05, 44)) }]]}>{art}</View>
          </ThemeScope>
        </View>
      </View>
      {children}
    </ScrollView>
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
  const map = useThemeColor();
  const copy = APP_COPY[app];
  const menuEditable = useQrEditable();
  const notify = useQrNotify();
  const onlineStatus = useOnlineMenuStatus(app === 'online');
  const qrStatus = useQrMenuStatus(app === 'qr');
  const queueStatus = useQueueDisplayStatus(app === 'queue');
  const atlasStatus = useAtlasLinkStatus(app === 'atlas');
  const ordoStatus = useOrdoStatus(app === 'ordo');
  const aiStatus = useAiAppStatus(app === 'ai');
  const ai = useAiAppMutations();
  const online = useOnlineMenuMutations();
  const qr = useQrMenuMutations();
  const queue = useQueueDisplayMutations();
  const atlas = useAtlasLinkMutations();
  const ordo = useOrdoMutations();
  const status = app === 'qr' ? qrStatus : app === 'online' ? onlineStatus : app === 'queue' ? queueStatus : app === 'ai' ? aiStatus
    : app === 'ordo' ? ordoStatus : atlasStatus;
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

  const aiData = app === 'ai' ? aiStatus.data : undefined;
  const side = (
    <>
      {connected ? (
        <FastPressable accessibilityRole="button" style={styles.mainButton} onPress={() => onOpen(app)}>
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={map(colors.white)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
          </Svg>
          <Text style={styles.mainButtonText} translate>Открыть</Text>
        </FastPressable>
      ) : (
        <Button title={connecting ? 'Подключаем…' : 'Подключить'} size="md" disabled={pending || !editable || connecting} onPress={connectApp}
          style={styles.mainButtonPlain} />
      )}
      {connected && editable ? (
        <FastPressable accessibilityRole="button" style={styles.off} onPress={() => setConfirmOff(true)}>
          <Text style={styles.offText} translate>Отключить</Text>
        </FastPressable>
      ) : null}
      {!connected && !pending && !editable ? (
        <Text style={styles.note} translate>
          {app !== 'ai' ? 'Подключить приложение может сотрудник с правом изменять раздел «Меню».'
            : aiData && !aiData.enabled ? 'Приложение скоро станет доступно.' : 'Подключить приложение может владелец заведения.'}
        </Text>
      ) : null}

      {aiData && !aiData.free ? (
        <>
          {(aiData.plans ?? [{ plan: 'basic' as const, name: 'Базовый', price: aiData.price, times: 1 }]).map((plan) => (
            <Text key={plan.plan} style={styles.price}>
              {`«${t(plan.name)}» — ${aiNumber(plan.price)} ${t('сом')}/${t('мес.')}${plan.plan === 'pro' && plan.times ? `, ×${aiNumber(plan.times, 1)} ${t('к лимиту «Базового»')}` : ''}`}
            </Text>
          ))}
          <Text style={styles.priceNote}>
            {`${t('Пробный период')}: ${aiData.trialDays} ${t('дней')} — ${t('бесплатно, один раз для заведения')}.`}
          </Text>
        </>
      ) : <Text style={styles.price} translate>Бесплатно</Text>}
      <View style={styles.meta}>
        <Text style={styles.metaTerm} translate>Категория</Text>
        <Text style={styles.metaValue} translate>{copy.category}</Text>
        <Text style={styles.metaTerm} translate>Разработчик</Text>
        <Text style={[styles.metaValue, !(app === 'atlas' && connected && atlasStatus.data?.restaurant) && !link && styles.metaLast]}>
          {copy.developer ?? 'EDU POS'}
        </Text>
        {app === 'atlas' && connected && atlasStatus.data?.restaurant ? (
          <>
            <Text style={styles.metaTerm} translate>Кафе в Atlas</Text>
            <Text style={[styles.metaValue, !link && styles.metaLast]}>{atlasStatus.data.restaurant.name}</Text>
          </>
        ) : null}
        {link ? (
          <>
            <Text style={styles.metaTerm} translate>Ссылка</Text>
            <Text accessibilityRole="link" style={[styles.metaValue, styles.metaLast, styles.metaLink]}
              onPress={() => { void Linking.openURL(link.href).catch(notify.error); }}>
              {link.text.replace(/^https?:\/\//, '')}
            </Text>
          </>
        ) : null}
      </View>
    </>
  );

  return (
    <AppInfoFrame app={app} story={copy} onBack={onBack} side={side}
      art={app === 'qr' ? <QrMenuArt shot /> : app === 'online' ? <OnlineMenuArt shot /> : app === 'queue' ? <QueueBoardArt shot />
        : app === 'ai' ? <AiArt /> : app === 'ordo' ? <OrdoArt shot /> : <AtlasArt shot />}>
      <BottomSheet modal={448} visible={confirmOff} onClose={() => setConfirmOff(false)} title={t(copy.offTitle)}>
        <Text style={styles.confirm} translate>{copy.offText}</Text>
        <View style={styles.buttons}>
          <Button title="Отмена" variant="secondary" size="md" onPress={() => setConfirmOff(false)} style={styles.button} />
          <Button title={disconnecting ? 'Отключаем…' : 'Отключить'} variant="danger" size="md" disabled={disconnecting} onPress={disconnectApp}
            style={styles.button} />
        </View>
      </BottomSheet>

      <BottomSheet modal={448} visible={keyOpen} onClose={() => setKeyOpen(false)} title={t('Подключить Atlas')}>
        <View style={styles.keyForm}>
          <Text style={styles.confirm} translate>В кабинете кафе Atlas откройте «Настройки» → «EDU POS», нажмите «Создать ключ» и вставьте его сюда.</Text>
          <Text style={styles.keyLabel} translate>Ключ кафе Atlas</Text>
          <TextInput
            accessibilityLabel="Ключ кафе Atlas"
            style={[styles.keyInput, keyError ? styles.keyInputInvalid : null]}
            value={key}
            onChangeText={(value) => { setKey(value); setKeyError(null); }}
            placeholder="atlaspos_…"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            onSubmitEditing={() => { if (key.trim().length >= 20 && !connecting) connectAtlas(); }}
          />
          {keyError ? <Text accessibilityRole="alert" style={styles.keyError}>{keyError}</Text> : null}
          <Text style={styles.keyHint} translate>
            Меню из EDU POS сразу отправится в Atlas и заменит меню, которое там было. Пока приложение подключено, меню в Atlas меняется только через EDU POS.
          </Text>
        </View>
        <View style={styles.buttons}>
          <Button title="Отмена" variant="secondary" size="md" onPress={() => setKeyOpen(false)} style={styles.button} />
          <Button title={connecting ? 'Подключаем…' : 'Подключить'} size="md" disabled={key.trim().length < 20 || connecting} onPress={connectAtlas}
            style={styles.button} />
        </View>
      </BottomSheet>
    </AppInfoFrame>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.card },
  content: { padding: 16, paddingBottom: 32, gap: 20 },
  contentWide: { flexDirection: 'row', alignItems: 'flex-start' },
  box: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card },
  side: { padding: 20 },
  sideWide: { width: 340 },
  icon: { alignItems: 'center', paddingTop: 4, paddingBottom: 20 },
  iconShadow: { borderRadius: 30, shadowColor: '#0f172a', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
  mainButton: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 8, backgroundColor: colors.primary },
  mainButtonText: { color: colors.white, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  mainButtonPlain: { height: 44 },
  off: { height: 44, marginTop: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(239, 68, 68, 0.45)', borderRadius: 12 },
  offText: { color: colors.danger, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  note: { marginTop: 10, color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  price: { marginTop: 22, color: colors.success, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  priceNote: { marginTop: 4, color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  meta: { marginTop: 18, paddingTop: 18, borderTopWidth: 1, borderTopColor: colors.border },
  metaTerm: { color: colors.textMuted, fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.48, textTransform: 'uppercase' },
  metaValue: { marginTop: 2, marginBottom: 16, color: colors.textPrimary, fontSize: 15, lineHeight: 22 },
  metaLast: { marginBottom: 0 },
  metaLink: { color: colors.primary },

  mainCol: { gap: 20 },
  mainColWide: { flex: 1, minWidth: 0 },
  card: { paddingTop: 8, paddingHorizontal: 24, paddingBottom: 24 },
  tabs: { flexDirection: 'row', gap: 22, marginHorizontal: -24, paddingHorizontal: 24, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { height: 48, justifyContent: 'center', marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabSelected: { borderBottomColor: colors.textPrimary },
  tabText: { color: colors.primary, fontSize: 16, lineHeight: 22 },
  tabTextSelected: { color: colors.textPrimary, fontWeight: '600' },
  text: { maxWidth: 860, paddingTop: 20 },
  paragraph: { marginBottom: 14, color: colors.textPrimary, fontSize: 15, lineHeight: 24 },
  bold: { fontWeight: '600' },
  featureHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 22, marginBottom: 6 },
  featureTitle: { flex: 1, color: colors.textPrimary, fontSize: 19, lineHeight: 26, fontWeight: '700' },
  featureText: { color: colors.textSecondary, fontSize: 15, lineHeight: 24 },
  steps: { maxWidth: 860, gap: 18, paddingTop: 22 },
  step: { flexDirection: 'row', gap: 14 },
  stepNumber: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 91, 255, 0.12)' },
  stepNumberText: { color: colors.primary, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  stepText: { flex: 1, minWidth: 0 },
  stepTitle: { color: colors.textPrimary, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  stepBody: { marginTop: 2, color: colors.textSecondary, fontSize: 15, lineHeight: 23 },
  guide: { maxWidth: 860, gap: 26, paddingTop: 20 },
  guideTitle: { color: colors.textPrimary, fontSize: 15, lineHeight: 24 },
  guideSteps: { gap: 4, marginTop: 10 },
  guideStep: { flexDirection: 'row' },
  guideNumber: { width: 38, paddingRight: 6, textAlign: 'right', color: colors.textSecondary, fontSize: 15, lineHeight: 24 },
  guideText: { flex: 1, minWidth: 0, paddingLeft: 2, color: colors.textSecondary, fontSize: 15, lineHeight: 24 },
  cardTitle: { paddingTop: 14, paddingBottom: 16, color: colors.textPrimary, fontSize: 19, lineHeight: 26, fontWeight: '700' },
  shot: { height: 380, maxWidth: 560, overflow: 'hidden', borderRadius: 16 },
  shotTill: { height: 'auto', maxWidth: 860 },

  confirm: { color: colors.textSecondary, fontSize: 14, lineHeight: 24 },
  buttons: { marginTop: 20, flexDirection: 'row', gap: 12 },
  button: { flex: 1 },
  keyForm: { gap: 12 },
  keyLabel: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  keyInput: { height: 40, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.white, paddingHorizontal: 10,
    paddingVertical: 0, fontSize: 14, color: colors.textPrimary, fontFamily: 'monospace' },
  keyInputInvalid: { borderColor: colors.danger },
  keyError: { color: colors.danger, fontSize: 14, lineHeight: 24 },
  keyHint: { color: colors.textMuted, fontSize: 14, lineHeight: 24 },
});
/** The side column for a page with buttons and facts of its own (TillAppPage). */
export const appInfoStyles = styles;
