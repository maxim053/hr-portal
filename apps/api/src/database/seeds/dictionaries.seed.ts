import { EntityManager } from 'typeorm';
import { databaseOperation } from '../../dictionaries/database-errors';

export const sourceSeeds = [
  ['hh', 'HeadHunter'],
  ['avito', 'Авито'],
  ['habr', 'Хабр Карьера'],
  ['telegram', 'Telegram'],
  ['site', 'Сайт компании'],
  ['email', 'Email'],
  ['manual', 'Ручной ввод'],
  ['referral', 'Рекомендация'],
  ['agency', 'Агентство'],
  ['other', 'Другое'],
];

export const rejectReasonSeeds = [
  ['requirements_mismatch', 'Несоответствие требованиям', 'company'],
  ['test_failed', 'Не прошёл тест/ИС', 'company'],
  ['offer_declined', 'Отказ от оффера', 'candidate'],
  ['no_show', 'Неявка', 'candidate'],
  ['no_response', 'Нет ответа', 'candidate'],
  ['changed_mind', 'Передумал', 'candidate'],
  ['other', 'Другое', 'any'],
];

export function reportingPeriodSeeds() {
  const date = (month: number, day = 1) =>
    new Date(Date.UTC(2026, month, day)).toISOString().slice(0, 10);
  return [
    ...Array.from({ length: 11 }, (_, i) => ({
      code: `p${i + 1}`,
      name: `P${i + 1}`,
      type: 'custom_4week',
      start_date: date(0, 1 + i * 28),
      end_date: date(0, 1 + (i + 1) * 28),
    })),
    ...Array.from({ length: 12 }, (_, i) => ({
      code: `month_2026_${String(i + 1).padStart(2, '0')}`,
      name: `Месяц ${i + 1} / 2026`,
      type: 'month',
      start_date: date(i),
      end_date: date(i + 1),
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      code: `quarter_2026_q${i + 1}`,
      name: `Квартал ${i + 1} / 2026`,
      type: 'quarter',
      start_date: date(i * 3),
      end_date: date((i + 1) * 3),
    })),
  ];
}

// Called only by the explicit seed command, inside its transaction.
export async function seedDictionaries(manager: EntityManager): Promise<void> {
  await databaseOperation(async () => {
    for (const [index, [code, name]] of sourceSeeds.entries()) {
      await manager.query(
        'INSERT INTO sources (code, name, sort_order) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING',
        [code, name, index],
      );
    }
    for (const [index, [code, name, side]] of rejectReasonSeeds.entries()) {
      await manager.query(
        'INSERT INTO reject_reasons (code, name, side, sort_order) VALUES ($1, $2, $3, $4) ON CONFLICT (code) DO NOTHING',
        [code, name, side, index],
      );
    }
    for (const item of reportingPeriodSeeds()) {
      // Explicit arbiter: ignore duplicate codes, never suppress an overlap error.
      await manager.query(
        'INSERT INTO reporting_periods (code, name, type, start_date, end_date) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (code) DO NOTHING',
        [item.code, item.name, item.type, item.start_date, item.end_date],
      );
    }
  });
}
