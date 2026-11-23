import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ERRORS } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { IS_PUBLIC_KEY, TRACE_ID_HEADER } from '../constants';
import { AccessService } from '../access/access.service';
import type { RequestAuth } from '../context/auth-context';

interface AccessTokenPayload {
  sub: string;
  username: string;
  type: 'access';
}

interface RawRequest {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  auth?: RequestAuth;
  traceId?: string;
}

/**
 * 全局认证守卫（rule.md §4.1）：校验 Bearer Token → 加载权限与数据范围 → 写入 request.auth。
 * 认证失败统一抛 AUTH_TOKEN_INVALID，不区分「token 错」与「用户不存在」。
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly accessService: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<RawRequest>();
    const header = request.headers.authorization;
    const raw = Array.isArray(header) ? header[0] : header;
    if (!raw || !raw.startsWith('Bearer ')) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(raw.slice(7));
    } catch {
      throw new BizException(ERRORS.AUTH_TOKEN_INVALID);
    }
    if (payload.type !== 'access' || !payload.sub) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);

    const principal = await this.accessService.resolve(payload.sub);
    if (!principal) throw new BizException(ERRORS.AUTH_ACCOUNT_DISABLED);

    const traceHeader = request.headers[TRACE_ID_HEADER];
    request.auth = {
      ...principal,
      traceId: (Array.isArray(traceHeader) ? traceHeader[0] : traceHeader) ?? request.traceId ?? '',
      ip: request.ip ?? null,
      userAgent: (Array.isArray(request.headers['user-agent'])
        ? request.headers['user-agent'][0]
        : request.headers['user-agent']) ?? null,
    };
    return true;
  }
}