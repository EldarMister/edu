# Сервер ordo +

Отдельный сервис Railway для приложения гостей, как `tts` и `radio-livekit`. Отдаёт только `/api/loyalty/*`, `/api/health` и страницы
`/privacy.html`, `/terms.html`, `/delete.html`, `/support.html`. Код — `backend/src/ordo.main.ts`, база общая с EDU POS: бонусы списываются в той же
транзакции, что и оплата. Миграции применяет сервер EDU POS, этот сервер их не запускает.

| Где | Проект Railway | Ветка | Адрес |
| --- | --- | --- | --- |
| Тест | `edu-pos-dev` | `ordo` | домен Railway сервиса `ordo` |
| Рабочий | `edu pos asman` | `ordo-prod` | домен Railway сервиса `ordo` |

Сервер гостей и приложение правят в ветке `ordo`. Касса, маркетинг, схема базы и миграции остаются в `dev`; файлы `backend/src/loyalty`
вне папки `guest` общие с кассой: их меняют в `dev` и вливают `dev` в `ordo`, чтобы правила бонусов не разошлись.
**Выпуск на рабочий сервер — перевести `ordo-prod` на проверенный коммит `ordo`:** `git push origin <коммит>:ordo-prod`, без правок прямо в `ordo-prod`.
Если серверу нужна новая миграция, сначала её выпускают в `main`: базу обновляет только сервер EDU POS. Пока база отстаёт, сервер не запускается и пишет, какого столбца нет; прежняя версия продолжает работать:
в настройках сервиса включена проверка `/api/health`.

Настройки сервиса: репозиторий `EldarMister/edu`, корневая папка пустая, Dockerfile `infra/ordo-server/Dockerfile`, проверка `/api/health`,
пересборка при изменениях в `backend/**`, `frontend/public/ordo/**`, `infra/ordo-server/**`. Файл `railway.json` Railway для новых сервисов не принимает.

Локально: `npm run build && npm run start:ordo` в папке `backend`, порт 3010.

| Переменная | Значение |
| --- | --- |
| `DATABASE_URL` | `${{backend.DATABASE_URL}}?connection_limit=5` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | свои случайные строки, не те, что у EDU POS: ключ сотрудников этому серверу не нужен. Сменить — гостям придётся войти заново |
| `ORDO_APPLE_PRIVATE_KEY` | содержимое ключа «Sign in with Apple»; нужен только здесь |
| `ORDO_APNS_KEY_ID`, `ORDO_APNS_PRIVATE_KEY`, `ORDO_FIREBASE_SERVICE_ACCOUNT_BASE64` | ссылки на те же переменные `backend`: уведомления шлют оба сервера |
| `ORDO_REVIEW_LOGIN`, `ORDO_REVIEW_PASSWORD` | вход по паролю для проверяющих App Store и Google Play; пароль — случайный, от 16 знаков. Нет хотя бы одной или пароль короче — вход закрыт. Сервер только проверяет пароль, приложение показывает демо-данные |
