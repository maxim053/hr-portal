import { seedDemoMetrics } from './seeds/demo-metrics.seed';
import { seedApplications } from './seeds/applications.seed';
import { seedVacancies } from './seeds/vacancies.seed';
import { seedCandidates } from './seeds/candidates.seed';
import { seedDictionaries } from './seeds/dictionaries.seed';
import { isEmail } from 'class-validator';
import dataSource from './data-source';
import { PasswordService } from '../auth/password.service';
import { User } from '../users/user.entity';
import { UserRole } from '../users/user-role.enum';
import { normalizeEmail } from '../users/users.service';

function seedEnv(name: string): string {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`Seed: ${name} is required.`);
  return value;
}

async function seed(): Promise<void> {
  const adminEmail = normalizeEmail(seedEnv('ADMIN_EMAIL'));
  const adminPassword = seedEnv('ADMIN_PASSWORD');
  if (!isEmail(adminEmail) || adminEmail.length > 320)
    throw new Error('Seed: ADMIN_EMAIL must be a valid email.');
  const accounts = [
    { name: 'Administrator', email: adminEmail, password: adminPassword, role: UserRole.Admin },
    {
      name: 'Demo HR',
      email: 'hr@example.test',
      password: seedEnv('DEMO_HR_PASSWORD'),
      role: UserRole.Hr,
    },
    {
      name: 'Demo Manager',
      email: 'manager@example.test',
      password: seedEnv('DEMO_MANAGER_PASSWORD'),
      role: UserRole.Manager,
    },
    {
      name: 'Demo Interviewer',
      email: 'interviewer@example.test',
      password: seedEnv('DEMO_INTERVIEWER_PASSWORD'),
      role: UserRole.Interviewer,
    },
  ];
  if (new Set(accounts.map((account) => normalizeEmail(account.email))).size !== accounts.length) {
    throw new Error('Seed: ADMIN_EMAIL must differ from the demo emails.');
  }
  for (const account of accounts) {
    if (account.password.length < 12 || account.password.length > 1024)
      throw new Error('Seed: passwords must contain 12–1024 characters.');
  }
  const passwords = new PasswordService();
  await dataSource.initialize();
  try {
    await dataSource.transaction(async (manager) => {
      await seedDictionaries(manager);
      await seedCandidates(manager);
      const users = manager.getRepository(User);
      for (const account of accounts) {
        const email = normalizeEmail(account.email);
        if (await users.existsBy({ email })) continue;
        await users
          .createQueryBuilder()
          .insert()
          .values({
            name: account.name,
            email,
            role: account.role,
            password_hash: await passwords.hash(account.password),
            is_active: true,
          })
          .orIgnore()
          .execute();
      }
      await seedVacancies(manager);
      await seedApplications(manager);
      await seedDemoMetrics(manager);
    });
    console.log(
      'Seed complete: users, dictionaries and demo candidates, vacancies, applications and December metrics exist; existing records were preserved.',
    );
  } finally {
    await dataSource.destroy();
  }
}

seed().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Seed failed.');
  process.exitCode = 1;
});
