# HR Portal — MVP

Monorepo: NestJS API, Next.js frontend и PostgreSQL. Реализованы users, вход по JWT,
четыре роли, справочники, отчётные периоды и проверка доступности БД. Кандидатов, вакансий и другой бизнес-логики нет.
TypeORM использует миграции; `synchronize` всегда `false`.

## Запуск с нуля

Нужны Docker Engine / Docker Desktop / OrbStack с Docker Compose v2 и свободные
порты 3000, 3001, 5432. Локальные Node.js и npm для Docker-запуска не нужны.

```sh
cp .env.example .env
docker compose up --build -d
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
```

Compose ждёт готовности PostgreSQL через `pg_isready`. API применяет миграции
перед запуском HTTP-сервера; при ошибке миграции сервер не запускается. Сид
выполняется отдельной командой. При повторном запуске достаточно `docker compose up`.
После изменений кода или публичного адреса API пересоберите образы с `--build`.

Откройте <http://localhost:3000/login>, войдите одним из аккаунтов ниже. После входа
страница `/` показывает имя, email, роль и состояние БД. «Выйти» возвращает на
`/login`. При неверных данных отображается ошибка, после 10 попыток за минуту —
сообщение об ограничении входа.

Остановка: `docker compose down`. Данные сохраняются в volume `pgdata`.
Для проверки запуска на **чистой БД** (удаляет локальные данные):

```sh
docker compose down -v
docker compose up --build -d
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
```

## Сид и локальные аккаунты

Значения ниже взяты из `.env.example` и предназначены только для локальной разработки.

| Роль        | Email                      | Пароль в примере             |
| ----------- | -------------------------- | ---------------------------- |
| admin       | `admin@example.test`       | `Admin-Dev-Only-2026!`       |
| hr          | `hr@example.test`          | `Hr-Dev-Only-2026!`          |
| manager     | `manager@example.test`     | `Manager-Dev-Only-2026!`     |
| interviewer | `interviewer@example.test` | `Interviewer-Dev-Only-2026!` |

Admin берётся из `ADMIN_EMAIL` и `ADMIN_PASSWORD`. Если они пусты, сид завершается
с понятной ошибкой до подключения к БД. Пароли демо-пользователей также обязательны
при сиде: `DEMO_HR_PASSWORD`, `DEMO_MANAGER_PASSWORD`, `DEMO_INTERVIEWER_PASSWORD`.
Пароли сида должны содержать 12–1024 символа; email admin должен быть валидным и
отличаться от демо-адресов. Email нормализуется через `trim().toLowerCase()` в сиде
и сервисе входа.

Сид работает транзакционно и повторяемо: создаёт отсутствующие аккаунты, а
существующие не меняет — пароли, роли и активность сохраняются. Изменение пароля
в `.env` не сбрасывает пароль уже созданного пользователя. С хоста сид запускается
командой `npm run seed`; в контейнере — командой выше.

## Аутентификация и роли

Пароли хешируются **Argon2id**: память 64 MiB, 3 прохода, parallelism 1, независимая
соль для каждого хеша. API-образ основан на `node:24-bookworm-slim` (Debian).
Хеширование и проверка выполняются библиотекой `argon2`, включая внутри Docker.

JWT подписывается HS256. `JWT_SECRET` обязателен, без дефолта, минимум 32 символа.
`JWT_TTL_SECONDS` — положительное целое, по умолчанию **28800 секунд (8 часов)**.
Пример секрета в `.env.example` предназначен только для локального запуска;
для общего окружения замените его случайным секретом, например:

```sh
openssl rand -hex 32
```

Глобальный `JwtAuthGuard` защищает все эндпоинты, кроме `POST /api/auth/login` и
`GET /api/health`. Он проверяет подпись, срок, issuer/audience токена, затем
загружает активного пользователя из БД. Удалённый или отключённый пользователь
получает 401. `RolesGuard` и `@Roles('admin')` используют текущую роль из БД;
недостаточная роль даёт 403. `/api/admin/ping` существует только для проверки guard.

На login действует лимит **10 запросов в минуту на IP**, включая успешные запросы;
11-й запрос получает 429. Используется стандартный in-memory storage Nest Throttler
для одного экземпляра API. При перезапуске счётчик сбрасывается. Заголовок
`X-Forwarded-For` не считается доверенным без отдельно настроенного proxy.
См. [документацию Nest Throttler](https://docs.nestjs.com/security/rate-limiting).

**Токен хранится только в памяти React**, без cookies и localStorage. Перезагрузка
страницы или новая вкладка разлогинивает; истечение срока возвращает на `/login`.
Этот вариант выбран для MVP, чтобы не сохранять токен в постоянном хранилище
браузера. При входе frontend получает пользователя через `/api/auth/me`.

**Logout не отзывает токен на сервере**: frontend удаляет его из памяти, а уже
выданный токен остаётся действителен до TTL. Даже при недоступном API локальный
выход завершается. Это осознанное решение для MVP; во второй итерации запланирована
схема с refresh-cookie и серверным управлением сессиями. Сейчас refresh-token нет.

Пароль и `password_hash` никогда не входят в API-ответы. Поля пользователя:
`id`, `name`, `email`, `role`, `is_active`, `created_at`, `updated_at`.

## Проверка curl

Вход admin (если вы изменили `.env`, подставьте свои значения):

```sh
curl -i http://localhost:3001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.test","password":"Admin-Dev-Only-2026!"}'
```

Ожидается HTTP 200 и `{ "accessToken": "...", "user": { ... } }`.
Скопируйте значение `accessToken` в переменную текущего терминала:

```sh
TOKEN='<accessToken из ответа login>'
curl -i http://localhost:3001/api/auth/me -H "Authorization: Bearer $TOKEN"
curl -i http://localhost:3001/api/admin/ping -H "Authorization: Bearer $TOKEN"
curl -i -X POST http://localhost:3001/api/auth/logout -H "Authorization: Bearer $TOKEN"
```

Все три запроса admin возвращают 200. `/auth/me` возвращает объект пользователя.
Logout возвращает `{"status":"ok"}`.

```sh
curl -i http://localhost:3001/api/auth/me
curl -i http://localhost:3001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.test","password":"incorrect-password"}'
```

Оба запроса возвращают 401. Затем войдите как interviewer:

```sh
curl -i http://localhost:3001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"interviewer@example.test","password":"Interviewer-Dev-Only-2026!"}'
```

Подставьте полученный токен в `TOKEN` и повторите `/api/admin/ping`: ожидается 403.

Health доступен без токена и каждый раз выполняет `SELECT 1`:

```sh
curl -i http://localhost:3001/api/health
docker compose stop postgres
curl -i http://localhost:3001/api/health
docker compose start --wait postgres
curl -i http://localhost:3001/api/health
```

Ожидается 200 `{"status":"ok","db":"ok"}`, затем
503 `{"status":"degraded","db":"error"}`, после восстановления снова 200.

## Переменные окружения

Корневой `.env` исключён из Git и Docker build context.

| Переменная                                                               | Назначение                                                                                        |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                           | Обязательное подключение с хоста: `postgresql://hr_portal:hr_portal_dev@localhost:5432/hr_portal` |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`                      | `hr_portal`, `hr_portal_dev`, `hr_portal` в примере; создание БД и подключение внутри Compose     |
| `PORT`                                                                   | Обязательный порт API, в примере 3001                                                             |
| `NEXT_PUBLIC_API_URL`                                                    | Обязательный origin для браузера, `http://localhost:3001`, без `/api`                             |
| `CORS_ORIGIN`                                                            | Дополнительный разрешённый origin; `http://localhost:3000` разрешён всегда                        |
| `JWT_SECRET`                                                             | Обязательный секрет длиной минимум 32 символа                                                     |
| `JWT_TTL_SECONDS`                                                        | Срок JWT в секундах, дефолт 28800                                                                 |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`                                          | Обязательны при сиде                                                                              |
| `DEMO_HR_PASSWORD`, `DEMO_MANAGER_PASSWORD`, `DEMO_INTERVIEWER_PASSWORD` | Обязательны при сиде                                                                              |

В Compose у API `DATABASE_URL` переопределён на `postgres:5432`. Миграции и сид
внутри API наследуют именно его. На хосте используется `localhost:5432` из `.env`.
Уже заданные переменные процесса имеют приоритет над `.env`.
При изменении учётных данных согласуйте `DATABASE_URL` и `POSTGRES_*`.
В этом минимальном Compose используйте URL-safe имя и пароль: URL собирается
напрямую из значений. Изменение `POSTGRES_*` не меняет существующие данные volume.

Frontend делает запросы только из браузера, к `${NEXT_PUBLIC_API_URL}/api/...`.
Серверных fetch на localhost контейнера нет. Публичный адрес передаётся как build
argument и в окружение web. После его изменения требуется пересборка, поскольку
[Next.js встраивает публичные переменные при сборке](https://nextjs.org/docs/app/guides/environment-variables).
Секрет JWT и пароли не передаются в web-сервис или его сборку.

## Локальная разработка и проверки

Нужны Node.js 24 LTS и npm. Не запускайте локальные API/web одновременно с их
контейнерами: порты совпадают.

```sh
cp .env.example .env
npm ci
docker compose up -d postgres
npm run migration:run
npm run seed
npm run dev
```

```sh
npm run build
npm run lint
npm run format:check
npm test
```

`npm run format` форматирует файлы. `lint` проверяет ESLint и типы приложений.
`test` компилирует API для корректной поддержки Nest-декораторов, затем запускает
Vitest. Для `npm test` нужен работающий Docker (в том числе OrbStack):
интеграционные тесты справочников через Testcontainers поднимают временные
PostgreSQL 17, применяют реальные миграции и после проверки удаляют контейнеры.
Основная БД приложения и `.env` тестами не используются. Первому запуску нужен
доступ к registry для образов PostgreSQL и служебного контейнера Testcontainers.
Auth-тесты используют изолированный репозиторий; тесты справочников — настоящую БД,
Nest, guards и HTTP-запросы. Проверяются CRUD, фильтры, soft-delete, роли, ограничения,
одновременные конфликты дат и циклов, сид и откат миграции.

Линтер можно запустить и в контейнере; полный `npm test` запускайте с хоста с доступом к Docker:

```sh
docker compose exec api npm run lint
```

Production-запуск вне Docker после сборки и миграций:
`npm run start -w @hr-portal/api` и `npm run start -w @hr-portal/web`.

## Миграции и схема

Общий источник Nest и CLI — `apps/api/src/database/data-source.ts`. Миграции ищутся
относительно него по `migrations/*{.ts,.js}`: исходники в dev, скомпилированный
`dist/database/data-source.js` в production. Автосинхронизация отключена.
При старте Compose миграции запускаются отдельной CLI-командой перед HTTP-сервером.

Миграция `CreateUsers1798116000000` создаёт enum `user_role` и таблицу `users`:
UUID id, name, уникальный нормализованный email, password_hash, role, is_active,
created_at, updated_at. CHECK требует `email = lower(btrim(email))`.
`updated_at` обновляется TypeORM при изменении сущности. Откат удаляет таблицу и enum.

Применить с хоста:

```sh
npm run migration:run
```

Применить внутри контейнера:

```sh
docker compose exec api npm run migration:run:prod --workspace=@hr-portal/api
```

Повторный запуск сообщает `No migrations are pending`. Генерация следующей
миграции после изменения сущностей:

```sh
npm run migration:generate -- src/database/migrations/DescribeChange
```

Путь считается от `apps/api`. Если изменений нет, TypeORM завершает генерацию
с кодом 1 и не создаёт пустую миграцию. Перед применением новых миграций внутри
Docker пересоберите образы.

## Справочники и отчётные периоды

UI: <http://localhost:3000/settings/dictionaries>, ссылка есть на главной странице
для admin/hr. Четыре вкладки содержат таблицу, поиск, фильтры, пагинацию, форму
создания/изменения и деактивацию. Для manager/interviewer отображается 403-заглушка.
API-чтение при этом разрешено любой авторизованной роли; POST/PATCH/DELETE — admin/hr.

| API                      | Данные и дополнительные фильтры                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| `/api/sources`           | Источники: code, name, sort_order, is_active                                             |
| `/api/reject-reasons`    | Причины: code, name, side, parent_id, sort_order, is_active; фильтры `side`, `parent_id` |
| `/api/tags`              | Теги: уникальное name, is_active                                                         |
| `/api/reporting-periods` | Периоды: code, name, type, start_date, end_date, is_active; фильтр `type`                |

У всех записей есть UUID id, created_at и updated_at. Все списки поддерживают
`search`, `is_active=true|false`, `page` (по умолчанию 1), `limit` (по умолчанию 20,
максимум 100) и возвращают строго `{items, total, page, limit}`. Без `is_active`
возвращаются и активные, и неактивные записи. Поиск нечувствителен к регистру,
работает по name и code (у тегов только name), символы `%`/`_` ищутся буквально.
Источники/причины сортируются по sort_order, теги — по name, периоды — по start_date;
UUID используется как дополнительный ключ для стабильной пагинации.

POST возвращает 201 и созданную запись. PATCH и DELETE возвращают 200 и запись.
DELETE **не удаляет строку**, а устанавливает `is_active=false`, в том числе у тегов.
Повторная деактивация допустима. Через PATCH можно восстановить `is_active=true`.
Деактивация причины не меняет дочерние записи. Родитель может быть неактивным.
`parent_id=null` в фильтре выбирает корневые причины, в PATCH — убирает родителя.

Правила и ошибки:

- code уникален внутри своего справочника, 2–64 символа, `^[a-z0-9][a-z0-9_-]*$`;
  uppercase-коды не нормализуются, а отклоняются с 400.
- name обрезается по краям, длина после trim — 1–255. У тегов name уникален;
  у других справочников уникален code. Уникальность тегов чувствительна к регистру.
- side: `company`, `candidate`, `any`; type: `custom_4week`, `month`, `quarter`, `year`.
- Даты: реальные календарные даты `YYYY-MM-DD`, `start_date < end_date`.
  Невалидные поля, UUID, даты и отсутствующий родитель дают 400, отсутствующая
  изменяемая запись — 404, дубль кода/названия — 409.
- Периоды используют границы **[start_date, end_date)**: конец не включён.
  Например, январь — `2026-01-01` → `2026-02-01`. Соседние периоды допустимы.
  Пересечения **одного типа**, включая неактивные периоды, дают 422 с сообщением.
  Разные типы могут пересекаться. Правило гарантируется exclusion constraint БД,
  в том числе при одновременных запросах.
- Причина не может ссылаться на себя или своего потомка. Циклы дают 400.
  Проверка всех предков и изменение выполняются в одной транзакции под общим
  advisory lock: одновременные A→B и B→A также не создадут цикл. Глубина не ограничена.

### Сид-значения справочников

Запускаются **только явной командой** `npm run seed` (хост) или
`docker compose exec api npm run seed:prod --workspace=@hr-portal/api` (Docker).
Сид не является частью startup API. Перезапуск контейнера не запускает его.
Используется `ON CONFLICT (code) DO NOTHING`: существующие записи, их названия,
даты, порядок и активность не перезаписываются. Изменённый пользователем code
становится другим ключом: при следующем сиде исходный код будет добавлен снова.

Источники:

| code     | name          |
| -------- | ------------- |
| hh       | HeadHunter    |
| avito    | Авито         |
| habr     | Хабр Карьера  |
| telegram | Telegram      |
| site     | Сайт компании |
| email    | Email         |
| manual   | Ручной ввод   |
| referral | Рекомендация  |
| agency   | Агентство     |
| other    | Другое        |

Причины отказов (все изначально без родителя):

| code                  | name                       | side      |
| --------------------- | -------------------------- | --------- |
| requirements_mismatch | Несоответствие требованиям | company   |
| test_failed           | Не прошёл тест/ИС          | company   |
| offer_declined        | Отказ от оффера            | candidate |
| no_show               | Неявка                     | candidate |
| no_response           | Нет ответа                 | candidate |
| changed_mind          | Передумал                  | candidate |
| other                 | Другое                     | any       |

Периоды: 11 интервалов `p1`–`p11` с названиями P1–P11 по 28 дней, начиная
с 01.01.2026. P1: `[2026-01-01, 2026-01-29)`, P11: `[2026-10-08, 2026-11-05)`.
Они не покрывают весь год. Дополнительно создаются 12 календарных месяцев
`month_2026_01`–`month_2026_12` и 4 квартала `quarter_2026_q1`–`quarter_2026_q4`.
Всего 27 периодов. Годовой период и теги автоматически не создаются.

Если отсутствующий сид-период пересекается с пользовательским периодом того же
типа, сид выдаёт понятную ошибку и откатывает **всю** транзакцию. Конфликт не
игнорируется; автоматический запуск API от такого конфликта не зависит.

### Примеры curl для справочников

Сначала получите токен admin или hr через login, как описано выше, и задайте `TOKEN`.

```sh
curl -sS 'http://localhost:3001/api/sources?search=hh&is_active=true&page=1&limit=20' \
  -H "Authorization: Bearer $TOKEN"

curl -i http://localhost:3001/api/sources \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"code":"example_source","name":"Новый источник","sort_order":10}'

SOURCE_ID='<id созданного источника>'
curl -i -X PATCH "http://localhost:3001/api/sources/$SOURCE_ID" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Изменённый источник"}'
curl -i -X DELETE "http://localhost:3001/api/sources/$SOURCE_ID" \
  -H "Authorization: Bearer $TOKEN"

curl -i http://localhost:3001/api/reject-reasons \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"code":"example_reason","name":"Пример причины","side":"company","parent_id":null}'
curl -sS 'http://localhost:3001/api/reject-reasons?side=company&parent_id=null' \
  -H "Authorization: Bearer $TOKEN"

curl -i http://localhost:3001/api/tags \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Пример тега"}'

curl -i http://localhost:3001/api/reporting-periods \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"code":"year_2026","name":"2026 год","type":"year","start_date":"2026-01-01","end_date":"2027-01-01"}'
curl -sS 'http://localhost:3001/api/reporting-periods?type=month&is_active=true' \
  -H "Authorization: Bearer $TOKEN"
```

Повторный POST с тем же code/name даёт 409. Новый месячный период внутри января
2026 с другим code даёт 422. Аналогичные POST/PATCH/DELETE с токеном interviewer
дают 403, GET — 200.

### Миграция, btree_gist и откат

`CreateDictionaries1798120000000` создаёт четыре таблицы, два enum, индексы и
exclusion constraint. UNIQUE уже создаёт индексы по code/name; дополнительных
дублирующих индексов нет. Отдельно индексируются reject_reasons(side) и
reporting_periods(type, start_date).

Миграция выполняет `CREATE EXTENSION IF NOT EXISTS btree_gist`. В текущем локальном
Compose пользователь из `POSTGRES_USER` создаётся стандартным образом PostgreSQL
как superuser и может установить расширение. Чистый запуск проверяется именно
под ним. При использовании отдельного непривилегированного пользователя БД
`btree_gist` — trusted extension: нужны CREATE-права на БД либо предварительная
установка расширения администратором. См. [документацию PostgreSQL](https://www.postgresql.org/docs/17/btree-gist.html).

Для отката **последней** миграции (удаляет данные справочников) остановите API,
чтобы не обслуживать запросы к отсутствующим таблицам:

```sh
docker compose stop api
docker compose run --rm --no-deps api npm run migration:revert:prod --workspace=@hr-portal/api
docker compose run --rm --no-deps api npm run migration:run:prod --workspace=@hr-portal/api
docker compose start api
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
```

Откат удаляет только таблицы справочников/периодов и их enum. `users` и общая
extension `btree_gist` сохраняются. С хоста доступны `npm run migration:revert` и
`npm run migration:run`. На чистой БД `docker compose down -v` →
`docker compose up --build` применяет обе миграции; сид затем запускается вручную.
