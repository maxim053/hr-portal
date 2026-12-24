# HR Portal — MVP

Monorepo: NestJS API, Next.js frontend и PostgreSQL. Реализованы users, вход по JWT,
четыре роли и проверка доступности БД. Кандидатов, вакансий и другой бизнес-логики нет.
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
Vitest. HTTP-тесты используют настоящий Nest, JWT, Argon2id, guards и сервис
пользователей, но изолированное хранилище вместо БД; отдельная PostgreSQL для них
не требуется. Миграции и сид проверяются отдельно на PostgreSQL командами выше.
Тесты покрывают вход, нормализацию email, 401/403, роли, отключение пользователя,
истечение токена, logout, rate limit, health и валидацию JWT_SECRET.

Из контейнера проверки можно запустить так:

```sh
docker compose exec api npm run lint
docker compose exec api npm test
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
