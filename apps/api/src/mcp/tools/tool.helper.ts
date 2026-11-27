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