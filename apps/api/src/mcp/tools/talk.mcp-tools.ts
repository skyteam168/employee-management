import { z } from 'zod';
import type { TalkQueryDto } from '../../modules/talk/dto/talk.dto';
import { TalkService } from '../../modules/talk/talk.service';
import type { McpToolHandler } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import { SCHEMA, defineTool, zDate, zKeyword, zPage, zPageSize, zUuid } from './tool.helper';

/** 保密级别（与 talk.dto.ts 的 SECRECY 一致） */
const SECRECY = ['NORMAL', 'INTERNAL', 'CONFIDENTIAL'] as const;

/**
 * talk 组只读工具（M5-02）：talk.list。
 * 谈话内容涉及隐私（def.sensitive = true），未授权 allowSensitive 的客户端在网关层就被 9102 拦下。
 */
export function createTalkMcpTools(
  deps: { talk: TalkService },
  requestAuth: McpRequestAuthService,
): McpToolHandler[] {
  const list = defineTool(
    {
      name: 'talk.list',
      inputSchema: {
        type: 'object',
        properties: {
          employeeId: SCHEMA.uuid('被谈话员工 id'),
          deptId: SCHEMA.uuid('部门 id（与数据范围取交集）'),
          type: SCHEMA.text('谈话类型，取字典 talk_type 的 itemKey', 30),
          secrecy: {
            type: 'string',
            enum: [...SECRECY],
            description: '保密级别：NORMAL / INTERNAL / CONFIDENTIAL',
          },
          from: SCHEMA.date('谈话日期起（含）'),
          to: SCHEMA.date('谈话日期止（含）'),
          keyword: SCHEMA.text('主题 / 员工工号姓名 模糊检索', 60),
          page: SCHEMA.page,
          pageSize: { ...SCHEMA.pageSize, maximum: 100, description: '每页条数（默认 20，上限 100）' },
        },
        additionalProperties: false,
      },
      schema: z
        .object({
          employeeId: zUuid.optional(),
          deptId: zUuid.optional(),
          type: zKeyword(30),
          secrecy: z.enum(SECRECY).optional(),
          from: zDate.optional(),
          to: zDate.optional(),
          keyword: zKeyword(60),
          page: zPage,
          pageSize: zPageSize(100),
        })
        .refine((value) => !value.from || !value.to || value.from <= value.to, {
          message: 'from 不能晚于 to',
        }),
      async call(args, _ctx, auth) {
        const query: TalkQueryDto = {
          employeeId: args.employeeId,
          deptId: args.deptId,
          type: args.type,
          secrecy: args.secrecy,
          from: args.from,
          to: args.to,
          keyword: args.keyword,
          page: args.page,
          pageSize: args.pageSize,
        };
        const result = await deps.talk.list(auth, query);
        return { payload: result, resultCount: result.items.length };
      },
    },
    requestAuth,
  );

  return [list];
}