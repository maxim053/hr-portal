# HR Portal — MVP

Monorepo: NestJS API, Next.js frontend и PostgreSQL. Реализованы users, вход по JWT,
четыре роли, справочники, отчётные периоды, кандидаты, API вакансий/отделов/этапов
и проверка доступности БД. Добавлены applications, события воронки и комментарии.
Добавлены приём PDF/DOCX, CSV-импорты и HH mock/адаптер.
Доступны UI кандидатов, вакансий, воронки, аналитики, интеграций и справочников.
Реализованы обезличивание, экспорт ПДн и аудит. Merge и физическое удаление кандидатов не реализованы.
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

**Для MVP токен хранится в sessionStorage** текущей вкладки. Перезагрузка и прямой
переход по URL сохраняют сессию: frontend восстанавливает токен и проверяет его
через `/api/auth/me`. Истечение срока или HTTP 401 очищают токен и возвращают на
`/login`; HTTP 403 показывает недостаток прав без выхода из аккаунта.

**Logout не отзывает токен на сервере**: frontend очищает sessionStorage, а выданный
токен остаётся действителен до TTL. В production планируется httpOnly cookie с
refresh и серверным управлением сессиями. Сейчас refresh-token нет.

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
Всего 27 периодов. Сид справочников не добавляет годовой период и теги; сид демо-кандидатов ниже добавляет необходимые теги.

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

Для отката **последней** миграции (сейчас это integration_configs, integration_items и import_receipts) остановите API,
чтобы не обслуживать запросы к отсутствующим таблицам:

```sh
docker compose stop api
docker compose run --rm --no-deps api npm run migration:revert:prod --workspace=@hr-portal/api
docker compose run --rm --no-deps api npm run migration:run:prod --workspace=@hr-portal/api
docker compose start api
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
```

Каждый вызов откатывает одну миграцию. Чтобы откатить справочники после шагов 8+9,
нужно сначала откатить intake, applications, вакансии, кандидатов, затем повторить команду отката. Откат справочников
удаляет их таблицы и enum; `users` и общая extension `btree_gist` сохраняются. С хоста доступны `npm run migration:revert` и
`npm run migration:run`. На чистой БД `docker compose down -v` →
`docker compose up --build` применяет все миграции; сид затем запускается вручную.

## Кандидаты — шаг 4

Страницы: `/candidates` (список, поиск, фильтры, пагинация), `/candidates/new`
(создание), `/candidates/[id]` (карточка, редактирование, возможные дубли).
Ссылка «Кандидаты» находится на главной странице. Интервьюер видит заглушку «Нет доступа».

| Метод и путь                         | Результат                                          | Роли               |
| ------------------------------------ | -------------------------------------------------- | ------------------ |
| `GET /api/candidates`                | `{items,total,page,limit}`                         | admin, hr, manager |
| `GET /api/candidates/:id`            | Полная карточка, source, tags, possible_duplicates | admin, hr, manager |
| `POST /api/candidates`               | 201, созданная карточка и possible_duplicates      | admin, hr          |
| `PATCH /api/candidates/:id`          | 200, обновлённая карточка и possible_duplicates    | admin, hr          |
| `GET /api/candidates/:id/duplicates` | Массив возможных дублей                            | admin, hr, manager |

Interviewer получает 403 на все эти эндпоинты. Manager читает список и карточку,
но не создаёт и не изменяет кандидатов. **Ключ `salary_expectation` отсутствует
в JSON для manager**, в том числе в карточке и элементах списка; зарплата также
скрыта в интерфейсе. Дубли возвращаются только в сокращённом виде без зарплаты.
Физический DELETE и merge не реализованы. Обезличивание и экспорт ПДн описаны в разделе «152-ФЗ в MVP».

Фильтры списка: `search`, `source_id`, `tag_id`, `city`, `work_format`, `salary_min`,
`salary_max`, `page`, `limit`. По умолчанию page=1, limit=20, максимум 100.
Поиск использует ILIKE по full_name/email/phone, символы `%` и `_` ищутся буквально.
Телефонный поисковый запрос с пробелами/скобками/дефисами нормализуется.
Город — полное совпадение без учёта регистра. Фильтры комбинируются через AND.
Диапазон зарплаты включительный, неизвестная зарплата в такой диапазон не попадает.
Сортировка: created_at DESC, затем id ASC. Фильтр по одному тегу не обрезает
остальные теги в ответе.

### Поля, нормализация и дедупликация

`full_name` обязателен, после trim — 1–255 символов. Email необязателен; если задан,
проверяется формат, затем применяется trim + toLowerCase. В телефоне остаются
только `+` и цифры, требуется минимум 5 цифр и не более 64 символов после
нормализации. Это не преобразование к E.164: `+7...` и `7...` остаются разными.
`skills` — массив строк; строки обрезаются по краям, пустые удаляются.
Зарплата — целое от 0 до 2147483647 или null. Формат работы: office/remote/hybrid.
Ссылки на резюме/портфолио допускают только http/https.

`source_id` и все `tag_ids` должны существовать, иначе 400. Неактивные элементы
справочников также допустимы. Теги передаются массивом UUID: при PATCH этот массив
**полностью заменяет** связи; `[]` очищает теги, отсутствие `tag_ids` сохраняет их.
Для очистки nullable-поля передайте null, для навыков — `[]`. Отсутствующие поля
PATCH не изменяет. Некорректные данные дают 400, отсутствующий кандидат — 404.

Email намеренно **не уникален**. Создание/изменение не блокируется при совпадении
нормализованного email **или** телефона. Ответ содержит:

```json
{
  "possible_duplicates": [
    {
      "id": "uuid",
      "full_name": "Имя другого кандидата",
      "email": "demo@example.test",
      "phone": null,
      "matched_by": "email"
    }
  ]
}
```

Сама запись исключается; null-контакты не считаются совпадениями, частичные
совпадения не используются. Один кандидат возвращается один раз. Если совпали
и email, и phone, `matched_by` имеет приоритет `email`; иначе — `phone`.
В карточке дубли отображаются ссылками с признаком совпадения. Merge отсутствует.

Поля ПДн сохраняются как введены: `consent_pd` (дефолт false), `consent_pd_at`,
`consent_source`, `pd_retention_until`. Дата согласия в форме вводится в местном
времени, передаётся как ISO timestamp; срок хранения — календарная дата.
Установка флага не подставляет дату автоматически. `is_anonymized` и `anonymized_at`
доступны только для чтения; запросы на их изменение отклоняются с 400. Это поля
учёта: автоматическая очистка и обезличивание описаны в разделе «152-ФЗ в MVP».

### Демо-кандидаты и идемпотентность

Общая команда `npm run seed` (или `seed:prod` внутри API) создаёт семь **вымышленных**
кандидатов и теги JavaScript, Python, Управление. У записей разные источники,
города и форматы работы; у Глеба отсутствует email, у Дарьи consent_pd=false.
Телефоны с кодом `000` служат только демонстрационными значениями.

| ФИО        | Email                   | Город           | Источник | Формат |
| ---------- | ----------------------- | --------------- | -------- | ------ |
| Анна Демо  | demo.anna@example.test  | Москва          | hh       | remote |
| Борис Демо | demo.boris@example.test | Санкт-Петербург | avito    | office |
| Вера Демо  | demo.vera@example.test  | Казань          | habr     | hybrid |
| Глеб Демо  | null                    | Новосибирск     | telegram | remote |
| Дарья Демо | demo.daria@example.test | Екатеринбург    | referral | hybrid |
| Елена Демо | demo.elena@example.test | Москва          | hh       | office |
| Фёдор Демо | demo.fedor@example.test | Тула            | avito    | office |

Сид ищет сочетание нормализованного email и full_name; null email сравнивается
как null. Существующую запись не перезаписывает. Повторный запуск оставляет семь
демо-записей, в том числе единственную запись без email. Изменение email/ФИО
меняет ключ сида и при следующем запуске приведёт к добавлению исходной
демо-записи. Одновременные запуски сида сериализуются advisory lock.
Автоматического сида при старте API по-прежнему нет.

### Curl-примеры

Получите токен admin/hr через login и задайте `TOKEN`, как описано выше.

```sh
curl -i http://localhost:3001/api/candidates \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"full_name":"Тестовый кандидат","email":"TEST@example.test","phone":"+7 (000) 123-45-67","city":"Москва","skills":[" TypeScript ",""],"work_format":"remote","salary_expectation":150000,"consent_pd":false,"tag_ids":[]}'

CANDIDATE_ID='<id из ответа>'
curl -sS "http://localhost:3001/api/candidates/$CANDIDATE_ID" \
  -H "Authorization: Bearer $TOKEN"
curl -i -X PATCH "http://localhost:3001/api/candidates/$CANDIDATE_ID" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"city":"Казань","skills":["TypeScript","SQL"],"consent_pd":true,"consent_pd_at":"2026-12-24T12:00:00Z","consent_source":"Форма","pd_retention_until":"2027-12-24"}'
curl -sS 'http://localhost:3001/api/candidates?search=test&work_format=remote&page=1&limit=20' \
  -H "Authorization: Bearer $TOKEN"
curl -sS "http://localhost:3001/api/candidates/$CANDIDATE_ID/duplicates" \
  -H "Authorization: Bearer $TOKEN"
```

Повторите POST с тем же email — получите 201 и possible_duplicates.
С токеном manager GET вернёт 200 без ключа salary_expectation, а PATCH — 403.
С токеном interviewer чтение и запись вернут 403.

Миграция `CreateCandidates1798130000000` создаёт candidates, candidate_tags,
work_format enum и индексы phone/source_id/created_at/lower(email).
Связь candidate_tags уникальна по паре UUID; удаление кандидата на уровне БД
каскадно удаляет его связи. Сервис физическое удаление не предоставляет.
Тесты кандидатов работают с отдельным PostgreSQL в Testcontainers и не изменяют
рабочие записи приложения.

## Вакансии и отделы (шаг 5: только API и БД)

Миграция `CreateVacancies1798140000000` создаёт `departments`, `stage_templates`,
`vacancies`, `vacancy_stages`, `vacancy_status_history`, `hiring_plan`, `expenses`,
`vacancy_view_stats` и добавляет nullable `users.department_id`. Новые таблицы вакансий
управляются SQL-миграцией TypeORM; запросы сервиса параметризованы. `synchronize=false`.
API для планов, расходов и просмотров пока нет; план возвращается в карточке вакансии.
У просмотров уникальность `(vacancy_id, period_id, source_id)` действует и при `source_id=NULL`.

Чтение вакансий: admin/hr/manager. Manager видит только свой `department_id`,
без отдела получает пустой список; карточка/этапы чужого отдела возвращают 403.
Проверяется актуальный отдел пользователя из БД, а не сохранённое значение в JWT.
Зарплатные поля вакансии для manager исключены из ответов. Interviewer получает 403.
Создание и все изменения доступны только admin/hr.

| Метод                | Путь                                                                   | Назначение                                                       |
| -------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------- |
| GET                  | `/api/vacancies?search=&status=&department_id=&priority=&page=&limit=` | Поиск по title, фильтры, `{items,total,page,limit}`, limit 1–100 |
| GET                  | `/api/vacancies/:id`                                                   | Карточка + stages + status_history + hiring_plan                 |
| POST                 | `/api/vacancies`                                                       | Создание по template_code: inbound или cold; 201                 |
| PATCH                | `/api/vacancies/:id`                                                   | Поля вакансии; status, stages и системные поля запрещены         |
| POST                 | `/api/vacancies/:id/status`                                            | `{status,reason}`, 200; история и даты меняются атомарно         |
| POST                 | `/api/vacancies/:id/copy`                                              | Копия полей и этапов, 201; статус open, история и план пустые    |
| GET / POST           | `/api/vacancies/:id/stages`                                            | Список / добавление этапа                                        |
| PATCH / DELETE       | `/api/vacancies/:id/stages/:stageId`                                   | Изменение / удаление конкретного этапа                           |
| GET / POST           | `/api/departments`                                                     | Все отделы (массив) / создание                                   |
| GET / PATCH / DELETE | `/api/departments/:id`                                                 | Карточка / изменение / деактивация (`is_active=false`)           |

Отделы читают все авторизованные роли, изменяют admin/hr. Имена отделов уникальны (409).
Этап создаётся с `code`, `name`, `order`, `maps_to_analytic_stage`; `is_optional=false`,
`is_active=true` по умолчанию. При PATCH code неизменяем, остальные поля доступны.
Дубль code/order внутри вакансии — 409. Чтобы поменять местами order, сначала
перенесите один этап на свободный номер. Проверка ссылок на этап выделена в
`assertStageUnused`: ссылки applications.current_stage_id и stage_events.from/to
запрещают удаление с 409; FK дополнительно защищают историю. Отсутствующий ID этапа или этап другой вакансии — 404.

При создании пишется первая запись истории `null → open`, поэтому после
`open → active_search → closed` история содержит три записи. `closed` и `paused`
требуют непустую reason (400). Закрытие заполняет `actual_close_at` и `closing_reason`.
Повтор текущего статуса не создаёт лишней записи. Повторное открытие закрытой
вакансии (смена closed на другой статус) создаёт **новую вакансию** с копией этапов,
`is_reopen=true` и `reopened_from_vacancy_id` исходной вакансии. Ответ содержит новый id;
исходная остаётся закрытой с прежней историей. У новой вакансии новый opened_at,
пустые actual_close_at/closing_reason и одна начальная запись истории. Обычная
операция copy не помечает вакансию как reopened и не копирует историю.

Сид запускается только явно, как и раньше:

```sh
npm run seed  # с хоста, DATABASE_URL использует localhost
# либо в контейнере, где DATABASE_URL использует postgres:
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
```

Сид добавляет отделы Офис, Склад, Маркетинг, Аналитика, Дизайн; demo manager
назначается в Офис, только если его отдел ещё не задан. Шаблон inbound содержит
12 этапов, cold — 13. Начальные этапы маппятся в RESPONSES, звонок HR/собеседования/
личностный тест — INTERVIEWS, тестовое задание и тестовая неделя — INTERNSHIPS,
оффер — OFFERS, выход и прохождение ИС — HIRED. Задание, личностный тест и тестовая
неделя помечены необязательными. Каждый шаблон — default для своего funnel_type.

Три демо-вакансии: офис-менеджер (Офис, active_search), кладовщик (Склад, paused),
маркетолог (Маркетинг, closed с причиной). Этапы копируются из шаблонов.
Фиксированные UUID демо-вакансий защищают от дублей даже после переименования;
повторный сид сохраняет изменения вакансий, этапов, шаблонов и назначенный отдел manager.

Пример (нужен jq; TOKEN — JWT admin/hr из примера login выше):

```sh
API=http://localhost:3001/api
DEPARTMENT_ID=$(curl -fsS "$API/departments" -H "Authorization: Bearer $TOKEN" | jq -r '.[] | select(.name=="Офис") | .id')
# Укажите UUID пользователей HR и руководителя (например, id из их /auth/me).
HR_ID='<uuid HR>'
MANAGER_ID='<uuid manager>'
VACANCY_ID=$(curl -fsS "$API/vacancies" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d "$(jq -n \
  --arg department "$DEPARTMENT_ID" --arg hr "$HR_ID" --arg manager "$MANAGER_ID" \
  '{title:"Аналитик",department_id:$department,hr_owner_id:$hr,hiring_manager_id:$manager,positions_count:1,priority:"high",template_code:"inbound"}')" | jq -r '.id')
curl -fsS "$API/vacancies/$VACANCY_ID" -H "Authorization: Bearer $TOKEN"
curl -fsS "$API/vacancies/$VACANCY_ID/status" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"status":"active_search"}'
curl -fsS "$API/vacancies/$VACANCY_ID/status" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"status":"closed","reason":"Сотрудник принят"}'
curl -fsS -X POST "$API/vacancies/$VACANCY_ID/copy" -H "Authorization: Bearer $TOKEN"
```

Проверка с чистой БД (удаляет локальные данные):

```sh
docker compose down -v
docker compose up --build -d
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
npm test
npm run lint
npm run format:check
docker compose ps
```

Откат именно шага 5 (после отката более поздних миграций): остановите api, выполните `npm run migration:revert` с хоста,
затем `npm run migration:run` и снова запустите api. Откат удаляет таблицы шага 5
и users.department_id, сохраняя пользователей, справочники и кандидатов.
После повторного применения вызовите сид отдельно. Автотест проверяет этот цикл
в изолированной PostgreSQL, а также CRUD, права, историю, копирование и ограничения БД.

## Applications и история воронки — шаг 6 (только API/БД)

`CreateApplications1798150000000` создаёт applications, stage_events и comments.
`synchronize=false`; миграции применяются при запуске API, сид — только отдельной
командой. Уникальности на `(candidate_id,vacancy_id)` нет: повторные отклики сохраняются.
CHECK в БД запрещает `status='active'` без `current_stage_id`. `withdrawn` зарезервирован
для будущего отзыва отклика кандидатом и **в MVP не используется**: endpoint для него нет.

Чтение applications и timeline: admin/hr/manager; manager только через отдел вакансии.
Все операции воронки, включая результат ИС: admin/hr. Interviewer получает 403.
API возвращает поля application без вложенной карточки кандидата/зарплаты. Комментарии
доступны admin/hr/manager; manager ограничен своим отделом и создаёт только внутренние
комментарии (переданное false заменяется на true). Для комментария к candidate нужен
хотя бы один application кандидата в отделе manager. Существование entity проверяется
сервисом; polymorphic entity_id не имеет FK на три разные таблицы. Interviewer не
читает и не создаёт комментарии независимо от is_internal. Публичного доступа нет.

| Метод | Путь                                                | Вход / результат                                                                                                     |
| ----- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| POST  | `/api/applications`                                 | candidate_id, vacancy_id, search_type (inbound/cold), source_id?, source_detail?; 201, application + existing_active |
| GET   | `/api/applications`                                 | candidate_id, vacancy_id, status, stage_id, search_type, page, limit; `{items,total,page,limit}`, limit 1–100        |
| GET   | `/api/applications/:id`                             | Поля application                                                                                                     |
| GET   | `/api/applications/:id/timeline`                    | События + комментарии application/candidate, хронологически                                                          |
| POST  | `/api/applications/:id/transition`                  | to_stage_id, comment?                                                                                                |
| POST  | `/api/applications/:id/revert`                      | to_stage_id, обязательный непустой comment                                                                           |
| POST  | `/api/applications/:id/reject`                      | rejection_side, rejection_reason_id, comment?                                                                        |
| POST  | `/api/applications/:id/event`                       | type: no_show/reschedule/no_answer, comment?                                                                         |
| POST  | `/api/applications/:id/offer`                       | offer_sent_at?, offer_decision?, offer_declined_reason?                                                              |
| POST  | `/api/applications/:id/hire`                        | exit_date (YYYY-MM-DD), is_result?                                                                                   |
| POST  | `/api/applications/:id/is-result`                   | is_result, is_completed_at? (YYYY-MM-DD)                                                                             |
| POST  | `/api/comments`                                     | entity_type (candidate/application/vacancy), entity_id, text, is_internal?; 201                                      |
| GET   | `/api/comments?entity_type=application&entity_id=…` | Массив комментариев выбранной сущности                                                                               |

Операции над существующим application возвращают 200 с обновлёнными полями.
DELETE application и общий PATCH не предусмотрены. Невалидный DTO/переход — 400,
действие над неподходящим статусом — 409, отсутствующая карточка — 404.

### Правила переходов и времени

- Создание на **closed запрещено (400), на paused разрешено**: отклики могут
  поступать во время приостановки поиска. При отсутствии активных этапов — 400.
  Первый активный этап по order становится current_stage_id; создаётся enter.
  `existing_active` содержит другие активные отклики на ту же пару кандидат/вакансия,
  без только что созданного. Неактивные applications не входят в этот список.
- Transition ведёт только вперёд на активный этап той же вакансии. Промежуточные
  активные этапы можно пропустить, только если все они optional; событие будет skip.
  Неактивные этапы не участвуют в маршруте. Revert допускает более ранний активный
  этап той же вакансии и требует комментарий.
- `duration_on_prev_stage_seconds` записывается для **transition, skip, revert,
  reject и hire**: целые секунды от последнего enter/transition/skip/revert/hire,
  вошедшего на текущий этап, до времени нового события. Отрицательное значение
  ограничено нулём. После возврата отсчёт начинается заново. No-show, перенос,
  нет ответа, оффер и комментарий не сбрасывают отсчёт; у них duration отсутствует/null.
- Время события берётся из clock_timestamp PostgreSQL после получения блокировок.
  Время hire-события — время записи найма, оно не подменяется exit_date;
  duration отражает время на этапе до регистрации найма. `closed_at` при найме
  всегда равен **exit_date 00:00 UTC**, даже если выход задан будущей датой.
  Календарные exit_date/is_completed_at возвращаются строками YYYY-MM-DD.
- Reject проверяет существование причины и соответствие side (либо any), ставит
  rejected и closed_at. Причина отказа и комментарий сохраняются в application/событии.
- No_show/reschedule/no_answer изменяют только свой счётчик и updated_at, сохраняют
  stage/status; события имеют from=to=current_stage_id и duration=null.
- Offer обновляет поля оффера и пишет meta. Первый вызов без даты/решения ставит
  текущую дату и pending; последующие сохраняют отсутствующие поля. Declined требует
  причину; accepted/pending очищают прежнюю причину отклонения. Сам отказ от оффера
  не закрывает application — для закрытия используется reject.
- Hire выбирает первый активный этап с маппингом HIRED, иначе сохраняет текущий;
  current_stage_id и to_stage_id совпадают. is_result по умолчанию pending.
- Созданный application имеет active. Transition/revert/reject/event/offer/hire
  доступны только для active (иначе 409); is-result — только для hired. Закрытие
  вакансии позже не блокирует обработку уже существующих applications.
- Изменение application и событие атомарны. Блокировки берутся в порядке
  vacancy → application, совместимом с изменениями этапов. Два одновременных
  перехода не создают двойную историю; счётчики не теряют инкременты.
- Удаление этапа со ссылкой current_stage_id или исторической ссылкой from/to
  возвращает 409. FK дополнительно запрещают удаление используемых этапов.

Timeline — единый массив с `kind: event|comment`, `id`, `occurred_at` и полями
соответствующей записи; комментарии дополнительно сохраняют created_at/entity_type.
Сортировка: occurred_at ASC, id ASC, kind ASC. Комментарии кандидата общие для его
карточки и видны в timeline доступного application; комментарии других applications
не подмешиваются. Создание комментария не дублирует его отдельным stage_event.

### Примеры curl

TOKEN — JWT admin/hr из примера входа. Для примеров нужен jq.

```sh
API=http://localhost:3001/api
CANDIDATE_ID=$(curl -fsS "$API/candidates?limit=1" -H "Authorization: Bearer $TOKEN" | jq -r '.items[0].id')
VACANCY_ID=$(curl -fsS "$API/vacancies?status=active_search&limit=1" -H "Authorization: Bearer $TOKEN" | jq -r '.items[0].id')
APPLICATION_ID=$(curl -fsS "$API/applications" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d "$(jq -n --arg candidate "$CANDIDATE_ID" --arg vacancy "$VACANCY_ID" \
  '{candidate_id:$candidate,vacancy_id:$vacancy,search_type:"inbound"}')" | jq -r '.id')
NEXT_STAGE_ID=$(curl -fsS "$API/vacancies/$VACANCY_ID/stages" -H "Authorization: Bearer $TOKEN" | jq -r '[.[] | select(.is_active)][1].id')
curl -fsS "$API/applications/$APPLICATION_ID/transition" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d "$(jq -n --arg stage "$NEXT_STAGE_ID" '{to_stage_id:$stage}')"
curl -fsS "$API/applications/$APPLICATION_ID/event" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"type":"reschedule","comment":"Перенос встречи"}'
curl -fsS "$API/applications/$APPLICATION_ID/offer" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"offer_decision":"accepted"}'
curl -fsS "$API/applications/$APPLICATION_ID/hire" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"exit_date":"2026-12-24"}'
curl -fsS "$API/applications/$APPLICATION_ID/is-result" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"is_result":"passed","is_completed_at":"2027-03-24"}'
curl -fsS "$API/comments" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "$(jq -n --arg id "$APPLICATION_ID" '{entity_type:"application",entity_id:$id,text:"Проверка истории",is_internal:true}')"
curl -fsS "$API/applications/$APPLICATION_ID/timeline" -H "Authorization: Bearer $TOKEN"
```

### Сид и проверка шага 6

`npm run seed` с хоста или `docker compose exec api npm run seed:prod --workspace=@hr-portal/api`
создаёт восемь демо-откликов на вакансиях Офиса и Склада. Даты фиксированы в декабре
2026; от текущих часов компьютера набор не зависит. На закрытую вакансию Маркетинга
новые отклики не создаются. Демо-UUID постоянны; существующие отклики и события
сохраняются, включая пользовательские изменения. Если до первого создания отклика
его вакансия уже закрыта пользователем, сид сообщает об этом и откатывается.
Подробный состав и контрольные метрики — в разделе «Финальный демо-набор» ниже.

```sh
# Удаляет локальные данные:
docker compose down -v
docker compose up --build -d
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
npm test
npm run lint
npm run format:check
docker compose ps
```

Откат миграции шага 6 (после отката intake) удаляет applications, stage_events и comments,
сохраняя vacancies/candidates/users. Остановите API, выполните `npm run migration:revert`
с хоста, затем `npm run migration:run`, запустите API и отдельно вызовите сид.
Чтобы откатить шаг 5, сначала откатите шаг 6, затем повторите migration:revert.

## Приём откликов: резюме, CSV и интеграции (шаги 8+9)

Только API/БД; frontend не изменён. Все новые endpoints доступны **admin/hr**.
Interviewer получает 403. Ручной POST /api/applications по-прежнему принимает
source_id, source_detail и обязательный search_type, возвращает existing_active.

### PDF/DOCX и детерминированный парсер

- `POST /api/candidates/:id/resume` — разобрать резюме существующего кандидата.
- `POST /api/candidates/from-resume` — предпросмотр или создание кандидата из резюме.
- Multipart-поле файла: `file`, лимит **10 МиБ (10 × 1024² байт)**, один PDF/DOCX.
- Без `apply=true` оба endpoints возвращают только результат разбора, **ничего не сохраняют**.
  При `apply=true` первый обновляет карточку, второй создаёт кандидата и возвращает
  possible_duplicates. Распознанные поля заменяются, нераспознанные поля существующей
  карточки сохраняются. Полный текст сохраняется в resume_text. Согласие ПДн автоматически
  не выставляется. Бинарный файл не сохраняется и не публикуется по URL.
- Ответ: `parsed`, `resume_text`, `needs_review`, `missing_fields`, `applied`; при сохранении
  дополнительно поля кандидата и possible_duplicates. Если ФИО не распознано, создание
  с apply=true возвращает 422; можно передать проверенный `full_name` отдельным полем формы.
- Ищутся ФИО в первых строках, email/телефон регулярными выражениями, город из встроенного
  списка, опыт и навыки по заголовкам Опыт/Опыт работы/Experience/Work experience и
  Навыки/Ключевые навыки/Skills. Зарплата ищется после Salary/Зарплата/Зарплатные ожидания/
  Ожидаемый доход, включая тыс./k. Валюта и период оплаты не выводятся из суммы автоматически.
- needs_review=true, если не найдено хотя бы одно из: ФИО, email, phone, city, experience,
  skills, salary. false означает наличие этих полей, а не гарантию точности эвристик.
  Парсер без AI/OCR, не ранжирует кандидатов. Скан без текстового слоя требует ручной обработки.
- Извлечение: `pdf-parse@2.4.5` и `mammoth@1.13.1`, CSV: `csv-parse@7.0.3` (версии закреплены).
  Проверяются расширение/сигнатура, структура DOCX; ZIP64/шифрованные DOCX запрещены,
  распакованный DOCX до 30 МиБ и 2000 записей. PDF до 100 страниц, текст до 1 млн символов.
  Извлечение в worker с лимитом памяти и таймаутом 15 секунд, одновременно не более двух
  разборов на процесс. 400 — тип/структура файла, 413 — размер, 422 — ошибка извлечения,
  503 — заняты оба worker. DOCX читается как текст, HTML из документов не рендерится.

```sh
API=http://localhost:3001/api
# TOKEN — JWT admin/hr из примера входа выше.
curl -fsS "$API/candidates/from-resume" -H "Authorization: Bearer $TOKEN" \
  -F 'file=@apps/api/test/fixtures/resume-complete.pdf'
curl -fsS "$API/candidates/from-resume" -H "Authorization: Bearer $TOKEN" \
  -F 'file=@apps/api/test/fixtures/resume-complete.pdf' -F 'apply=true'
curl -fsS "$API/candidates/$CANDIDATE_ID/resume" -H "Authorization: Bearer $TOKEN" \
  -F 'file=@apps/api/test/fixtures/resume-partial.docx' -F 'apply=true'
```

Фикстуры содержат вымышленные контакты example.test. Проверены текст и визуальный вид:
PDF отрисован PyMuPDF, DOCX — bundled LibreOffice → PDF → PyMuPDF.

### CSV-импорт

`POST /api/import/candidates`, `/view-stats`, `/expenses`, `/hiring-plan` принимают
multipart `file`, до 10 МиБ. CSV в UTF-8 (BOM допустим), разделитель колонок **запятая**,
стандартные двойные кавычки/экранирование, переводы строк внутри кавычек разрешены.
Навыки разделяются `;` внутри одной ячейки. До 5000 строк данных, до 64 КиБ на CSV-запись.
Неизвестные/повторяющиеся заголовки и синтаксически сломанный CSV дают 400 до записи.

Каждая строка — отдельная транзакция: корректные сохраняются, ошибки не мешают следующим.
Ответ `{created, skipped, errors:[{line,message}]}`; line — физическая начальная строка
записи (заголовок — 1). Для upsert `created` считает **записанные строки, включая обновления**,
skipped — строки без изменений. При ошибке исправьте строку и повторите файл.

Примеры содержимого:

```csv
full_name,email,phone,city,source_code,work_format,salary_expectation,skills
Иван Петров,ivan.csv@example.test,+7 (000) 111-22-33,Москва,hh,remote,150000,Python;SQL
```

Для candidates обязателен full_name. Email/phone нормализуются тем же DTO, что и при
ручном создании; совпадение любого контакта пропускает строку без изменения кандидата.
Точный повтор строки без контактов отслеживается реестром import_receipts. Изменённая
строка без контактов считается новой — надёжного идентификатора в таком CSV нет.

```csv
vacancy_title,period_code,source_code,views
Демо: офис-менеджер,p1,hh,500
Демо: офис-менеджер,p1,,250
```

Для views обязательны vacancy_id **или** vacancy_title, period_code, views >=0.
Upsert по `(vacancy_id,period_id,source_id)`, включая source_id=NULL. imported_from=csv.

```csv
vacancy_title,period_code,source_code,category,amount,comment
Демо: офис-менеджер,p1,hh,publication,1500.50,Размещение
,p1,,other,500.00,Общий расход
```

Для expenses обязательны period_code/category/amount; vacancy и source могут отсутствовать.
Категории: publication, resume_access, agency, referral, test_payment, other. Сумма >=0,
не больше 9999999999.99, до двух знаков после **точки**, валюта RUB. Идемпотентность по
нормализованным vacancy/period/source/category/amount/comment, независимо от имени файла
и пользователя. Два действительно разных, но полностью одинаковых расхода будут одним:
для разных расходов укажите различающий comment. Изменённая сумма — новый расход,
а не исправление прежнего; импорт расходов не является endpoint редактирования.

```csv
vacancy_title,period_code,planned_positions
Демо: офис-менеджер,p1,2
```

Для hiring-plan обязательны vacancy_id или vacancy_title, period_code, planned_positions >=0.
Upsert по `(vacancy_id,period_id)`. Для всех импортов ссылки должны существовать;
неоднозначное название вакансии — ошибка строки. Если заданы и id, и title, они должны
совпадать. Пустой source_code означает NULL; неизвестный непустой код — ошибка.
Реестр и advisory locks защищают повторные/одновременные импорты; CSV не удаляет строки.

```sh
curl -fsS "$API/import/candidates" -H "Authorization: Bearer $TOKEN" -F 'file=@candidates.csv'
curl -fsS "$API/import/view-stats" -H "Authorization: Bearer $TOKEN" -F 'file=@views.csv'
curl -fsS "$API/import/expenses" -H "Authorization: Bearer $TOKEN" -F 'file=@expenses.csv'
curl -fsS "$API/import/hiring-plan" -H "Authorization: Bearer $TOKEN" -F 'file=@plan.csv'
```

### HH и реестр интеграций

Интерфейс ChannelAdapter: fetchVacancies, fetchApplications(since?), fetchResume,
pushStatus, fetchViewStats. HhAdapter без полного набора трёх credentials использует
`integrations/fixtures/hh-mock.json`: 2 вакансии, 3 отклика и 3 вымышленных резюме.
Фикстура копируется в dist при сборке, поэтому mock работает и в Docker.
AvitoAdapter — pending API, без сетевых запросов; доступен CSV с source_code=avito.

- `GET /api/integrations` — список каналов, mode, capabilities, последний статус.
- `POST /api/integrations/:channel/sync` — JSON `{}` или `{ "since": "2026-12-01T00:00:00Z" }`.
- `GET /api/integrations/:channel/status` — сохранённый результат последнего запуска.
- Статусы сохраняются в integration_configs: idle/running/success/partial/error/
  pending_mapping/pending; started_at/finished_at/last_success_at, безопасный last_error, summary.
  Неизвестный канал — 404, одновременно второй sync того же канала — 409.
  Ошибка канала возвращается как HTTP 200 со status=error/partial, API продолжает работать.

Sync сохраняет внешние вакансии и отклики в integration_items. Вакансии сопоставляются
по **точному, единственному совпадению title** и сохраняют local_id. Локальные вакансии
автоматически не создаются: у внешних данных нет обязательных department/HR/manager.
Несопоставленные отклики, закрытая вакансия или отсутствие активных этапов дают
pending_mapping, payload сохраняется для повторной обработки. Создайте/подготовьте
локальную вакансию и повторите sync; готового UI/API ручного маппинга пока нет.
Демо-названия HH совпадают с двумя демо-вакансиями, поэтому после сида mock sync
создаёт 3 applications. Кандидаты переиспользуются по email/phone; сохранённый внешний
ID application не импортируется повторно. Создаются application active + первый этап

- enter одним commit, source=hh, search_type=inbound. Внешнее created_at сохраняется
  в meta события, локальное applied_at — время приёма. Consent автоматически не выставляется.

Реальный режим: задайте **все три** HH_CLIENT_ID, HH_CLIENT_SECRET, HH_ACCESS_TOKEN
в .env и HH_USER_AGENT с названием приложения и действующим контактным email:

```dotenv
HH_CLIENT_ID=your-client-id
HH_CLIENT_SECRET=your-client-secret
HH_ACCESS_TOKEN=your-employer-access-token
HH_USER_AGENT="HRPortal/0.1 (developer@your-company.example)"
```

```sh
docker compose up --build -d
curl -fsS "$API/integrations" -H "Authorization: Bearer $TOKEN"
curl -fsS "$API/integrations/hh/sync" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{}'
curl -fsS "$API/integrations/hh/status" -H "Authorization: Bearer $TOKEN"
```

Токен должен принадлежать работодателю с доступом к нужным вакансиям/откликам.
Адаптер читает /me, активные вакансии работодателя, коллекции negotiations и резюме,
с обработкой пагинации и фильтром since по created_at. Используется
[официальная документация HH API](https://api.hh.ru/openapi/redoc).
Креды хранятся только в env, не в integration_configs/ответах/логах.
OAuth-получение и refresh токена не реализованы: готовый токен обновляется вручную.
Сетевой таймаут до 10 секунд на запрос, общий бюджет экземпляра адаптера 60 секунд,
до 20 страниц на список и до 100 вакансий. Превышение лимита возвращает явную ошибку,
а не незаметно урезанный результат. Только HTTPS api.hh.ru, редиректы запрещены.
Логируются безопасные коды ошибок, без токенов, HTTP-тел ответов или данных резюме.
В real-режиме pushStatus и fetchViewStats пока не поддерживаются (capabilities=false);
mock имитирует статус и отдаёт 100 просмотров, реальные просмотры загружайте CSV.
Реальный протокол покрыт тестовым HTTP-транспортом; живой HH требует ваших ключей и прав.

### Миграция и проверки приёма

`CreateIntake1798170000000` создаёт import_receipts, integration_configs и integration_items;
бинарного resume_file нет. Сид по-прежнему запускается вручную и сохраняет демо-данные.
Последний migration:revert теперь откатывает только эти три таблицы; кандидаты,
applications, expenses, hiring_plan и view_stats остаются. Откат стирает реестр импорта:
после него повтор расходов может создать дубли, поэтому это операция для тестовой БД.
Для отката более ранних шагов сначала откатите intake.

Проверки: `npm test`, `npm run lint`, `npm run format:check`; чистый запуск —
`docker compose down -v && docker compose up --build -d`, затем отдельный seed дважды.
Для проверки отката остановите api, выполните `npm run migration:revert`, затем
`npm run migration:run`, запустите api. Тесты используют изолированную PostgreSQL.

## HR-аналитика — шаг 10

Новые миграции не нужны. Расчёт читает существующие таблицы в одной транзакции
REPEATABLE READ: все части ответа относятся к одному снимку БД. Frontend не изменён.

Endpoints (GET):

- `/api/analytics/overview` — period, filters, views_total, funnel, kpi,
  time_on_stage, current_by_stage, rejections, sources, plan, cost, metric_context, warnings.
- `/api/analytics/funnel` — reached и конверсии этапов, контекст доступности.
- `/api/analytics/rejections` — причины/стороны и счётчики событий за период.
- `/api/analytics/sources` — responses/offers_reached/hired и конверсия по источникам.
- `/api/analytics/export` — один UTF-8 CSV с BOM, Content-Type text/csv,
  таблицы funnel/rejections/sources/plan различаются колонкой table. Единый заголовок,
  неиспользуемые ячейки пустые; null не заменяется нулём. Контекст недоступных значений
  экспортируется в reason/unfiltered_total/excluded_dimensions. Потенциальные формулы
  в текстовых названиях экранируются апострофом для Excel/Sheets.

Обязательный query: `period_id` (существующий reporting_period, иначе 404).
Необязательные: vacancy_id, department_id, source_id (UUID), search_type=inbound|cold.
Ошибки формата — 400. Admin/hr видят весь разрешённый фильтрами объём. Manager всегда
получает свой актуальный department_id из БД: переданный query department_id полностью
игнорируется, в том числе некорректный. Если отдела нет — пустой охват, включая контекстные
суммы. Чужой vacancy_id даёт пустые показатели. Interviewer — 403 на все endpoints,
включая CSV; без токена — 401. Ответ filters показывает фактически применённый охват.

### Периоды и формулы

Период — `[start_date, end_date)`, полуночь **UTC**. Конец не включён.
Проценты, средние, медианы и стоимость округляются до двух знаков; счётчики целые.
Достижение этапов от RESPONSES до HIRED кумулятивное, поэтому конверсии между ними не превышают 100%. Просмотры — отдельный агрегат: конверсия VIEWS → RESPONSES зависит от полноты загрузки просмотров.

| Показатель                                            | Расчёт и дата отбора                                                                                                                                                                                                                                         |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| views_total                                           | SUM(view_stats.views) для указанного period_id; без размножения через JOIN событий                                                                                                                                                                           |
| funnel                                                | VIEWS из views_total; остальные ступени — COUNT DISTINCT application_id по событиям в периоде, to_stage_id маппится в RESPONSES/INTERVIEWS/INTERNSHIPS/OFFERS/HIRED                                                                                          |
| Достижение этапа                                      | Только enter/transition/skip/reject/offer/hire. Revert, no_show и прочие события не увеличивают reached. Учитывается именно to_stage_id, без fallback на from_stage_id и без вывода этапа из типа события                                                    |
| conversion_from_prev_percent                          | reached / предыдущий reached ×100; для RESPONSES предыдущий — views_total. Нулевой знаменатель — null; у VIEWS предыдущей ступени нет                                                                                                                        |
| time_on_stage                                         | События transition/skip/revert/reject/hire/offer по occurred_at в периоде, duration не null; группировка по аналитическому маппингу from_stage_id. AVG и percentile_cont(0.5) по всем длительностям группы, не среднее средних отдельных этапов              |
| time_to_hire_days                                     | AVG((exit_date 00:00 UTC − applied_at)/86400 секунд), status=hired, exit_date не позже CURRENT_DATE и в периоде; возможны дробные дни                                                                                                                        |
| current_by_stage                                      | Текущие active applications по аналитическому маппингу current_stage_id; остальные фильтры действуют, период не ограничивает                                                                                                                                 |
| rejections                                            | status=rejected и closed_at в периоде; группировка по причине и стороне                                                                                                                                                                                      |
| no_show/reschedule/no_answer                          | Количество соответствующих stage_events с occurred_at в периоде; накопленные поля application не суммируются, потому что включают другие периоды                                                                                                             |
| sources.responses                                     | Количество applications с applied_at в периоде, по source_id                                                                                                                                                                                                 |
| sources.offers_reached                                | Уникальные applications, достигшие OFFERS по подходящему событию в периоде                                                                                                                                                                                   |
| sources.hired                                         | status=hired, exit_date в периоде                                                                                                                                                                                                                            |
| sources.conversion_hired_percent                      | hired / responses ×100                                                                                                                                                                                                                                       |
| plan                                                  | planned из hiring_plan указанного period_id, hired по exit_date. Строки по вакансии; факты без строки плана тоже показаны с planned=0                                                                                                                        |
| plan.completion_percent и kpi.plan_completion_percent | hired / SUM(planned_positions) ×100; hired не ограничивается вакансиями, где план ненулевой                                                                                                                                                                  |
| vacancy_close_time_days                               | Только вакансии status=closed с actual_close_at в периоде; одна длительность на вакансию: от opened_at до последнего exit_date её hired applications, а если наймов нет — до actual_close_at. В схеме вакансии поле называется actual_close_at, не closed_at |
| reopen_share_percent                                  | is_reopen=true среди всех вакансий с opened_at в периоде / все открытые в периоде ×100                                                                                                                                                                       |
| is_result_passed_percent                              | passed / (passed + failed + early_termination) ×100 по is_completed_at в периоде; pending и NULL не входят в знаменатель                                                                                                                                     |

Продолжительность этапа целиком относится к периоду **события выхода**, не обрезается
по началу периода. Промежуточный пропущенный optional-этап не считается достигнутым:
skip фиксирует достижение его целевого этапа. Несколько операционных этапов с одним
маппингом не увеличивают число уникальных applications. Используется текущий маппинг
vacancy_stages; историческая копия маппинга в schema отсутствует.

Funnel HIRED и kpi.hired могут различаться: первый определяется временем/маппингом
события hire, второй — status и exit_date. Поля источника/search_type берутся из
application. NULL source_id показывается отдельной строкой «Не указан».

### Стоимость

`cost.expenses_total = SUM(expenses.amount)` для period_id с применимыми фильтрами.
`direct_cost = expenses_total / hired`, где hired — выходы в периоде.
`successful_hire_cost = expenses_total / passed_hires`, где passed_hires — та же когорта
выходов в периоде со status=hired и текущим is_result=passed. Дата завершения ИС для
этой стоимости отдельно не ограничивается; для KPI прохождения ИС используется
is_completed_at, как указано выше. Нулевой знаменатель — null.

Обе стоимости используют **один и тот же числитель**, а не разные категории расходов.
В исходном примере стратсессии расходы 168694 и 319544 при одинаковом знаменателе 18
не могут одновременно дать разные стоимости по этим формулам. Тесты проверяют
раздельные наборы: 168694/18=9371.89 и 319544/18=17752.44, а также общую сумму
(168694+319544)/18=27124.33 для обеих метрик при 18 passed из 18 hired.

Расходы без vacancy_id учитываются только при отсутствии vacancy/department-фильтра;
manager их не получает, потому что отнести такой расход к его отделу невозможно.
Без валютной конвертации разные currency не суммируются: стоимость/сумма будут null
с reason=mixed_currencies. Разбивка доступна в cost.unfiltered_expenses_by_currency
с явным excluded_dimensions. `cost.not_connected.internal_labor_costs=true` всегда:
внутренние трудозатраты не подключены.

### Неприменимые фильтры и контекст

Значение метрики остаётся **null**, reason/context лежит в `metric_context` по пути
метрики, а `warnings` содержит `{metric,reason}` для каждой null-метрики. Никакого
скрытого распределения общих сумм пропорционально откликам не делается.

- views и expenses: period/vacancy/department/source применяются точно;
  search_type отсутствует в таблицах → null, excluded_dimensions=[search_type].
- plan: period/vacancy/department точны; source_id и search_type отсутствуют → null
  при любом из этих фильтров, исключаются только заданные неподдерживаемые измерения.
- direct_cost/successful_hire_cost недоступны, если недоступны расходы; hired и
  passed_hires остаются точными. Конверсия VIEWS→RESPONSES недоступна при views=null.
- plan_completion недоступна при недоступном плане; plan.hired_total/kpi.hired
  продолжают точно учитывать source/search_type.
- close_time/reopen_share — показатели вакансий без source/search_type; с этими
  фильтрами также возвращается null с отдельно подписанным общим контекстом.
- Все показатели только по applications/events — точные с обоими фильтрами.

`unfiltered_total` считается без **только** перечисленных excluded_dimensions:
остальные фильтры, включая ограничения роли manager, всегда сохраняются. Для
производных метрик это полная формула без исключённых измерений, а не отношение
отфильтрованного числителя к общему знаменателю. Когда даже такой знаменатель равен
нулю, unfiltered_total=null. Прочие причины: zero_denominator, no_data,
no_previous_stage (у VIEWS), mixed_currencies.

Пример при search_type=inbound на фикстуре стратсессии:

```json
{
  "views_total": null,
  "metric_context": {
    "views_total": {
      "reason": "not_applicable_for_filter",
      "unfiltered_total": 113673,
      "excluded_dimensions": ["search_type"]
    }
  },
  "warnings": [{ "metric": "views_total", "reason": "not_applicable_for_filter" }]
}
```

### Запросы и проверки

```sh
API=http://localhost:3001/api
# TOKEN — JWT admin/hr/manager, PERIOD_ID — UUID отчётного периода.
curl -fsS "$API/analytics/overview?period_id=$PERIOD_ID" -H "Authorization: Bearer $TOKEN"
curl -fsS "$API/analytics/overview?period_id=$PERIOD_ID&search_type=inbound" -H "Authorization: Bearer $TOKEN"
curl -fsS "$API/analytics/export?period_id=$PERIOD_ID" -H "Authorization: Bearer $TOKEN" -o analytics.csv
npm test
npm run lint
npm run format:check
docker compose up --build -d
docker compose ps
```

Фикстура стратсессии живёт только в изолированной тестовой PostgreSQL: 113673 views,
11700 → 749 → 165 → 34 → 18 reached; plan 30/41=73.17% проверяется отдельно,
ИС 18/31=58.06% — отдельно. Есть проверки повторных/revert-событий, медианы,
границ UTC, NULL-источников, точности фильтров, null/context, manager и CSV.
Боевой/демо-сид не добавляет тысячи аналитических записей и не меняется этим шагом.

## 152-ФЗ в MVP

Реализованы поля согласия (`consent_pd`, `consent_pd_at`, `consent_source`), срок
хранения, обезличивание, экспорт JSON и аудит. Это технические механизмы MVP;
локализация БД в РФ, ЭЦП, полноценная политика хранения и процедуры работы с
согласиями остаются за пределами этой итерации. UI не меняется.

Настройки `.env` передаются в API через Compose:

```dotenv
PD_RETENTION_DAYS=365
CRON_ENABLED=true
```

`PD_RETENTION_DAYS` — целое от 1 до 36500, по умолчанию 365. Для нового кандидата
без явно заданного `pd_retention_until` дата вычисляется как текущая дата UTC +
этот срок (включая CSV/HH и from-resume). Изменение настройки не продлевает срок
у существующих кандидатов. Явный `null` означает, что срок ещё не установлен;
такие записи не попадают в автоматическую обработку. Существующие даты и `null`
миграция не изменяет. При прямом SQL без контекста приложения действует 365 дней.

`CRON_ENABLED` принимает только `true`/`false`; по умолчанию `true`. Для dev можно
поставить `false` и пересоздать API: `docker compose up -d api`. Сервис запускает
проверку каждые 24 часа после запуска процесса. Отбирает необезличенных кандидатов
с `pd_retention_until < сегодняшняя дата UTC`; сегодняшний день ещё не просрочен.
Обрабатывает порциями по 100, каждого кандидата — в отдельной транзакции. Ошибка
одной записи не прерывает остальные; повторная попытка — при следующем запуске.
Повторная проверка срока под блокировкой защищает от параллельного продления.
Ручной запуск работает и с выключенным кроном:

```sh
curl -X POST http://localhost:3001/api/admin/retention/run \
  -H "Authorization: Bearer $ADMIN_TOKEN"
# {"anonymized":0,"skipped":0,"errors":0}
```

Обезличивание и экспорт доступны только admin/hr; manager/interviewer получают 403. Manager продолжает читать карточку по прежним правилам, interviewer — 403.

```sh
curl http://localhost:3001/api/candidates/$CANDIDATE_ID/export-pd \
  -H "Authorization: Bearer $TOKEN" > candidate-pd.json

curl -X POST http://localhost:3001/api/candidates/$CANDIDATE_ID/anonymize \
  -H "Authorization: Bearer $TOKEN"
```

Экспорт возвращает `candidate`, `tags`, `applications`, `stage_events`, `comments`:
включает согласие и связанные тексты, не возвращает пользователей с хешами паролей
или внутренние токены. Чувствительные ключи в `stage_events.meta` исключаются.
Ответ имеет `Cache-Control: no-store`; факт экспорта записывается в аудит.
Скачанный файл содержит ПДн — хранение и удаление этой копии контролирует получатель.

Обезличивание возвращает 200 `{candidate, audit_log}`. Повторный вызов — 409.
В одной транзакции, с блокировкой кандидата и связанных applications:

- ФИО заменяется на `Обезличенный кандидат #<uuid>`; контакты, город, ссылки,
  резюме, описание опыта, источник согласия и детализация источника очищаются,
  навыки становятся `[]`. Также очищаются индивидуальные ожидания зарплаты и формат
  работы. Ставятся `is_anonymized=true` и `anonymized_at`.
- В applications очищаются только `rejection_comment`, `offer_declined_reason`,
  `source_detail`. В stage_events: `comment='[удалено]'`, `meta={}`.
- Тексты comments кандидата и его applications становятся `[удалено]`; идентификаторы,
  авторы, даты и `is_internal` сохраняются. Комментарии вакансий не меняются.
- Payload записей HH/Avito в `integration_items` для связанных applications
  очищается до `{}`. Очищаются также ещё не связанные payload с тем же email/phone.
  Связи интеграции и внешние идентификаторы сохраняются: повторный sync не создаёт
  заново уже сопоставленный отклик. Статусы и ошибки синхронизации не меняются.
- `audit_log` получает `candidate_anonymized` с количеством затронутых
  applications/comments/stage_events/integration_items, без прежних значений ПДн.
  Ошибка любого действия, включая запись аудита, откатывает всю транзакцию.

Все строки applications/stage_events и их аналитические поля — этапы, статусы,
даты, длительности, причины, счётчики — сохраняются. Поэтому overview/funnel,
rejections/sources, plan/cost не меняются. Обезличенную карточку нельзя вновь
заполнить через PATCH или загрузку резюме: возвращается 409.

Загрузки PDF/DOCX используют память Multer: физические файлы и `resume_file_id`
в этой версии отсутствуют. Исходный файл не сохраняется ни на диск, ни в объектное
хранилище; удалять отдельный файл при обезличивании нечего. `resume_text` и
`resume_url` очищаются. Внешний файл по пользовательской ссылке приложению не
принадлежит и не удаляется. При добавлении файлового хранилища потребуется отдельный
механизм подтверждённого удаления файлов.

Аудит доступен только admin:

```sh
curl "http://localhost:3001/api/audit?entity_type=candidate&entity_id=$CANDIDATE_ID&page=1&limit=20" \
  -H "Authorization: Bearer $ADMIN_TOKEN"
# Дополнительные фильтры: user_id, from, to (ISO 8601); limit <= 100.
```

Ответ `{items,total,page,limit}`. `from`/`to` включительны, сортировка по времени
и UUID по убыванию. Журнал не имеет API изменения/удаления. DB-триггеры фиксируют
создание/изменение кандидата и пользователя, смену статуса вакансии, вставку
события application (в том числе transition/skip/revert/reject/offer/hire).
Это охватывает записи через ORM, импорт и сид. В before/after — только имена
изменённых колонок, без значений, паролей, содержимого файлов или ответов HH.
Для обезличивания добавляются только числовые счётчики строк.

Контекст HTTP-запроса передаёт `user_id` и IP соединения в транзакцию через LOCAL
настройки PostgreSQL; после commit/rollback они не остаются в пуле соединений.
Прямые SQL/сид без пользовательского контекста имеют `user_id=null`; для события
application используется также его `user_id`. Крон работает с `user_id=null`,
ручная проверка хранения — с ID администратора. IP берётся из соединения, без
доверия произвольному `X-Forwarded-For`.

Дополнительно фиксируются login/logout, неуспешный login (без введённого email),
запуск и завершение/ошибка импорта и sync. `sync_finished` означает завершение
вызова; итог `success/partial/error/pending` смотрите в статусе интеграции.
Отказ guard до входа в обработчик не создаёт запись об успешном действии.
Управление пользователями через новый UI/API в этот шаг не добавлялось;
существующие изменения пользователей и ролей на уровне БД журналируются.

### Бэкап и восстановление

```sh
./scripts/backup-db.sh
# backups/<UTC-timestamp>-<pid>.sql.gz
```

Скрипт читает настройки через Docker Compose `.env`, запускает `pg_dump` внутри
postgres, сжимает результат и сохраняет файл с правами 600 (каталог 700).
При ошибке не оставляет частичный бэкап. `backups/` исключён из Git; реальные
бэкапы не создаются автоматическими тестами. Архив содержит ПДн на момент копирования:
его защищённое хранение и срок удаления нужно организовать отдельно. Обезличивание
в рабочей БД не переписывает уже существующие бэкапы.

Восстанавливайте в пустую БД с теми же миграциями/версией PostgreSQL, остановив API:

```sh
docker compose stop api
# Подготовьте пустую целевую БД; восстановление не предназначено для слияния данных.
gunzip -c backups/<timestamp>.sql.gz | docker compose exec -T postgres \
  sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
docker compose up -d api
```

Миграция `CreatePrivacyAudit` создаёт журнал, триггеры и индекс срока хранения;
поля согласия/обезличивания уже существуют после шага 4. `synchronize=false`.
Проверка применения на чистом PostgreSQL и отката входит в интеграционные тесты.
Откат удаляет журнал аудита — выполнять его следует только в тестовой среде либо
после сохранения нужной истории; он не восстанавливает уже обезличенные данные.

## Финальный демо-набор (декабрь 2026)

Сид выполняется только вручную, в одной транзакции. Для воспроизведения с нуля
следующие команды удаляют текущую локальную БД:

```sh
docker compose down -v
docker compose up --build -d
# Дождитесь ответа /api/health (API применяет миграции при старте):
until curl -fsS http://localhost:3001/api/health; do sleep 2; done
npm ci
npm run seed
# Повторный запуск из контейнера использует DATABASE_URL с postgres:5432:
docker compose exec api npm run seed:prod --workspace=@hr-portal/api
```

Хостовая команда требует Node.js 24 и `.env` с `DATABASE_URL` на localhost:5432.
Без локального Node замените `npm ci` и `npm run seed` контейнерной командой.
Сид не запускает синхронизацию HH автоматически.

Вакансии: офис-менеджер — active_search, кладовщик — paused,
маркетолог — closed с причиной и датой закрытия 21 декабря.
Все открыты 1 декабря. План: 2 / 1 / 1 = 4 позиции.
Просмотры по источнику hh: 5900 / 8582 / 21415 = 35897.
Расходы офисной вакансии: publication 36000 ₽, resume_access 54000 ₽.

| Кандидат | Вакансия     | Состояние                                     |
| -------- | ------------ | --------------------------------------------- |
| Анна     | Офис и Склад | 2 ранних отказа company                       |
| Борис    | Офис         | hired, выход 10 декабря, ИС passed 20 декабря |
| Вера     | Офис         | active, первое собеседование, no_show_count=1 |
| Глеб     | Склад        | active, тестовое/стажировочное задание        |
| Дарья    | Склад        | hired, ИС passed, cold                        |
| Елена    | Склад        | hired, ИС failed                              |
| Фёдор    | Офис         | ранний отказ company                          |

Отклики датированы 1 декабря 09:00 UTC. Переходы записываются последовательно,
с длительностями этапов; даты выхода и закрытия позже applied_at.
В аналитике выберите `month_2026_12` без дополнительных фильтров:

- Воронка: 35897 → 8 → 5 → 4 → 3 → 3.
- time_to_hire_days: 8.63; plan_completion_percent: 75 (3 / 4); is_result_passed_percent: 66.67 (2 / 3).
- direct_cost: 30000 ₽ (90000 / 3); successful_hire_cost: 45000 ₽ (90000 / 2).

```sh
API=http://localhost:3001/api
# TOKEN — accessToken из /auth/login (см. раздел аутентификации).
PERIOD_ID=$(curl -fsS "$API/reporting-periods?search=month_2026_12" \
  -H "Authorization: Bearer $TOKEN" | jq -r '.items[] | select(.code=="month_2026_12") | .id')
curl -fsS "$API/analytics/overview?period_id=$PERIOD_ID" -H "Authorization: Bearer $TOKEN" | jq
curl -fsS "$API/vacancies" -H "Authorization: Bearer $TOKEN" | jq
curl -fsS "$API/candidates" -H "Authorization: Bearer $TOKEN" | jq
curl -fsS "$API/applications" -H "Authorization: Bearer $TOKEN" | jq
```

Планы и просмотры вставляются с ON CONFLICT DO NOTHING по составным ключам,
расходы — по постоянным UUID. Повторный сид не меняет суммы, даты, статусы и историю.
Старые демо-записи существующей БД не переписываются: новый эталонный набор
воспроизводится на чистой БД. Ключ кандидата — нормализованный email + full_name;
изменение этих двух полей меняет идентичность для сида (см. раздел кандидатов).

### Справочник пользователей

`GET /api/users` доступен admin/hr/manager и возвращает справочник пользователей:
`{id, name, role, department_id, is_active}`. Email, пароли и токены не возвращаются.
Interviewer получает 403. Формы вакансий используют именные селекты HR и
руководителей; список, карточка и фильтры вакансий показывают имена для admin/hr/manager.
Manager использует справочник только для чтения; менять вакансии по-прежнему могут admin/hr.

## Исправления сценариев HR (шаг 15)

- Вакансии возвращают `hr_owner_name` и `hiring_manager_name` вместе с прежними ID.
- Создание/копирование вакансии и изменение `positions_count` автоматически делают
  upsert плана на активный период, содержащий сегодня; при нескольких периодах
  приоритет у месяца. Если такого нет — первый активный в порядке месяц,
  четырёхнедельный, квартал, год, дата, ID. Если активных периодов нет, план не создаётся.
  Изменение числа позиций заменяет даже вручную изменённый план этого периода;
  изменения остальных полей вакансии план не трогают.
- Оффер переводит на первый активный этап OFFERS, если текущий этап раньше.
  Повторный оффер или оффер с более позднего этапа не меняет этап. Событие сохраняет
  поля оффера; при перемещении — длительность предыдущего этапа.
- Факт найма: `status=hired` и `exit_date <= CURRENT_DATE` PostgreSQL. Будущий выход
  помечается «Запланирован выход» и не входит в наймы, план-факт, стоимость,
  time-to-hire, наймы по источникам и HIRED воронки. Демо-выходы — 10 декабря 2026;
  они считаются фактом при системной дате не раньше этого дня.
- Достижение этапов от RESPONSES до HIRED кумулятивное: достижение позднего этапа
  включает предыдущие, даже если необязательные этапы пропущены. Revert не добавляет
  достижений. Просмотры остаются отдельным агрегатом. Длительности учитывают также
  события offer, которые действительно переместили отклик.
- Таймлайн дополнен именем причины, стороной отказа, решением оффера и датой выхода.
  После отказа/найма UI открывает соответствующий список завершённых откликов.
- Шаблоны `/templates/{candidates,view-stats,expenses,hiring-plan}.csv` доступны
  на странице интеграций. Примеры используют UUID демо-вакансии, источник hh и
  `month_2026_12`; перед импортом замените их своими значениями.
- Ответ sync дополнен `created_items` с candidate_id, application_id и full_name.
  Этот список возвращается только в ответе запуска, не сохраняется в summary.
- Быстрое создание из воронки/вакансии выполняет создание кандидата и отклика
  последовательно. Если второй запрос не прошёл, UI сохраняет ID кандидата,
  предлагает повторить только добавление отклика и даёт ссылку на карточку.
