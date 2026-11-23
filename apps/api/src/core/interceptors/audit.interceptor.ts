import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERRORS } from '@em/shared';
import { Observable, tap } from 'rxjs';
import { BizException } from '../../common/exceptions/biz.exception';
import { sanitizePayload } from '../../common/utils/sanitize.util';
import { AUDIT_KEY } from '../constants';
import type { AuditMeta } from '../decorators/audit.decorator';
import type { RequestAuth } from '../context/auth-context';
import { AuditService } from '../audit/audit.service';

interface AuditableRequest {
  method: string;
  originalUrl?: string;
  url?: string;
  body?: unknown;
  params?: Record<string, string>;
  auth?: RequestAuth;
  traceId?: string;
  ip?: string;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * 路由段是复数（/users、/depts），审计模块统一用单数，
 * 否则同一模块会被拆成 user / users 两个筛选项（M0-20 联调发现）。
 */
const MODULE_ALIASES: Record<string, string> = {
  users: 'user',
  roles: 'role',
  depts: 'dept',
  employees: 'employee',
  dicts: 'dict',
  'audit-logs': 'audit',
  agents: 'agent',
  exams: 'exam',
  skills: 'skill',
};

function normalizeModule(segment: string | undefined): string {
  if (!segment) return 'system';
  return MODULE_ALIASES[segment] ?? segment;
}

/**
 * 全局写操作审计（rule.md §9）：POST/PUT/PATCH/DELETE 自动落库，
 * 登录/导出等特殊动作由业务层显式调用 AuditService（避免重复记录 /auth/*）。
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditService: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuditableRequest>();
    const method = request.method?.toUpperCase() ?? 'GET';
    const path = (request.originalUrl ?? request.url ?? '').split('?')[0];

    if (!MUTATING_METHODS.has(method) || path.includes('/auth/')) {
      return next.handle();
    }

    const meta = this.reflector.get<AuditMeta | undefined>(AUDIT_KEY, context.getHandler());
    const segments = path.split('/').filter(Boolean);
    const base = {
      traceId: request.traceId ?? '',
      userId: request.auth?.userId ?? null,
      username: request.auth?.username ?? null,
      module: meta?.module ?? normalizeModule(segments[2]),
      action: meta?.action ?? method.toLowerCase(),
      targetType: normalizeModule(segments[2]) ?? null,
      targetId: request.params?.id ?? null,
      method,
      path,
      ip: request.ip ?? null,
      userAgent: request.auth?.userAgent ?? null,
      payload: sanitizePayload(request.body),
    };
    const startedAt = Date.now();

    return next.handle().pipe(
      tap({
        next: () => {
          void this.auditService.write({
            ...base,
            success: true,
            durationMs: Date.now() - startedAt,
          });
        },
        error: (error: unknown) => {
          void this.auditService.write({
            ...base,
            success: false,
            errorCode: error instanceof BizException ? error.def.code : ERRORS.SYS_INTERNAL.code,
            durationMs: Date.now() - startedAt,
          });
        },
      }),
    );
  }
}