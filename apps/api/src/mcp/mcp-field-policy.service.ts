import { Injectable } from '@nestjs/common';
import { maskAddress, maskIdCard, maskPhone } from '../common/utils/text.util';

/**
 * Agent 字段策略（M5-04）。
 *
 * 设计要点（口径已由领导 2026-11-27 确认）：
 * ① **Agent 一律拿掩码**：MCP 身份在 `McpRequestAuthService` 里带 `forceSensitiveMask=true`，
 *    `FieldMaskService.canViewSensitive()` 直接返回 false，不再继承主体账号的 `employee:sensitive:read`；
 * ② 身份证在 Agent 侧形态为 `****2345`（`idCardNoMask`，保留后 4 位）；
 * ③ 网关对返回体再做一次**幂等兜底掩码 + 扫描**，任何新工具都不可能漏（哪怕 Service 忘了脱敏）；
 * ④ 入参摘要只留键名与值摘要，身份证/手机形态就地掩码，密码类键名一律 `***`。
 *
 * 掩码函数均为幂等：对 `090****4001`、`****2345`、`胡志明市***` 再掩一次结果不变，
 * 因此「Service 已掩码 → 网关再兜底」是安全的。
 */
export const AGENT_SENSITIVE_FIELDS = [
  'idCardNo',
  'phone',
  'mobile',
  'homeAddress',
  'permanentAddress',
  'bankAccountNo',
] as const;

/** `idCardNoMask` 是身份证的掩码列，审计时按 `idCardNo` 记账 */
const FIELD_ALIAS: Record<string, string> = { idCardNoMask: 'idCardNo' };

const SENSITIVE_SET = new Set<string>(AGENT_SENSITIVE_FIELDS);
const ALIAS_SET = new Set<string>(Object.keys(FIELD_ALIAS));

/** 递归上限：深度 4 层、数组前 50 项，避免大响应体拖慢调用 */
const MAX_DEPTH = 4;
const MAX_ARRAY_ITEMS = 50;
/** 摘要：单个字符串 32 字符、整份摘要 500 字符 */
const SUMMARY_STRING_LIMIT = 32;
const SUMMARY_TOTAL_LIMIT = 500;
/** 已带掩码的字符串特征（****2345 / 090****4001 / 胡志明市***） */
const MASKED_HINT = /\*{3,}/;
const PHONE_RE = /^0\d{9,10}$/;
/** 越南 CCCD 12 位、中国身份证 18 位（末位可为 X）、旧证件 9–11 位 */
const ID_CARD_RE = /^(\d{9,12}|\d{17}[\dXx])$/;
/** 密码/令牌类键名（注意不能收窄到 `key`，否则会把 `keyword` 误判为密码） */
const SECRET_KEY_RE = /(password|passwd|pwd|secret|token|api_?key|private_?key|access_?key)/i;

export interface ScrubResult<T> {
  payload: T;
  maskedFields: string[];
}

@Injectable()
export class McpFieldPolicyService {
  /** 姓名/电话/身份证等入参的摘要，写 `mcp_call_log.requestSummary` */
  summarizeArgs(args: Record<string, unknown> | undefined): Record<string, unknown> {
    if (!args || typeof args !== 'object') return {};
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(args)) {
      out[key] = this.summarizeValue(key, value);
    }
    const text = safeStringify(out);
    if (text.length <= SUMMARY_TOTAL_LIMIT) return out;
    return { _truncated: true, _summary: `${text.slice(0, SUMMARY_TOTAL_LIMIT)}…` };
  }

  /**
   * 对返回体做幂等兜底掩码，同时收集本次真正被打码的字段名。
   * 不修改入参（返回新对象），未命中敏感字段时返回原引用。
   */
  scrub<T>(payload: T): ScrubResult<T> {
    const found = new Set<string>();
    const walked = this.walk(payload, 0, found) as T;
    // 若返回体自带 maskedFields（如 EmployeeDetail），一并合并
    collectDeclaredFields(payload, found);
    return { payload: walked, maskedFields: [...found].sort() };
  }

  /** 仅扫描不修改（用于只需要审计字段名的场景） */
  collectMaskedFields(payload: unknown): string[] {
    const found = new Set<string>();
    this.walk(payload, 0, found);
    collectDeclaredFields(payload, found);
    return [...found].sort();
  }

  private summarizeValue(key: string, value: unknown): unknown {
    if (value === null || value === undefined) return null;
    if (SECRET_KEY_RE.test(key) && typeof value !== 'number' && typeof value !== 'boolean') return '***';
    if (typeof value === 'string') return this.summarizeString(value);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return `[${value.length}]`;
    if (typeof value === 'object') {
      const keys = Object.keys(value as Record<string, unknown>).slice(0, 8);
      return `{${keys.join(',')}}`;
    }
    return typeof value;
  }

  private summarizeString(value: string): string {
    const trimmed = value.trim();
    if (PHONE_RE.test(trimmed)) return maskPhone(trimmed) ?? '****';
    // 18 位身份证/CCCD、9–12 位证件号：保留后 4 位
    if (ID_CARD_RE.test(trimmed)) return maskIdCard(trimmed) ?? '****';
    if (trimmed.length <= SUMMARY_STRING_LIMIT) return trimmed;
    return `${trimmed.slice(0, SUMMARY_STRING_LIMIT)}…`;
  }

  private walk(node: unknown, depth: number, found: Set<string>): unknown {
    if (node === null || typeof node !== 'object' || depth > MAX_DEPTH) return node;
    if (Array.isArray(node)) {
      return node.slice(0, MAX_ARRAY_ITEMS).map((item) => this.walk(item, depth + 1, found));
    }
    const source = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(source)) {
      const sensitiveKey = SENSITIVE_SET.has(key) || ALIAS_SET.has(key);
      if (sensitiveKey && isPresent(value)) {
        found.add(FIELD_ALIAS[key] ?? key);
        out[key] = typeof value === 'string' ? maskByField(key, value) : value;
        continue;
      }
      out[key] = this.walk(value, depth + 1, found);
    }
    return out;
  }
}

function isPresent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return true;
}

/** 幂等掩码：已带 *** 的原样返回 */
function maskByField(key: string, value: string): string {
  const trimmed = value.trim();
  if (MASKED_HINT.test(trimmed)) return value;
  const realKey = FIELD_ALIAS[key] ?? key;
  switch (realKey) {
    case 'idCardNo':
    case 'bankAccountNo':
      return maskIdCard(trimmed) ?? value;
    case 'phone':
    case 'mobile':
      return maskPhone(trimmed) ?? value;
    case 'homeAddress':
    case 'permanentAddress':
      return maskAddress(trimmed) ?? value;
    default:
      return value;
  }
}

/** 返回体里若自带 `maskedFields: string[]`（员工详情），把它们并入审计 */
function collectDeclaredFields(payload: unknown, found: Set<string>): void {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
  const declared = (payload as Record<string, unknown>).maskedFields;
  if (!Array.isArray(declared)) return;
  for (const name of declared) {
    if (typeof name === 'string' && name.trim()) found.add(name.trim());
  }
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}