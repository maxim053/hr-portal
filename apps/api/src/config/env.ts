function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Environment: ${name} is required.`);
  return value;
}

function parseUrl(name: string, value: string, protocols: string[]): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Environment: ${name} must be a valid URL.`);
  }
  if (!protocols.includes(url.protocol) || !url.hostname) {
    throw new Error(`Environment: ${name} must use ${protocols.join(' or ')}.`);
  }
  return url;
}

const databaseUrl = required('DATABASE_URL');
parseUrl('DATABASE_URL', databaseUrl, ['postgres:', 'postgresql:']);
const portValue = required('PORT');
const port = Number(portValue);
if (!/^\d+$/.test(portValue) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Environment: PORT must be an integer between 1 and 65535.');
}

const corsOrigin = process.env.CORS_ORIGIN?.trim();
if (corsOrigin) {
  const parsed = parseUrl('CORS_ORIGIN', corsOrigin, ['http:', 'https:']);
  if (parsed.origin !== corsOrigin) {
    throw new Error('Environment: CORS_ORIGIN must be an origin without a path or trailing slash.');
  }
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32)
  throw new Error('Environment: JWT_SECRET must contain at least 32 characters.');
const ttlValue = process.env.JWT_TTL_SECONDS ?? '28800';
const jwtTtlSeconds = Number(ttlValue);
if (!/^\d+$/.test(ttlValue) || !Number.isSafeInteger(jwtTtlSeconds) || jwtTtlSeconds < 1) {
  throw new Error('Environment: JWT_TTL_SECONDS must be a positive integer in seconds.');
}

const retentionValue = process.env.PD_RETENTION_DAYS ?? '365';
const pdRetentionDays = Number(retentionValue);
if (
  !/^\d+$/.test(retentionValue) ||
  !Number.isSafeInteger(pdRetentionDays) ||
  pdRetentionDays < 1 ||
  pdRetentionDays > 36500
)
  throw new Error('Environment: PD_RETENTION_DAYS must be an integer between 1 and 36500.');
const cronValue = process.env.CRON_ENABLED ?? 'true';
if (!['true', 'false'].includes(cronValue))
  throw new Error('Environment: CRON_ENABLED must be true or false.');

export const env = {
  pdRetentionDays,
  cronEnabled: cronValue === 'true',
  hh: {
    clientId: process.env.HH_CLIENT_ID?.trim() ?? '',
    clientSecret: process.env.HH_CLIENT_SECRET?.trim() ?? '',
    accessToken: process.env.HH_ACCESS_TOKEN?.trim() ?? '',
    userAgent: process.env.HH_USER_AGENT?.trim() || 'HRPortal/0.1 (admin@example.test)',
  },
  jwtSecret,
  jwtTtlSeconds,
  databaseUrl,
  port,
  corsOrigins: [...new Set(['http://localhost:3000', ...(corsOrigin ? [corsOrigin] : [])])],
};
