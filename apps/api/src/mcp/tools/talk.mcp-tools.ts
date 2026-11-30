import { z } from 'zod';
import type { CreateTalkDto, TalkQueryDto } from '../../modules/talk/dto/talk.dto';
import type { EmployeeService } from '../../modules/employee/employee.service';
import { TalkService } from '../../modules/talk/talk.service';
import type { McpToolHandler } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import { SCHEMA, compactResult, defineTool, emptyResultContext, zDate, zFields, zKeyword, zPage, zPageSize, zUuid, zView } from './tool.helper';
import type { McpScopeSummaryService } from '../mcp-scope-summary.service';

/** 保密级别（与 talk.dto.ts 的 SECRECY 一致） */
const SECRECY = ['NORMAL', 'INTERNAL', 'CONFIDENTIAL'] as const;

/**
 * talk 组只读工具（M5-02）：talk.list。
 * 谈话内容涉及隐私（def.sensitive = true），未授权 allowSensitive 的客户端在网关层就被 9102 拦下。
 */
export function createTalkMcpTools(
  deps: { talk: TalkService; employees: EmployeeService; scopeSummary: McpScopeSummaryService },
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
          fields: SCHEMA.fields,
          view: SCHEMA.view,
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
          fields: zFields,
          view: zView,
        })
        .refine((value) => !value.from || !value.to || value.from <= value.to, {
          message: 'from 不能晚于 to',
        }),
      async call(args, ctx, auth) {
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
        const { items, ...rest } = result;
        let payload = compactResult(
          rest as unknown as Record<string, unknown>,
          items as unknown as Record<string, unknown>[],
          {
            rowsKey: 'items',
            fields: args.fields,
            view: args.view,
            summaryFields: [
              'id',
              'employeeNo',
              'employeeName',
              'deptNameZh',
              'talkAt',
              'type',
              'typeLabelZh',
              'secrecy',
              'topic',
              'talkerName',
              'attachmentCount',
            ],
          },
        );
        // M6-22（⑪）：0 命中时补数据范围
        if (result.total === 0) {
          payload = emptyResultContext(payload, await deps.scopeSummary.summarize(auth.scope), ctx.locale, {
            subject: '谈话记录',
          });
        }
        return { payload, resultCount: items.length };
      },
    },
    requestAuth,
  );

  const create = defineTool(
    {
      name: 'talk.create',
      requiredPermissions: ['talk:record:create'],
      inputSchema: {
        type: 'object',
        properties: {
          employeeId: SCHEMA.uuid('被谈话员工 id'),
          talkAt: SCHEMA.date('谈话日期'),
          type: SCHEMA.text('谈话类型，取字典 talk_type 的 itemKey', 30),
          secrecy: {
            type: 'string',
            enum: [...SECRECY],
            description: '保密级别：NORMAL / INTERNAL / CONFIDENTIAL（默认 NORMAL）',
          },
          topic: SCHEMA.text('谈话主题', 255),
          content: SCHEMA.text('谈话正文（可选，不参与确认摘要，只给字数）', 20000),
          participants: {
            type: 'array',
            maxItems: 20,
            description: '参与人（可选），role 取 TALKER / PARTICIPANT / RECORDER',
            items: {
              type: 'object',
              properties: {
                role: { type: 'string', enum: ['TALKER', 'PARTICIPANT', 'RECORDER'] },
                name: SCHEMA.text('参与人姓名', 64),
                employeeId: SCHEMA.uuid('参与人员工 id（可选）'),
                userId: SCHEMA.uuid('参与人账号 id（可选）'),
              },
              required: ['role', 'name'],
              additionalProperties: false,
            },
          },
          confirm_token: {
            type: 'string',
            maxLength: 100,
            description: '两步确认令牌：首调不填，收到 9103 后带确认令牌 + 同样的入参再次调用',
          },
        },
        required: ['employeeId', 'talkAt', 'type', 'topic'],
        additionalProperties: false,
      },
      schema: z.object({
        employeeId: zUuid,
        talkAt: zDate,
        type: z.string().trim().min(1).max(30),
        secrecy: z.enum(SECRECY).optional(),
        topic: z.string().trim().min(1).max(255),
        content: z.string().trim().max(20000).optional(),
        participants: z
          .array(
            z.object({
              role: z.enum(['TALKER', 'PARTICIPANT', 'RECORDER']),
              name: z.string().trim().min(1).max(64),
              employeeId: zUuid.optional(),
              userId: zUuid.optional(),
            }),
          )
          .max(20)
          .optional(),
        confirm_token: z.string().trim().max(100).optional(),
      }),
      async describe(args, auth) {
        const employee = await deps.employees.detail(args.employeeId, auth);
        const who = `${employee.displayName}（${employee.employeeNo}${employee.deptName ? ' / ' + employee.deptName : ''}）`;
        const items = [
          { label: '被谈话人', value: who },
          { label: '谈话日期', value: args.talkAt },
          { label: '谈话类型', value: args.type },
          { label: '保密级别', value: args.secrecy ?? 'NORMAL' },
          { label: '主题', value: args.topic },
          {
            label: '正文',
            value: args.content ? `共 ${args.content.length} 字（摘要不展示内容）` : '未填写',
          },
          {
            label: '参与人',
            value: args.participants?.length
              ? `${args.participants.length} 人：${args.participants.map((p) => p.name).join('、')}`
              : '无',
          },
        ];
        return {
          title: `新建谈话记录 · ${employee.displayName}（${employee.employeeNo}）`,
          items,
          warning: '确认后将立即写入谈话记录，不可由 Agent 撤回；如内容不正确请改参数后重新调用。',
        };
      },
      async call(args, _ctx, auth) {
        const dto: CreateTalkDto = {
          employeeId: args.employeeId,
          talkAt: args.talkAt,
          type: args.type,
          secrecy: args.secrecy,
          topic: args.topic,
          content: args.content,
          participants: args.participants,
        };
        const detail = await deps.talk.create(auth, dto);
        return { payload: detail, resultCount: 1 };
      },
    },
    requestAuth,
  );

  return [list, create];
}