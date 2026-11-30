import { z } from 'zod';
import type { ExamResultQueryDto } from '../../modules/exam-result/dto/exam-result.dto';
import type { ExamKnowledgeHeatmapQueryDto } from '../../modules/exam-analytics/dto/exam-analytics.dto';
import { ExamAnalyticsService } from '../../modules/exam-analytics/exam-analytics.service';
import { ExamResultService } from '../../modules/exam-result/exam-result.service';
import type { McpToolHandler } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import { SCHEMA, defineTool, emptyResultContext, zDate, zUuid } from './tool.helper';
import type { McpScopeSummaryService } from '../mcp-scope-summary.service';

/** 趋势粒度（与 exam-result.dto.ts 的 RESULT_GRANULARITIES 一致） */
const GRANULARITY = ['day', 'week'] as const;

/** 知识点汇总排序（M6-21 P1-⑧） */
const KP_ORDER = ['scoreRate', 'correctRate', 'questionCount', 'code'] as const;

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * exam 组只读工具（M5-02 / M6-21）：
 * - `exam.result_summary`：成绩统计，M6-21 按 P1-⑨ 把 maxScore / minScore 改名为
 *   highestStudentScore / lowestStudentScore，并补 fullScore、coverage、dataHint（P1-⑭，0 数据也有可读结论）；
 * - `exam.kp_summary`：知识点掌握汇总（P1-⑧），口径复用 M4-02 热力图，明确「本系统无工序维度」。
 */
export function createExamMcpTools(
  deps: {
    results: ExamResultService;
    analytics: ExamAnalyticsService;
    scopeSummary: McpScopeSummaryService;
  },
  requestAuth: McpRequestAuthService,
): McpToolHandler[] {
  const resultSummary = defineTool(
    {
      name: 'exam.result_summary',
      inputSchema: {
        type: 'object',
        properties: {
          from: SCHEMA.date('成绩发布时间起（不传默认近 90 天）'),
          to: SCHEMA.date('成绩发布时间止（含当日）'),
          taskId: SCHEMA.uuid('限定某场考试任务'),
          deptId: SCHEMA.uuid('部门 / 车间 id（子树语义，受数据范围约束）'),
          positionId: SCHEMA.uuid('岗位 id'),
          granularity: {
            type: 'string',
            enum: [...GRANULARITY],
            description: '趋势粒度：day / week（不传按区间长度自动判定）',
          },
        },
        additionalProperties: false,
      },
      schema: z
        .object({
          from: zDate.optional(),
          to: zDate.optional(),
          taskId: zUuid.optional(),
          deptId: zUuid.optional(),
          positionId: zUuid.optional(),
          granularity: z.enum(GRANULARITY).optional(),
        })
        .refine((value) => !value.from || !value.to || value.from <= value.to, {
          message: 'from 不能晚于 to',
        }),
      async call(args, _ctx, auth) {
        const query: ExamResultQueryDto = {
          from: args.from,
          to: args.to,
          taskId: args.taskId,
          deptId: args.deptId,
          positionId: args.positionId,
          granularity: args.granularity,
        };
        const summary = await deps.results.summary(query, auth);
        const { maxScore, minScore, ...kpiRest } = summary.kpi;

        // 满分：只有一场考试时给确定值；多场时按任务各自满分（byTask[].totalScore），不给单一值以免误导
        const fullScores = [...new Set(summary.byTask.map((task) => task.totalScore))];
        const fullScore = fullScores.length === 1 ? fullScores[0] : null;

        const participantCount = summary.kpi.participantCount;
        const attemptedCount = summary.kpi.attemptedCount;
        const publishedCount = summary.kpi.publishedCount;
        const coverage = {
          participantCount,
          attemptedCount,
          publishedCount,
          missingAttemptCount: Math.max(participantCount - attemptedCount, 0),
          unpublishedCount: summary.kpi.pendingPublishCount,
          attendanceRate: summary.kpi.attendanceRate,
          publishRate: attemptedCount === 0 ? 0 : round2((publishedCount / attemptedCount) * 100),
          note:
            participantCount === 0
              ? '区间内没有应考人快照：请放宽 from/to 或去掉 deptId/taskId 再看，不是接口出错'
              : '应考人数取参与人快照去重；实考含未发布交卷；已发布成绩才计入通过率与均分',
        };

        const payload = {
          range: summary.range,
          kpi: {
            ...kpiRest,
            highestStudentScore: maxScore,
            lowestStudentScore: minScore,
          },
          fullScore,
          paperFullScore: fullScore,
          fullScoreNote:
            fullScore === null
              ? '区间内有多场考试且满分不同，各场满分见 byTask[].totalScore'
              : '区间内单场考试，fullScore 为该卷满分',
          distribution: summary.distribution,
          trend: summary.trend,
          byTask: summary.byTask,
          coverage,
          dataHint:
            participantCount === 0 && publishedCount === 0
              ? '本区间 0 条成绩：按 coverage 已说明应考/实考/已发布均为 0，可放宽时间范围或换筛选条件'
              : undefined,
        };
        // M6-22（⑪）：应考与已发布都为 0 时补数据范围，区分「本区间真没考」与「超出范围」
        const empty = participantCount === 0 && publishedCount === 0;
        return {
          payload: empty
            ? emptyResultContext(payload, await deps.scopeSummary.summarize(auth.scope), _ctx.locale, {
                subject: '考试成绩',
              })
            : payload,
          resultCount: summary.byTask.length,
        };
      },
    },
    requestAuth,
  );

  const kpSummary = defineTool(
    {
      name: 'exam.kp_summary',
      inputSchema: {
        type: 'object',
        properties: {
          from: SCHEMA.date('成绩发布时间起（不传默认近 90 天）'),
          to: SCHEMA.date('成绩发布时间止（含当日）'),
          taskId: SCHEMA.uuid('限定某场考试任务'),
          deptId: SCHEMA.uuid('部门 / 车间 id（子树语义，受数据范围约束）'),
          positionId: SCHEMA.uuid('岗位 id'),
          minSample: {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            description: '样本充足阈值（作答明细条数，默认 3）',
          },
          orderBy: {
            type: 'string',
            enum: [...KP_ORDER],
            description: '排序：scoreRate 得分率升序（默认，最薄弱在前）/ correctRate 全对率升序 / questionCount / code',
          },
          onlySampleEnough: {
            type: 'boolean',
            description: '只看样本充足的知识点（默认 false，样本不足会标注 sampleEnough=false）',
          },
          limit: { type: 'integer', minimum: 1, maximum: 50, description: '返回条数上限，默认 20' },
        },
        additionalProperties: false,
      },
      schema: z
        .object({
          from: zDate.optional(),
          to: zDate.optional(),
          taskId: zUuid.optional(),
          deptId: zUuid.optional(),
          positionId: zUuid.optional(),
          minSample: z.number().int().min(1).max(100).optional(),
          orderBy: z.enum(KP_ORDER).optional(),
          onlySampleEnough: z.boolean().optional(),
          limit: z.number().int().min(1).max(50).optional(),
        })
        .refine((value) => !value.from || !value.to || value.from <= value.to, {
          message: 'from 不能晚于 to',
        }),
      async call(args, _ctx, auth) {
        const query: ExamKnowledgeHeatmapQueryDto = {
          from: args.from,
          to: args.to,
          taskId: args.taskId,
          deptId: args.deptId,
          positionId: args.positionId,
          minSample: args.minSample,
          dimension: 'dept',
        };
        const heatmap = await deps.analytics.knowledgeHeatmap(query, auth);

        const mapped = heatmap.rows.map((row) => ({
          knowledgePointId: row.knowledgePointId,
          knowledgePointCode: row.code,
          code: row.code,
          nameZh: row.nameZh,
          nameVi: row.nameVi,
          questionCount: row.questionCount,
          answeredCount: row.answeredCount,
          avgScoreRate: row.scoreRate,
          masteryRate: row.correctRate,
          sampleEnough: row.sampleEnough,
        }));
        const filtered = args.onlySampleEnough
          ? mapped.filter((row) => row.sampleEnough)
          : mapped;
        const orderBy = args.orderBy ?? 'scoreRate';
        const sorted = filtered.slice().sort((a, b) => {
          if (orderBy === 'code') return a.code.localeCompare(b.code);
          if (orderBy === 'questionCount') return b.questionCount - a.questionCount;
          if (orderBy === 'correctRate') return a.masteryRate - b.masteryRate;
          return a.avgScoreRate - b.avgScoreRate;
        });
        const limit = args.limit ?? 20;
        const rows = sorted.slice(0, limit);

        const payload = {
          range: heatmap.range,
          minSample: heatmap.minSample,
          kpi: heatmap.kpi,
          rows,
          truncated: sorted.length > rows.length,
          totalMatched: sorted.length,
          metricNote: {
            avgScoreRate: '该知识点所有作答明细的得分率 = 得分和 ÷ 满分和（%）',
            masteryRate: '全对率 = 作答全对的明细条数 ÷ 作答明细条数（%）',
            passRate: '及格率按整卷判定，本系统不在知识点粒度保存，请用 exam.result_summary 的 passRate',
          },
          dimensionNote:
            '本系统没有「工序」维度：岗位只有平车工 / 锁边工 / 裁剪工 / 质检员 / 班组长，业务上说的工序请映射为知识点（knowledgePointCode，如编织 = KP-2026-001）',
          emptyHint:
            rows.length === 0
              ? `区间内没有带知识点标签的作答明细（题库可用题 ${heatmap.kpi.questionCount} 道，已打标签 ${heatmap.kpi.taggedQuestionCount} 道）：可放宽区间或去掉筛选条件`
              : undefined,
        };
        return { payload, resultCount: rows.length };
      },
    },
    requestAuth,
  );

  return [resultSummary, kpSummary];
}