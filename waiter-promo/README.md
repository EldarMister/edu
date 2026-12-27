# Обучение официантов EDU POS

Ролик снят с настоящего приложения официанта (EDU POS 2.0.8, ветка `mobile`, коммит `8c440faa`): те же экраны собраны для браузера, сервер подменён выдуманным кафе. Код приложения не менялся.

Официанты (Айгерим, Нурлан, Бегимай), блюда, цены, столы, заказы, выручка и QR-код в кадре выдуманы.

## Что где лежит

- `film/plan.mjs`: главы, фразы диктора, заголовки. Всё утверждаемое сверено с кодом приложения и сервера.
- `film/time.mjs`: порядок съёмок и паузы. Время действий берётся из `voice/words.json`, поэтому съёмка сама подстраивается под голос.
- `film/scenes.mjs`: камера и подсветка по словам диктора; `film/film.js`: монтаж.
- `app/`: сборка приложения для браузера и выдуманный сервер (`backend.ts`).
- `shoot/`: съёмка по сценам; `shoot/data.mjs`: что было в кафе до каждой сцены.
- `sound/make.mjs`: музыка и звуки, написанные кодом; чужих записей нет.
- `voice/estimate.mjs`: расчётное время слов, пока голос не записан.

Движок картинки, съёмка кадров и рендер общие с роликами Atlas: `../atlas-promo`. Установка: `npm i` в `../atlas-promo`.

## Как собрать заново

`$S` — папка для промежуточных файлов (нужно около 3 ГБ), внутри неё `mobile` — копия ветки `mobile`.

```sh
cd waiter-promo
sh app/build.sh $S/mobile <папка с node_modules мобильного> $S/web $S/site
node voice/estimate.mjs            # пока нет голоса
node shoot/shoot.mjs $S 8110 order,cart --look   # пробные снимки без съёмки
sh shoot/all.sh $S                 # вся съёмка, 3 потока
sh film/render.sh $S tall 8300     # картинка; второй раз с wide
node sound/make.mjs $S/cues-waiter-promo-tall.json $S/waiter.wav 2.0   # последнее число: громкость, 2.0 даёт −16 LUFS
cd ../atlas-promo && sh lib/join.sh $S/waiter-tall.mp4 $S/waiter.wav ../waiter-promo/out/waiter-training-9x16.mp4
```

## Как добавить голос

1. Записать 51 фразу из `film/plan.mjs` (4 265 знаков) и положить `voice/<id>.mp3` и время слов в `voice/words.json`. Разбор ответа ElevenLabs: `../atlas-promo/driver/voice/save.mjs`.
2. Переснять `sh shoot/all.sh $S`: касания встанут под настоящие слова.
3. Рендер без подписей: `sh film/render.sh $S tall 8300 без-подписей` (и `wide`), потом звук и склейка, как выше.
