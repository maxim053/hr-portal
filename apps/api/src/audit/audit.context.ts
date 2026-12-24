import { AsyncLocalStorage } from 'node:async_hooks';
export const auditContext = new AsyncLocalStorage<{ userId?: string; ip?: string }>();
