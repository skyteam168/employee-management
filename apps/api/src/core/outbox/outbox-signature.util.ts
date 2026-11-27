import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Webhook 签名（M5-06）：signature = hex(HMAC-SHA256(secret, timestamp + "." + rawBody))。
 * 接收方必须对「原始请求体」重算（先 parse 再 stringify 会改变字节），并用 X-Flyknit-Event-Id 做幂等。
 */
export function computeWebhookSignature(
  secret: string,
  timestamp: number | string,
  rawBody: string,
): string {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
}

/** 常数时间比较，供订阅方示例与联调自检使用；时间窗默认 300s */
export function verifyWebhookSignature(params: {
  secret: string;
  timestamp: number | string;
  rawBody: string;
  signature: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): boolean {
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ts = Number(params.timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(now - ts) > (params.toleranceSeconds ?? 300)) return false;

  const expected = Buffer.from(computeWebhookSignature(params.secret, params.timestamp, params.rawBody), 'utf8');
  const received = Buffer.from(params.signature.replace(/^sha256=/, ''), 'utf8');
  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}