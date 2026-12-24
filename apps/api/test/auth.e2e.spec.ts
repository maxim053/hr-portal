import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, beforeEach, afterEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type { User } from '../src/users/user.entity';

// Tests load tsc output so Nest/TypeORM receive real decorator metadata.
const require = createRequire(import.meta.url);
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.PORT = '3001';
process.env.JWT_SECRET = 'test-secret-only-for-isolated-http-tests-12345';
process.env.JWT_TTL_SECONDS = '28800';
const { Test } = require('@nestjs/testing') as typeof import('@nestjs/testing');
const { JwtService } = require('@nestjs/jwt') as typeof import('@nestjs/jwt');
const { DataSource } = require('typeorm') as typeof import('typeorm');
const { AppModule } = require('../dist/app.module.js');
const { PasswordService } = require('../dist/auth/password.service.js');

const adminId = '10000000-0000-4000-8000-000000000001';
const interviewerId = '10000000-0000-4000-8000-000000000002';
const password = 'Test-Only-Password-2026!';
let hash: string;
let rows: User[];
let app: INestApplication;
let base: string;
let databaseAvailable: boolean;

beforeAll(async () => {
  hash = await new PasswordService().hash(password);
});

beforeEach(async () => {
  rows = [
    { id: adminId, name: 'Admin', email: 'admin@example.test', role: 'admin' },
    {
      id: interviewerId,
      name: 'Interviewer',
      email: 'interviewer@example.test',
      role: 'interviewer',
    },
  ].map((user) => ({
    ...user,
    password_hash: hash,
    is_active: true,
    created_at: new Date(),
    updated_at: new Date(),
  })) as User[];
  databaseAvailable = true;
  const repository = {
    createQueryBuilder() {
      let email: string;
      return {
        addSelect() {
          return this;
        },
        where(_query: string, params: { email: string }) {
          email = params.email;
          return this;
        },
        async getOne() {
          return rows.find((user) => user.email === email) ?? null;
        },
      };
    },
    async findOneBy(where: { id: string; is_active: boolean }) {
      return (
        rows.find((user) => user.id === where.id && user.is_active === where.is_active) ?? null
      );
    },
  };
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DataSource)
    .useValue({
      subscribers: [],
      manager: { query: async () => [{ id: 'audit-test' }] },
      getRepository: () => repository,
      query: async () => {
        if (!databaseAvailable) throw new Error('Database unavailable');
        return [{ '?column?': 1 }];
      },
    })
    .compile();
  app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterEach(async () => {
  await app?.close();
});

function login(email = 'admin@example.test', suppliedPassword = password) {
  return fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: suppliedPassword }),
  });
}

async function tokenFor(id: string, expiresIn = 28800) {
  return app.get(JwtService).signAsync({ sub: id }, { expiresIn });
}

function authorized(path: string, token: string, method = 'GET') {
  return fetch(`${base}/api${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
}

describe('Auth HTTP API (real guards/JWT/Argon2; isolated repository)', () => {
  it('login returns 200, token and safe user; email is trimmed and lowercased', async () => {
    const response = await login('  ADMIN@Example.Test  ');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.accessToken).toEqual(expect.any(String));
    expect(body.user.email).toBe('admin@example.test');
    expect(Object.keys(body.user).sort()).toEqual(
      ['id', 'name', 'email', 'role', 'is_active', 'created_at', 'updated_at'].sort(),
    );
    const me = await authorized('/auth/me', body.accessToken);
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual(body.user);
  });

  it('incorrect password returns 401 without password data', async () => {
    const response = await login(undefined, 'Wrong-Password-2026!');
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain('Wrong-Password-2026!');
  });

  it('unknown email returns the same 401', async () => {
    expect((await login('unknown@example.test')).status).toBe(401);
  });

  it('me, logout and admin/ping require authentication globally', async () => {
    expect((await fetch(`${base}/api/auth/me`)).status).toBe(401);
    expect((await fetch(`${base}/api/auth/logout`, { method: 'POST' })).status).toBe(401);
    expect((await fetch(`${base}/api/admin/ping`)).status).toBe(401);
  });

  it('admin can access ping; interviewer gets 403', async () => {
    expect((await authorized('/admin/ping', await tokenFor(adminId))).status).toBe(200);
    expect((await authorized('/admin/ping', await tokenFor(interviewerId))).status).toBe(403);
  });

  it('rejects expired, malformed and incorrectly signed tokens', async () => {
    expect((await authorized('/auth/me', await tokenFor(adminId, -1))).status).toBe(401);
    expect((await authorized('/auth/me', 'not-a-token')).status).toBe(401);
    const otherKeyToken = await app
      .get(JwtService)
      .signAsync({ sub: adminId }, { secret: 'a-different-test-key-with-at-least-32-characters' });
    expect((await authorized('/auth/me', otherKeyToken)).status).toBe(401);
  });

  it('inactive users cannot login or use previously issued tokens', async () => {
    const token = await tokenFor(adminId);
    rows[0].is_active = false;
    expect((await login()).status).toBe(401);
    expect((await authorized('/auth/me', token)).status).toBe(401);
  });

  it('uses the current role in the database, not a stale token role', async () => {
    const token = await tokenFor(adminId);
    rows[0].role = rows[1].role;
    expect((await authorized('/admin/ping', token)).status).toBe(403);
  });

  it('logout returns 200 and does not revoke a stateless access token', async () => {
    const token = await tokenFor(adminId);
    expect((await authorized('/auth/logout', token, 'POST')).status).toBe(200);
    expect((await authorized('/auth/me', token)).status).toBe(200);
  });

  it('health remains public and reflects database failure', async () => {
    const ok = await fetch(`${base}/api/health`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ status: 'ok', db: 'ok' });
    databaseAvailable = false;
    const degraded = await fetch(`${base}/api/health`);
    expect(degraded.status).toBe(503);
    expect(await degraded.json()).toEqual({ status: 'degraded', db: 'error' });
  });

  it('limits login to 10 attempts per minute without limiting health', async () => {
    for (let i = 0; i < 10; i++)
      expect((await login(undefined, 'wrong-password')).status).toBe(401);
    expect((await login()).status).toBe(429);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  }, 15000);

  it('rejects malformed login bodies without exposing password values', async () => {
    const response = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 123, password: { secret: 'should-not-be-echoed' } }),
    });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain('should-not-be-echoed');
  });
});

describe('Startup configuration', () => {
  it('rejects missing and short JWT_SECRET, and defaults TTL to eight hours', () => {
    const envPath = fileURLToPath(new URL('../dist/config/env.js', import.meta.url));
    for (const secret of ['', 'short']) {
      const result = spawnSync(process.execPath, [envPath], {
        env: { ...process.env, JWT_SECRET: secret },
        encoding: 'utf8',
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(secret ? 'at least 32 characters' : 'JWT_SECRET is required');
    }
    const childEnv = { ...process.env };
    delete childEnv.JWT_TTL_SECONDS;
    const result = spawnSync(
      process.execPath,
      ['-e', `console.log(require(${JSON.stringify(envPath)}).env.jwtTtlSeconds)`],
      { env: childEnv, encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('28800');
  });
});
