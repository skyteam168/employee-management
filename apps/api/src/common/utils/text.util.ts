/**
 * 越南语与脱敏相关的纯函数工具（无框架依赖，便于单测）。
 */

/** 去声调，用于 nameViNormalized 检索列（rule.md §5.4） */
export function normalizeVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/** 身份证/CCCD：保留后 4 位，形如 ****2345 */
export function maskIdCard(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length <= 4) return '****';
  return `****${trimmed.slice(-4)}`;
}

/** 电话：保留前 3 位与后 4 位，形如 090****4001 */
export function maskPhone(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length <= 7) return '****';
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
}

/** 地址：只保留前 4 个字符 */
export function maskAddress(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 4)}***`;
}

/** 银行账号：保留后 4 位 */
export function maskBankAccount(value: string | null | undefined): string | null {
  return maskIdCard(value);
}