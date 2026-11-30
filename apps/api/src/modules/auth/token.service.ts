import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ERRORS } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';

export interface TokenPayload {
  sub: string;
  username: string;
  type: 'access' | 'refresh';
  /** M6-30-5：令牌版本。登出 / 停用 / 重置口令 / 离职时 sys_user.tokenVersion+1，带旧版本的令牌即失效 */
  tv?: number;
}

/**
 * 双令牌（rule.md §4.1）：access 短时（默认 8h），refresh 长时（30d），两个独立密钥。
 * 不使用 passport，避免额外依赖与隐式策略。
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  private accessSecret(): string {
    return this.config.get<string>('JWT_SECRET') ?? '';
  }

  private refreshSecret(): string {
    return this.config.get<string>('JWT_REFRESH_SECRET') ?? '';
  }

  /** jsonwebtoken 的 expiresIn 类型为 ms.StringValue，运行时接受任意 "8h"/"30d"，此处显式收窄 */
  private ttl(value: string | undefined, fallback: string): number {
    return (value ?? fallback) as unknown as number;
  }

  signAccessToken(userId: string, username: string, tokenVersion: number): Promise<string> {
    const payload: TokenPayload = { sub: userId, username, type: 'access', tv: tokenVersion };
    return this.jwtService.signAsync(payload, {
      secret: this.accessSecret(),
      expiresIn: this.ttl(this.config.get<string>('JWT_EXPIRES_IN'), '8h'),
    });
  }

  signRefreshToken(userId: string, username: string, tokenVersion: number): Promise<string> {
    const payload: TokenPayload = { sub: userId, username, type: 'refresh', tv: tokenVersion };
    return this.jwtService.signAsync(payload, {
      secret: this.refreshSecret(),
      expiresIn: this.ttl(this.config.get<string>('JWT_REFRESH_EXPIRES_IN'), '30d'),
    });
  }

  async verifyRefreshToken(token: string): Promise<TokenPayload> {
    try {
      const payload = await this.jwtService.verifyAsync<TokenPayload>(token, {
        secret: this.refreshSecret(),
      });
      if (payload.type !== 'refresh' || !payload.sub) throw new Error('invalid type');
      return payload;
    } catch {
      throw new BizException(ERRORS.AUTH_TOKEN_INVALID);
    }
  }
}