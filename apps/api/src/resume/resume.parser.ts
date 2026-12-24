import { isEmail } from 'class-validator';
export function parseResume(text: string) {
  const lines = text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const fields: {
    full_name?: string;
    email?: string;
    phone?: string;
    city?: string;
    experience_summary?: string;
    skills?: string[];
    salary_expectation?: number;
  } = {};
  fields.full_name = lines
    .slice(0, 8)
    .map((l) => l.replace(/^(?:ФИО|Name)\s*:\s*/i, ''))
    .find(
      (l) =>
        /^[\p{L}][\p{L}'-]+(?:\s+[\p{L}][\p{L}'-]+){1,3}$/u.test(l) &&
        !/резюме|resume|experience|skills|опыт|навыки|разработчик|developer|инженер|engineer/i.test(
          l,
        ),
    );
  const emails = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  fields.email = emails.map((e) => e.toLowerCase()).find((e) => isEmail(e) && e.length <= 320);
  // Require 10–15 digits and at least one separator or a leading plus for unlabeled numbers.
  const phones = text.match(/(?:\+?\d[\d ()-]{8,24}\d)/g) ?? [];
  fields.phone = phones.map((p) => p.replace(/[^+\d]/g, '')).find((p) => /^\+?\d{10,15}$/.test(p));
  const cities = [
    'Москва',
    'Санкт-Петербург',
    'Новосибирск',
    'Екатеринбург',
    'Казань',
    'Нижний Новгород',
    'Самара',
    'Омск',
    'Томск',
    'Пермь',
    'Уфа',
    'Ростов-на-Дону',
    'Краснодар',
    'Moscow',
    'London',
    'Berlin',
  ];
  fields.city = cities.find((city) =>
    new RegExp(`(?<![\\p{L}])${city}(?![\\p{L}])`, 'iu').test(text),
  );
  const header =
    /^(Опыт(?: работы)?|Experience|Work experience|Навыки|Ключевые навыки|Skills|Образование|Education|О себе|About|Контакты|Contacts)\s*:?(.*)$/i;
  let section = '';
  const experience: string[] = [];
  const skills: string[] = [];
  for (const line of lines) {
    const match = line.match(header);
    if (match) {
      section = /опыт|experience/i.test(match[1])
        ? 'experience'
        : /навыки|skills/i.test(match[1])
          ? 'skills'
          : '';
      if (match[2].trim())
        (section === 'skills' ? skills : section === 'experience' ? experience : []).push(
          match[2].trim(),
        );
      continue;
    }
    if (section === 'experience') experience.push(line);
    if (section === 'skills') skills.push(line);
  }
  if (experience.length) fields.experience_summary = experience.join('\n');
  if (skills.length)
    fields.skills = [
      ...new Set(
        skills
          .join(';')
          .split(/[;,•\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
  const salary = text.match(
    /(?:зарплата|зарплатные ожидания|salary|ожидаемый доход)\s*:?\s*(\d[\d \u00a0]*(?:[.,]\d+)?)\s*(тыс\.?|[kк])?/i,
  );
  if (salary) {
    const n =
      Number(salary[1].replace(/[ \u00a0]/g, '').replace(',', '.')) * (salary[2] ? 1000 : 1);
    if (Number.isInteger(n) && n >= 0 && n <= 2147483647) fields.salary_expectation = n;
  }
  const parsed = Object.fromEntries(
    Object.entries(fields).filter(([, v]) => v !== undefined),
  ) as typeof fields;
  const missing_fields = [
    'full_name',
    'email',
    'phone',
    'city',
    'experience_summary',
    'skills',
    'salary_expectation',
  ].filter((k) => !(k in parsed));
  return { parsed, needs_review: missing_fields.length > 0, missing_fields };
}
