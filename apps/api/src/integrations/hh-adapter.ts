import { Logger } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { env } from '../config/env';
import {
  ChannelAdapter,
  ChannelApplication,
  ChannelResume,
  ChannelVacancy,
} from './channel-adapter';
type Json = Record<string, unknown>;
const obj = (v: unknown): Json =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
export class HhAdapter implements ChannelAdapter {
  readonly mode: 'mock' | 'real';
  private readonly logger = new Logger(HhAdapter.name);
  private readonly deadline = Date.now() + 60000;
  private readonly fixtures = JSON.parse(
    readFileSync(join(__dirname, 'fixtures/hh-mock.json'), 'utf8'),
  ) as {
    vacancies: ChannelVacancy[];
    applications: ChannelApplication[];
    resumes: ChannelResume[];
  };
  constructor(
    private readonly config = env.hh,
    private readonly transport: typeof fetch = fetch,
  ) {
    this.mode = config.clientId && config.clientSecret && config.accessToken ? 'real' : 'mock';
  }
  private async request(path: string): Promise<Json> {
    const url = new URL(path, 'https://api.hh.ru');
    if (url.origin !== 'https://api.hh.ru' || url.username || url.password)
      throw new Error('HH_INVALID_URL');
    const remaining = this.deadline - Date.now();
    if (remaining <= 0) throw new Error('HH_TIMEOUT');
    try {
      const response = await this.transport(url, {
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          'HH-User-Agent': this.config.userAgent,
        },
        redirect: 'error',
        signal: AbortSignal.timeout(Math.min(remaining, 10000)),
      });
      if (!response.ok) {
        this.logger.warn(`HH request failed: HTTP ${response.status}`);
        throw new Error(`HH_HTTP_${response.status}`);
      }
      if (!response.body) throw new Error('HH_EMPTY_RESPONSE');
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 4 * 1024 * 1024) throw new Error('HH_RESPONSE_LIMIT');
          chunks.push(value);
        }
      } finally {
        await reader.cancel();
      }
      return obj(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    } catch (error) {
      const message =
        error instanceof Error && /^HH_[A-Z0-9_]+$/.test(error.message)
          ? error.message
          : 'HH_REQUEST_FAILED';
      this.logger.warn(message);
      throw new Error(message);
    }
  }
  private async pages(path: string) {
    const rows: Json[] = [];
    for (let page = 0; page < 20; page++) {
      const url = new URL(path, 'https://api.hh.ru');
      url.searchParams.set('page', String(page));
      url.searchParams.set('per_page', '100');
      const data = await this.request(url.href);
      if (!Array.isArray(data.items)) throw new Error('HH_INVALID_RESPONSE');
      rows.push(...arr(data.items));
      if (page + 1 >= Number(data.pages ?? 1)) return rows;
    }
    throw new Error('HH_PAGE_LIMIT');
  }
  async fetchVacancies(): Promise<ChannelVacancy[]> {
    if (this.mode === 'mock') return this.fixtures.vacancies;
    const me = await this.request('/me');
    const employer = str(obj(me.employer).id);
    if (!employer) throw new Error('HH_EMPLOYER_REQUIRED');
    const rows = await this.pages(`/employers/${encodeURIComponent(employer)}/vacancies/active`);
    if (rows.length > 100) throw new Error('HH_VACANCY_LIMIT');
    return rows.map((v) => ({ id: str(v.id), title: str(v.name) }));
  }
  async fetchApplications(since?: string): Promise<ChannelApplication[]> {
    let rows: ChannelApplication[];
    if (this.mode === 'mock') rows = this.fixtures.applications;
    else {
      rows = [];
      for (const vacancy of await this.fetchVacancies()) {
        const data = await this.request(
          `/negotiations?vacancy_id=${encodeURIComponent(vacancy.id)}`,
        );
        if (!Array.isArray(data.collections)) throw new Error('HH_INVALID_RESPONSE');
        for (const collection of arr(data.collections)) {
          const url = str(collection.url);
          if (!url) continue;
          for (const a of await this.pages(url))
            rows.push({
              id: str(a.id),
              vacancy_id: vacancy.id,
              resume_id: str(obj(a.resume).id),
              created_at: str(a.created_at),
            });
        }
      }
    }
    return [
      ...new Map(
        rows
          .filter((r) => !since || new Date(r.created_at) >= new Date(since))
          .map((r) => [r.id, r]),
      ).values(),
    ];
  }
  async fetchResume(externalId: string): Promise<ChannelResume> {
    if (this.mode === 'mock') {
      const r = this.fixtures.resumes.find((r) => r.id === externalId);
      if (!r) throw new Error('HH_RESUME_NOT_FOUND');
      return r;
    }
    const r = await this.request(`/resumes/${encodeURIComponent(externalId)}`);
    const contacts = arr(r.contact);
    const email = contacts.find((c) => obj(c.type).id === 'email');
    const phone = contacts.find((c) => obj(c.type).id === 'cell' || obj(c.type).id === 'phone');
    return {
      id: externalId,
      full_name: [str(r.last_name), str(r.first_name), str(r.middle_name)]
        .filter(Boolean)
        .join(' '),
      email: email ? str(email.value) || undefined : undefined,
      phone: phone ? str(obj(phone.value).formatted) || str(phone.value) || undefined : undefined,
      city: str(obj(r.area).name) || undefined,
      resume_text: [
        str(r.title),
        str(r.skills),
        ...arr(r.experience).map(
          (e) => `${str(e.company)}\n${str(e.position)}\n${str(e.description)}`,
        ),
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }
  async pushStatus(_applicationId: string, _status: string) {
    void _applicationId;
    void _status;
    return { supported: this.mode === 'mock' };
  }
  async fetchViewStats(vacancyId: string, period: string) {
    return this.mode === 'mock' ? [{ vacancy_id: vacancyId, period, views: 100 }] : [];
  }
}
