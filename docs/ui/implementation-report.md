# Итоговый UI-блок HR Portal

Реализованы четыре этапа: общий стиль и оболочка, вакансии и импорт,
воронка, аналитика и главная HR. Новых зависимостей нет; график воронки — CSS.
Код `apps/api`, миграции, API-контракты и существующие тесты не изменены.
Git commit не создавался.

## Изменённые файлы

- `apps/web/src/app/globals.css`
- `apps/web/src/app/layout.tsx`
- `apps/web/src/app/login/page.tsx`
- `apps/web/src/app/page.tsx`
- `apps/web/src/app/candidates/new/page.tsx`
- `apps/web/src/app/settings/dictionaries/page.tsx`
- `apps/web/src/auth/auth-provider.tsx`
- `apps/web/src/components/candidates/candidate-card.tsx`
- `apps/web/src/components/candidates/candidate-list.tsx`
- `apps/web/src/lib/api.ts`

## Созданные файлы

- `apps/web/src/app/analytics/page.tsx`
- `apps/web/src/app/funnel/page.tsx`
- `apps/web/src/app/integrations/page.tsx`
- `apps/web/src/app/vacancies/page.tsx`
- `apps/web/src/app/vacancies/new/page.tsx`
- `apps/web/src/app/vacancies/[id]/page.tsx`
- `apps/web/src/components/analytics/dashboard.tsx`
- `apps/web/src/components/analytics/metrics.tsx`
- `apps/web/src/components/applications/action-modal.tsx`
- `apps/web/src/components/applications/activity.tsx`
- `apps/web/src/components/applications/use-people.ts`
- `apps/web/src/components/candidates/candidate-applications.tsx`
- `apps/web/src/components/candidates/resume-upload.tsx`
- `apps/web/src/components/layout/app-shell.tsx`
- `apps/web/src/components/ui/index.tsx`
- `apps/web/src/components/vacancies/vacancy-detail.tsx`
- `apps/web/src/components/vacancies/vacancy-form.tsx`
- `apps/web/src/components/vacancies/vacancy-list.tsx`
- `apps/web/src/lib/portal.ts`
- `docs/ui/implementation-report.md`

## Проверки

```text
npm run lint
eslint . && tsc --noEmit -p apps/api/tsconfig.json && tsc --noEmit --incremental false -p apps/web/tsconfig.json
Завершено без ошибок.

npm run build -w @hr-portal/web
✓ Generating static pages using 7 workers (12/12)
Finalizing page optimization ...
Collecting build traces ...

Routes: /, /login, /candidates, /candidates/new, /candidates/[id],
/vacancies, /vacancies/new, /vacancies/[id], /funnel, /analytics,
/integrations, /settings/dictionaries

npm test
Test Files  10 passed (10)
     Tests  107 passed (107)
  Duration  33.04s

npm run format:check
All matched files use Prettier code style!
```

Web-образ пересобран и запущен через `docker compose up --build -d --no-deps web`.
API, web и PostgreSQL работают, PostgreSQL healthy.

Ручной прогон в Chrome:

- HR: вход, главная, поиск Анны Демо и фильтр города, карточка кандидата.
- Создание отдельной тестовой вакансии с шаблоном, перевод в paused с причиной;
  запись видна в истории статусов.
- Добавление демо-кандидата в эту вакансию; карточка появилась в Kanban.
- Переход на следующий этап, неявка (счётчик 1), возврат с комментарием,
  отказ с причиной; отклик исчез из активной воронки.
- Аналитика загружается с текущим периодом. Фильтр inbound обновляет данные;
  неподдерживаемые агрегаты показывают прочерк с причиной, общей суммой и
  исключённым измерением. CSV скачан браузером.
- Справочники открываются в общем стиле.
- HH mock sync: success, created 0, skipped 3, errors 0.
- Manager: отдельная навигация, нет зарплаты и кнопок экспорта/обезличивания
  в карточке; нет выбора отдела в аналитике. Ограничение данных выполняет API.
- Interviewer: только главная; переход к карточке кандидата даёт 403-заглушку.

Созданные для ручного прогона вакансия и отклик удалены после проверки.
Демо-кандидаты и исходные отклики сохранены; журнал аудита сохранён.
Формы загрузки резюме/CSV и оффер/выход/результат ИС реализованы, но не входили
в этот ручной прогон. Автотесты API проверяют соответствующие серверные операции.

## Ограничения существующего API

1. Нет справочника пользователей и имён HR/руководителя в вакансии. Форма
   предлагает известные UUID из текущего пользователя и вакансий, допускает
   ввод UUID. Неизвестные имена не подставляются.
2. Карточка вакансии отдаёт план найма, но нет отдельных GET-списков расходов и
   просмотров. Показан план; расходы и просмотры доступны через импорт и агрегаты
   аналитики, без выдуманных детальных таблиц.
3. Вместо `last_sync_at` интеграции отдают `started_at`, `finished_at`,
   `last_success_at`. UI показывает фактические последний запуск и успех.
4. Список applications содержит идентификаторы связанных сущностей. UI отдельно
   получает кандидатов и вакансии; запросы карточек ограничены шестью одновременно.
5. Готового времени на текущем этапе нет. Таймлайн показывает сохранённые
   длительности предыдущих этапов, UI не выдаёт их за время текущего этапа.
6. Неявка в API не выводит отклик из active. Такой отклик остаётся в Kanban со
   счётчиком; отказ уходит из активной доски. Серверное поведение не менялось.
7. Счётчик новых активных откликов на главной рассчитан по последним 100 записям,
   как в заданном запросе. Если total больше 100, показано предупреждение.
8. На демо-данных API возвращает отрицательное время до выхода (-0,53 дня):
   дата выхода без времени может предшествовать applied_at в тот же день.
   UI показывает серверное значение без подмены или исправления формулы.

## Как открыть

При уже работающем Docker: <http://localhost:3000>. После изменений фронтенда:

```sh
docker compose up --build -d --no-deps web
```

Учётные данные демо-пользователей — в README. Токен по-прежнему хранится в памяти;
перезагрузка страницы требует повторного входа.
