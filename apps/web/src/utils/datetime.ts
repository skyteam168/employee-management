/**
 * 时间显示统一入口。
 *
 * 后端返回的是 UTC ISO 字符串（如 2026-11-21T09:35:00.000Z），
 * 以前前端直接 replace('T',' ').slice(0,16) 截断，等于把 UTC 当本地时间显示，
 * 在越南/中国（UTC+7/+8）会整体早 7~8 小时。统一走这里转成本地时区。
 */
const pad = (n: number): string => String(n).padStart(2, '0');

/** 转本地时间字符串，默认 `yyyy-MM-dd HH:mm`；withSeconds 时到秒 */
export function formatDateTime(value?: string | null, withSeconds = false): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    // 后端若已给本地字符串（无时区信息）就原样展示，不要再算一次
    return value.replace('T', ' ').slice(0, withSeconds ? 19 : 16);
  }
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return withSeconds ? `${base}:${pad(d.getSeconds())}` : base;
}

/** 只显示日期 `yyyy-MM-dd` */
export function formatDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 10);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}