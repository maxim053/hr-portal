import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, defer, lastValueFrom } from 'rxjs';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import { auditContext } from './audit.context';
import { AuditService } from './audit.service';
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return defer(() =>
      auditContext.run({ userId: request.user?.id, ip: request.ip }, async () => {
        const route = request.route?.path as string | undefined;
        const started =
          request.method === 'POST' &&
          (route?.startsWith('/api/import/') || route === '/api/integrations/:channel/sync');
        if (started)
          await this.audit.log({
            entityType: route?.includes('/import/') ? 'import' : 'integration',
            action: route?.includes('/import/') ? 'import_started' : 'sync_started',
          });
        try {
          const result = await lastValueFrom(next.handle());
          if (route === '/api/auth/login')
            await this.audit.log({
              entityType: 'user',
              entityId: result.user.id,
              userId: result.user.id,
              action: 'login',
            });
          if (route === '/api/auth/logout')
            await this.audit.log({
              entityType: 'user',
              entityId: request.user.id,
              action: 'logout',
            });
          if (started)
            await this.audit.log({
              entityType: route?.includes('/import/') ? 'import' : 'integration',
              action: route?.includes('/import/') ? 'import_finished' : 'sync_finished',
            });
          return result;
        } catch (error) {
          if (route === '/api/auth/login')
            await this.audit.log({ entityType: 'user', action: 'login_failed', userId: null });
          if (started)
            await this.audit.log({
              entityType: route?.includes('/import/') ? 'import' : 'integration',
              action: route?.includes('/import/') ? 'import_failed' : 'sync_failed',
            });
          throw error;
        }
      }),
    );
  }
}
