import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { ERRORS, type CurrentUser, type LoginResult } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { AuditService } from '../../core/audit/audit.service';
import { AccessService } from '../../core/access/access.service';
import type { AuthPrincipal, RequestAuth } from '../../core/context/auth-context';
import { AuthRepository } from './auth.repository';
import { TokenService } from './token.service';
import type { ChangePasswordDto, LoginDto } from './dto/auth.dto';

const MAX_LOGIN_FAILS = 5;
const LOCK_MINUTES = 15;

/**
 * 认证用例（rule.md §4.1）。Controller/MCP 共用本层，禁止在适配器里写业务。
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly tokenService: TokenService,
    private readonly accessService: AccessService,
    private readonly auditService: AuditService,
  ) {}

  async login(
    dto: LoginDto,
    meta: { ip: string | null; userAgent: string | null; traceId: string },
  ): Promise<LoginResult> {
    const user = await this.repo.findByUsername(dto.username);
    const base = {
      module: 'auth',
      action: 'login',
      username: dto.username,
      ip: meta.ip,
      userAgent: meta.userAgent,
      traceId: meta.traceId,
      method: 'POST',
      path: '/api/v1/auth/login',
    };

    if (!user) {
      await this.auditService.write({ ...base, success: false, errorCode: ERRORS.AUTH_INVALID_CREDENTIALS.code });
      throw new BizException(ERRORS.AUTH_INVALID_CREDENTIALS);
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      await this.auditService.write({
        ...base,
        userId: user.id,
        success: false,
        errorCode: ERRORS.AUTH_ACCOUNT_LOCKED.code,
      });
      throw new BizException(ERRORS.AUTH_ACCOUNT_LOCKED);
    }

    const matched = await bcrypt.compare(dto.password, user.password);
    if (!matched) {
      const failCount = user.loginFailCount + 1;
      const lockedUntil =
        failCount >= MAX_LOGIN_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
      await this.repo.markLoginFailure(user.id, failCount, lockedUntil);
      await this.auditService.write({
        ...base,
        userId: user.id,
        success: false,
        errorCode: ERRORS.AUTH_INVALID_CREDENTIALS.code,
      });
      throw new BizException(
        lockedUntil ? ERRORS.AUTH_ACCOUNT_LOCKED : ERRORS.AUTH_INVALID_CREDENTIALS,
        `failCount=${failCount}`,
      );
    }

    if (user.status !== 1) {
      await this.auditService.write({
        ...base,
        userId: user.id,
        success: false,
        errorCode: ERRORS.AUTH_ACCOUNT_DISABLED.code,
      });
      throw new BizException(ERRORS.AUTH_ACCOUNT_DISABLED);
    }

    await this.repo.markLoginSuccess(user.id);
    this.accessService.invalidate(user.id);
    const principal = await this.accessService.resolve(user.id);
    if (!principal) throw new BizException(ERRORS.AUTH_ACCOUNT_DISABLED);

    const [accessToken, refreshToken] = await Promise.all([
      this.tokenService.signAccessToken(user.id, user.username),
      this.tokenService.signRefreshToken(user.id, user.username),
    ]);

    await this.auditService.write({ ...base, userId: user.id, success: true });

    return {
      accessToken,
      refreshToken,
      user: this.toCurrentUser(principal),
      mustChangePassword: user.mustChangePassword,
    };
  }

  async refresh(refreshToken: string): Promise<LoginResult> {
    const payload = await this.tokenService.verifyRefreshToken(refreshToken);
    const user = await this.repo.findById(payload.sub);
    if (!user) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);
    if (user.status !== 1) throw new BizException(ERRORS.AUTH_ACCOUNT_DISABLED);

    const principal = await this.accessService.resolve(user.id);
    if (!principal) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);

    const [accessToken, newRefreshToken] = await Promise.all([
      this.tokenService.signAccessToken(user.id, user.username),
      this.tokenService.signRefreshToken(user.id, user.username),
    ]);

    return {
      accessToken,
      refreshToken: newRefreshToken,
      user: this.toCurrentUser(principal),
      mustChangePassword: user.mustChangePassword,
    };
  }

  me(auth: RequestAuth): CurrentUser {
    return this.toCurrentUser(auth);
  }

  async changePassword(auth: RequestAuth, dto: ChangePasswordDto): Promise<{ changed: true }> {
    const user = await this.repo.findById(auth.userId);
    if (!user) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);

    const matched = await bcrypt.compare(dto.oldPassword, user.password);
    if (!matched) throw new BizException(ERRORS.AUTH_INVALID_CREDENTIALS, 'old password mismatch');

    if (await bcrypt.compare(dto.newPassword, user.password)) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, '新密码不能与原密码相同');
    }

    const hash = await bcrypt.hash(dto.newPassword, 10);
    await this.repo.updatePassword(user.id, hash);
    this.accessService.invalidate(user.id);
    await this.auditService.write({
      module: 'auth',
      action: 'change-password',
      userId: user.id,
      username: user.username,
      success: true,
      traceId: auth.traceId,
      method: 'POST',
      path: '/api/v1/auth/change-password',
      ip: auth.ip,
      userAgent: auth.userAgent,
    });
    return { changed: true };
  }

  async logout(auth: RequestAuth): Promise<{ loggedOut: true }> {
    // 无状态 JWT：前端丢弃令牌即可；此处仅留审计痕迹，便于安全排查
    await this.auditService.write({
      module: 'auth',
      action: 'logout',
      userId: auth.userId,
      username: auth.username,
      success: true,
      traceId: auth.traceId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      method: 'POST',
      path: '/api/v1/auth/logout',
    });
    return { loggedOut: true };
  }

  private toCurrentUser(principal: AuthPrincipal): CurrentUser {
    return {
      id: principal.userId,
      username: principal.username,
      displayName: principal.displayName,
      employeeId: principal.employeeId,
      roles: principal.roles,
      permissions: principal.permissions,
      dataScopes: principal.dataScopes,
      scopedDeptIds: principal.scope.all ? undefined : principal.scope.deptIds,
    };
  }
}