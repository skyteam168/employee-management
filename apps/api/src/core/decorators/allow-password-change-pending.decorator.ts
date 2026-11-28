import { SetMetadata } from '@nestjs/common';
import { PASSWORD_CHANGE_ALLOWED_KEY } from '../constants';

/**
 * M6-30-6：标记「账号处于待改密状态（mustChangePassword=true）时仍允许访问」的接口。
 *
 * 目前只有三个接口放行：
 *   · POST /auth/change-password（不改密就没法解锁，必须放行）
 *   · POST /auth/logout（要允许用户退出）
 *   · GET  /auth/me（前端刷新后要靠它拿回待改密状态）
 *
 * 其余接口一律由 JwtAuthGuard 抛 AUTH_PASSWORD_CHANGE_REQUIRED（1007）。
 * 这样即使有人拿到 token 直接调接口，也绕不过强制改密。
 */
export const AllowPasswordChangePending = () => SetMetadata(PASSWORD_CHANGE_ALLOWED_KEY, true);