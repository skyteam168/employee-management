import { Injectable, Logger } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/**
 * Webhook 签名密钥的生成与加解密（M5-06）。
 * 签名必须还原明文，所以库里存 AES-256-GCM 密文而非哈希：
 * 密文格式 base64(iv).base64(tag).base64(cipher)，与 rule.md §4.4 的字段加密一致。
 *
 * 主密钥优先级：env `WEBHOOK_SECRET_KEY`（64 位十六进制按 hex 用，其它字符串取 sha256）
 * → 回退 env `JWT_SECRET` 派生（只 warn 一次，保证本地可跑；生产必须在 .env 配置独立主密钥）。
 */
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const SECRET_BYTES = 32;

@Injectable()
export class OutboxSecretService {
  private readonly logger = new Logger(OutboxSecretService.name);
  private cachedKey: Buffer | null = null;
  private fallbackWarned = false;

  /** 生成 32 字节随机密钥（base64url，43 字符） */
  generate(): string {
    return randomBytes(SECRET_BYTES).toString('base64url');
  }

  /** 密钥尾 4 位，仅供界面识别，不参与签名 */
  last4(secret: string): string {
    return secret.slice(-4);
  }

  encrypt(plain: string): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, this.resolveKey(), iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      encrypted.toString('base64'),
    ].join('.');
  }

  decrypt(cipherText: string): string {
    const [ivB64, tagB64, dataB64] = cipherText.split('.');
    if (!ivB64 || !tagB64 || !dataB64) {
      throw new Error('Webhook 密钥密文格式不合法');
    }
    const decipher = createDecipheriv(ALGORITHM, this.resolveKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }

  private resolveKey(): Buffer {
    if (this.cachedKey) return this.cachedKey;

    const configured = (process.env.WEBHOOK_SECRET_KEY ?? '').trim();
    if (configured) {
      this.cachedKey = /^[0-9a-fA-F]{64}$/.test(configured)
        ? Buffer.from(configured, 'hex')
        : createHash('sha256').update(configured, 'utf8').digest();
      return this.cachedKey;
    }

    const fallback = (process.env.JWT_SECRET ?? '').trim();
    if (!fallback) {
      throw new Error('WEBHOOK_SECRET_KEY 与 JWT_SECRET 均未配置，无法加解密 Webhook 密钥');
    }
    if (!this.fallbackWarned) {
      this.fallbackWarned = true;
      this.logger.warn(
        'WEBHOOK_SECRET_KEY 未配置，已由 JWT_SECRET 派生主密钥（仅供本地/测试；生产请配置 64 位十六进制 WEBHOOK_SECRET_KEY）',
      );
    }
    this.cachedKey = createHash('sha256').update(`flyknit-webhook:${fallback}`, 'utf8').digest();
    return this.cachedKey;
  }
}