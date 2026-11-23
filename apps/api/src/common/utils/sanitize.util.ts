/**
 * 审计日志入参脱敏（rule.md §9.4）：密码、令牌、证件号等一律不落库原文。
 */
const SENSITIVE_KEY = /pass(word)?|secret|token|idcard|id_card|bank|account/i;

export function sanitizePayload(input: unknown, depth = 0): unknown {
  if (input === null || input === undefined) return input;
  if (depth > 4) return '[depth-limit]';
  if (Array.isArray(input)) {
    return input.slice(0, 20).map((item) => sanitizePayload(item, depth + 1));
  }
  if (typeof input === 'object') {
    const source = input as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(source)) {
      if (SENSITIVE_KEY.test(key)) {
        result[key] = '***';
      } else if (typeof value === 'string' && value.length > 200) {
        result[key] = `${value.slice(0, 200)}...`;
      } else {
        result[key] = sanitizePayload(value, depth + 1);
      }
    }
    return result;
  }
  return input;
}