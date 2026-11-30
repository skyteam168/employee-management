import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ERRORS } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { IS_PUBLIC_KEY, PASSWORD_CHANGE_ALLOWED_KEY, TRACE_ID_HEADER } from '../constants';
import { AccessService } from '../access/access.service';
import type { RequestAuth } from '../context/auth-context';

interface AccessTokenPayload {
  sub: string;
  username: string;
  type: 'access';
  /** M6-30-5：令牌版本（上线前签发的旧令牌没有此字段，按 0 处理，部署不踢人） */
  tv?: number;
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
 * 认证失败统一抛 AUTH_TOKEN_INVALID(401)，不区分「token 错」「用户不存在」「已停用」「令牌已吊销」。
 * M6-30-5：每次请求都会通过 AccessService 取库里的 tokenVersion，账号被停用 / 离职即立刻失效。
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
    // M6-30-5：账号不存在 / 已软删除 / 已停用（resolve 只查 status=1）一律按令牌失效处理，
    // 返回 401 让前端清本地令牌并回登录页；登录与 refresh 仍用 403「账号已停用」给出具体原因。
    if (!principal) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);

    // M6-30-5：令牌版本比对。登出 / 停用 / 重置口令 / 员工离职会把 sys_user.tokenVersion +1，
    // 旧 access 令牌的 tv 与库内不一致即失效（不等 8h 自然过期）。
    // 缓存在 AccessService 里只有 60s，递增版本的地方都会调用 invalidate，所以停用后下一次请求就会拦。
    if ((payload.tv ?? 0) !== principal.tokenVersion) {
      throw new BizException(ERRORS.AUTH_TOKEN_INVALID);
    }

    // M6-30-6：首次登录待改密时，除改密 / 登出 / me（带 @AllowPasswordChangePending）
    // 外一律拦下。前端会跳改密页，这里保证直接调接口也绕不过。
    if (principal.mustChangePassword) {
      const changeAllowed = this.reflector.getAllAndOverride<boolean>(PASSWORD_CHANGE_ALLOWED_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (!changeAllowed) throw new BizException(ERRORS.AUTH_PASSWORD_CHANGE_REQUIRED);
    }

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