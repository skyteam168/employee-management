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
 * M6-30-6：弱口令黑名单（不区分大小写）。
 * 只收录「一看就不可能是现场自己设的」那批：默认口令、键盘序、连续数字、
 * 与本系统相关的固定串。比较前统一转小写。
 */
const WEAK_PASSWORDS = new Set([
  'admin123',
  'admin1234',
  'admin@123',
  'administrator',
  'password',
  'password1',
  'password12',
  'password123',
  'passw0rd',
  'p@ssw0rd',
  'qwerty123',
  'qwertyuiop',
  '12345678',
  '123456789',
  '1234567890',
  '11111111',
  '88888888',
  'iloveyou',
  'letmein1',
  'welcome1',
  'welcome123',
  'changeme',
  'test1234',
  'hr123456',
  'worker123',
  'employee1',
  'flyknit1',
  'flyknit123',
  'sz123456',
]);

/**
 * M6-30-6：弱口令判定。
 * 前置规则（≥8 位且含字母与数字）已由 ChangePasswordDto 校验，这里只查：
 *   ① 命中黑名单；② 包含用户名；③ 包含姓名片段；④ 单一字符重复（如 aaaaaaaa）。
 */
function isWeakPassword(password: string, username: string, displayName: string): boolean {
  const pwd = password.toLowerCase();
  if (WEAK_PASSWORDS.has(pwd)) return true;
  if (/^(.)\1+$/.test(password)) return true;
  const uname = username.trim().toLowerCase();
  if (uname.length >= 3 && pwd.includes(uname)) return true;
  const name = displayName.trim().toLowerCase().replace(/\s+/g, '');
  if (name.length >= 3 && pwd.includes(name)) return true;
  return false;
}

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
      this.tokenService.signAccessToken(user.id, user.username, user.tokenVersion),
      this.tokenService.signRefreshToken(user.id, user.username, user.tokenVersion),
    ]);

    await this.auditService.write({ ...base, userId: user.id, success: true });

    return {
      accessToken,
      refreshToken,
      user: this.toCurrentUser(principal),
      mustChangePassword: principal.mustChangePassword,
    };
  }

  async refresh(refreshToken: string): Promise<LoginResult> {
    const payload = await this.tokenService.verifyRefreshToken(refreshToken);
    const user = await this.repo.findById(payload.sub);
    if (!user) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);
    // M6-30-5：refresh 令牌同样带令牌版本。登出 / 停用 / 重置口令 / 离职都会递增版本，
    // 旧 refresh 到这里直接 401（先比版本再判状态，让「停用」与 access 令牌表现一致；
    // 只有绕过接口直接改库、版本没递增时才落到下面的 403）。
    if ((payload.tv ?? 0) !== user.tokenVersion) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);
    if (user.status !== 1) throw new BizException(ERRORS.AUTH_ACCOUNT_DISABLED);

    const principal = await this.accessService.resolve(user.id);
    if (!principal) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);

    const [accessToken, newRefreshToken] = await Promise.all([
      this.tokenService.signAccessToken(user.id, user.username, user.tokenVersion),
      this.tokenService.signRefreshToken(user.id, user.username, user.tokenVersion),
    ]);

    return {
      accessToken,
      refreshToken: newRefreshToken,
      user: this.toCurrentUser(principal),
      mustChangePassword: principal.mustChangePassword,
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

    if (isWeakPassword(dto.newPassword, user.username, user.displayName)) {
      throw new BizException(ERRORS.AUTH_WEAK_PASSWORD);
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
    // M6-30-5：登出即吊销 —— tokenVersion+1，此前签发的 access / refresh 令牌立刻失效
    // （守卫与 refresh 都比对 tv）；清掉 60s 权限缓存，下一次请求立即拦。
    // 注意：这是「全端退出」语义，同一账号在其它设备上的登录也会一并失效。
    await this.repo.bumpTokenVersion(auth.userId);
    this.accessService.invalidate(auth.userId);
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
      mustChangePassword: principal.mustChangePassword,
    };
  }
}