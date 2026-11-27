import { z } from 'zod';
import { ERRORS, findMcpTool } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import type { McpCallContext, McpConfirmSummary, McpToolHandler, McpToolResult } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';

/**
 * 业务工具统一的定义方式（M5-02）。
 *
 * - `inputSchema` 是给 Agent 看的 JSON Schema（直接进 tools/list）；
 * - `schema` 是同一份约束的 zod 版本，落地校验用，失败统一 9001（不新增错误码）；
 * - 执行前先用主体账号还原 `RequestAuth`，Service 里的数据范围 / 脱敏照旧生效。
 */
export type McpToolBody<T> = (
  args: T,
  ctx: McpCallContext,
  auth: RequestAuth,
) => Promise<McpToolResult>;

export interface McpToolSpec<T> {
  /** 工具名，必须在 packages/shared/src/mcp-tools.ts 已登记 */
  name: string;
  inputSchema: Record<string, unknown>;
  schema: z.ZodType<T>;
  call: McpToolBody<T>;
  /** M5-05：主体必须具备的功能权限码（网关在发令牌 / 执行前判定） */
  requiredPermissions?: string[];
  /** M5-05：写工具签发令牌前的人读摘要（入参已校验） */
  describe?: (args: T, auth: RequestAuth) => Promise<McpConfirmSummary | null>;
}

export function defineTool<T>(spec: McpToolSpec<T>, requestAuth: McpRequestAuthService): McpToolHandler {
  const def = findMcpTool(spec.name);
  if (!def) throw new Error(`shared 中缺少 ${spec.name} 工具定义`);

  const parse = (args: Record<string, unknown> | undefined): T => {
    const parsed = spec.schema.safeParse(args ?? {});
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(args)'}: ${issue.message}`)
        .join('; ');
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, `${spec.name} ${detail}`);
    }
    return parsed.data;
  };

  return {
    name: def.name,
    def,
    inputSchema: spec.inputSchema,
    requiredPermissions: spec.requiredPermissions,
    ...(spec.describe
      ? {
          async describe(rawArgs: Record<string, unknown>, auth: RequestAuth) {
            return spec.describe!(parse(rawArgs), auth);
          },
        }
      : {}),
    async call(ctx, args) {
      const parsed = parse(args);
      // M5-05：网关已把主体身份提到判定链前段，直接复用；stdio / 直调仍兼容
      const auth = ctx.auth ?? (await requestAuth.resolve(ctx));
      return spec.call(parsed, ctx, auth);
    },
  };
}

/** 常用 JSON Schema 片段，保证 7 个工具的分页 / uuid 描述一致 */
export const SCHEMA = {
  page: { type: 'integer', minimum: 1, default: 1, description: '页码，从 1 开始（默认 1）' },
  pageSize: {
    type: 'integer',
    minimum: 1,
    maximum: 200,
    default: 20,
    description: '每页条数（默认 20，上限 200；部分工具更小）',
  },
  uuid: (description: string) => ({ type: 'string', format: 'uuid', description }),
  fields: {
    type: 'string',
    maxLength: 400,
    description:
      '要返回的字段白名单（逗号分隔，如「employeeNo,displayName,deptNameZh」）；不传则返回全部非空字段',
  },
  date: (description: string) => ({
    type: 'string',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description: `${description}，YYYY-MM-DD`,
  }),
  text: (description: string, maxLength = 60) => ({
    type: 'string',
    maxLength,
    description,
  }),
} as const;

/** 日期（YYYY-MM-DD），与 rule.md §8 的业务日期精度一致 */
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式须为 YYYY-MM-DD');
export const zUuid = z.string().uuid('须为 uuid');
/** 分页：MCP 侧允许字符串数字（Agent 常把数字写成字符串），统一转成整数 */
export const zPage = z.coerce.number().int().min(1).optional();
export const zPageSize = (max = 200) => z.coerce.number().int().min(1).max(max).optional();
/** 可选文本：空串按「不筛选」处理，避免 Agent 传 "" 时查不到数据 */
export const zKeyword = (maxLength = 120) =>
  z
    .string()
    .max(maxLength)
    .optional()
    .transform((value) => (value && value.trim() ? value.trim() : undefined));

/** 字段白名单（M6-20 P0-4）：Agent 可只取需要的字段，避免返回体过大 */
export const zFields = z.string().max(400).optional();

/**
 * M6-20 P0-4：返回体裁剪。
 * 证据：`appraisal.list` 15 条 = 14.2KB、`employee.search` 14 人 = 6.4KB、`election.candidates`
 * 14 人 = 6.4KB，三次都被平台侧截断，Agent 只能去读落盘文件。
 * 做法：①去掉 null / 空串字段；②支持 `fields` 白名单；③按字节预算（默认 8KB）逐行裁剪，
 * 超预算时显式回 `truncated / omittedRows / hint`，让 Agent 知道「还有数据、换个方式取」。
 */
export const RESULT_BUDGET_BYTES = Number(process.env.MCP_RESULT_BUDGET_BYTES ?? 8000);

export interface CompactOptions {
  /** 行数组在返回体里的键名，默认 rows（员工检索 / 考核列表是 items） */
  rowsKey?: string;
  /** 字段白名单（逗号分隔） */
  fields?: string;
  /** 字节预算，默认 RESULT_BUDGET_BYTES */
  maxBytes?: number;
}

function pruneRow<T extends Record<string, unknown>>(
  row: T,
  whitelist?: string[],
): Record<string, unknown> {
  const keys = whitelist ?? Object.keys(row);
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = row[key];
    if (value === undefined || value === null || value === '') continue;
    out[key] = value;
  }
  return out;
}

/** 把分页结果裁到字节预算内；`bytes` 是返回体估算体积，便于 Agent 自行判断是否再分页 */
export function compactResult<T extends Record<string, unknown>>(
  base: Record<string, unknown>,
  rows: T[],
  opts: CompactOptions = {},
): Record<string, unknown> {
  const rowsKey = opts.rowsKey ?? 'rows';
  const maxBytes = opts.maxBytes ?? RESULT_BUDGET_BYTES;
  const whitelist = opts.fields
    ? opts.fields
        .split(',')
        .map((field) => field.trim())
        .filter(Boolean)
    : undefined;
  const pruned = rows.map((row) => pruneRow(row, whitelist));
  const kept: Record<string, unknown>[] = [];
  let bytes = Buffer.byteLength(JSON.stringify(base), 'utf8');
  for (const row of pruned) {
    const size = Buffer.byteLength(JSON.stringify(row), 'utf8') + 1;
    if (bytes + size > maxBytes) break;
    kept.push(row);
    bytes += size;
  }
  const omitted = pruned.length - kept.length;
  const payload: Record<string, unknown> = { ...base, returned: kept.length, [rowsKey]: kept, bytes };
  if (omitted > 0) {
    payload.truncated = true;
    payload.omittedRows = omitted;
    payload.hint = `返回体按 ${maxBytes} 字节预算裁剪，本次省略 ${omitted} 行；可用 fields 精简字段、page/pageSize 翻页，或用 keyword / 时间范围收窄后再取`;
  }
  return payload;
}