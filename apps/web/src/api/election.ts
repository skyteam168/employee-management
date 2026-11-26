/** 评选批次 / 资格门槛 / 候选池接口（M4-04，rule.md §7.7：URL 只在本文件出现） */
import type {
  ElectionCandidatePage,
  ElectionDetail,
  ElectionListPage,
  ElectionObjectionPage,
  ElectionObjectionRow,
  ElectionResult,
  ElectionRule,
  ElectionScoringConfig,
  ElectionScoringOverview,
  ElectionScreeningSummary,
  ElectionStatus,
  ElectionTermPage,
  ElectionVoteBoard,
  ElectionVoteBoardSummary,
  ElectionVoteInput,
  ElectionVoteSubmitResult,
} from '@em/shared';
import { currentLocale } from '@/locales';
import { http, request } from './http';

export interface ElectionListQuery {
  page?: number;
  pageSize?: number;
  /** 评选年度 2000–2100 */
  year?: number;
  status?: ElectionStatus;
  /** 批次编号 / 名称关键字 */
  keyword?: string;
}

export interface ElectionCreateBody {
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  year: number;
  /** 资格基准日 YYYY-MM-DD */
  baseDate: string;
  /** 评选范围（含子树），null = 全厂 */
  scopeDeptId?: string | null;
  /** 岗位范围，空 = 不限岗位 */
  positionIds?: string[];
  remark?: string | null;
  /** 门槛规则，缺省由后端补默认值 */
  rules?: ElectionRule[];
}

export type ElectionUpdateBody = Partial<ElectionCreateBody>;

export interface ElectionCandidateQuery {
  page?: number;
  pageSize?: number;
  /** all（默认）/ true 只看通过 / false 只看淘汰 */
  eligible?: 'all' | 'true' | 'false';
  /** 工号 / 姓名关键字 */
  keyword?: string;
}

export interface ElectionTermQuery {
  page?: number;
  pageSize?: number;
  status?: string;
  year?: number;
  employeeId?: string;
}

export const electionApi = {
  /** 批次列表 —— election:plan:read（500） */
  list(params: ElectionListQuery = {}): Promise<ElectionListPage> {
    return http.get<ElectionListPage>('/elections', { params });
  },
  /** 批次详情（含 4 条门槛规则）—— election:plan:read（500） */
  detail(id: string): Promise<ElectionDetail> {
    return http.get<ElectionDetail>(`/elections/${id}`);
  },
  /** 新建批次 —— election:plan:manage（501） */
  create(body: ElectionCreateBody): Promise<ElectionDetail> {
    return http.post<ElectionDetail>('/elections', body);
  },
  /** 修改批次 —— election:plan:manage（501） */
  update(id: string, body: ElectionUpdateBody): Promise<ElectionDetail> {
    return http.put<ElectionDetail>(`/elections/${id}`, body);
  },
  /** 整体覆盖 4 条门槛规则 —— election:plan:manage（501） */
  saveRules(id: string, rules: ElectionRule[]): Promise<ElectionDetail> {
    return http.put<ElectionDetail>(`/elections/${id}/rules`, { rules });
  },
  /** 执行资格筛查并落库快照 —— election:candidate:manage（502） */
  screen(id: string): Promise<ElectionScreeningSummary> {
    return http.post<ElectionScreeningSummary>(`/elections/${id}/screen`);
  },
  /** 候选池分页 —— election:plan:read（500），按数据范围裁剪 */
  candidates(id: string, params: ElectionCandidateQuery = {}): Promise<ElectionCandidatePage> {
    return http.get<ElectionCandidatePage>(`/elections/${id}/candidates`, { params });
  },
  /** 候选池统计 4 卡 + 淘汰原因分布 —— election:plan:read（500） */
  summary(id: string): Promise<ElectionScreeningSummary> {
    return http.get<ElectionScreeningSummary>(`/elections/${id}/summary`);
  },
  /** 导出候选池 CSV（Blob）—— election:candidate:export（505），表头随界面语言 */
  exportCsv(id: string, params: ElectionCandidateQuery = {}): Promise<Blob> {
    return request<Blob>({
      url: `/elections/${id}/candidates/export`,
      method: 'GET',
      params: { ...params, lang: currentLocale() },
      responseType: 'blob',
      timeout: 60000,
    });
  },

  // ------------------------------------------------ M4-05 评分 / 投票 / 公示 / 任期

  /** 可投票批次列表 —— election:vote:read（506） */
  voteBoards(): Promise<ElectionVoteBoardSummary[]> {
    return http.get<ElectionVoteBoardSummary[]>('/elections/vote-boards');
  },
  /** 评分与任期配置概览 —— election:plan:read（500） */
  scoring(id: string): Promise<ElectionScoringOverview> {
    return http.get<ElectionScoringOverview>(`/elections/${id}/scoring`);
  },
  /** 保存五维权重与任期配置 —— election:plan:manage（501） */
  saveScoring(id: string, body: ElectionScoringConfig): Promise<ElectionScoringOverview> {
    return http.put<ElectionScoringOverview>(`/elections/${id}/scoring`, body);
  },
  /** 开放投票（SCREENING → OPEN）—— election:plan:manage（501） */
  openVoting(id: string): Promise<ElectionScoringOverview> {
    return http.post<ElectionScoringOverview>(`/elections/${id}/open`);
  },
  /** 关闭投票并结算（OPEN → CLOSED）—— election:plan:manage（501） */
  closeVoting(id: string): Promise<ElectionScoringOverview> {
    return http.post<ElectionScoringOverview>(`/elections/${id}/close`);
  },
  /** 投票看板（候选人 + 我的投票）—— election:vote:read（506） */
  voteBoard(id: string): Promise<ElectionVoteBoard> {
    return http.get<ElectionVoteBoard>(`/elections/${id}/vote-board`);
  },
  /** 投票 / 改票 —— election:vote:cast */
  submitVote(id: string, body: ElectionVoteInput): Promise<ElectionVoteSubmitResult> {
    return http.post<ElectionVoteSubmitResult>(`/elections/${id}/votes`, body);
  },
  /** 结果榜单 —— election:result:read（507） */
  result(id: string): Promise<ElectionResult> {
    return http.get<ElectionResult>(`/elections/${id}/result`);
  },
  /** 导出结果 CSV（Blob）—— election:result:export（508） */
  exportResult(id: string): Promise<Blob> {
    return request<Blob>({
      url: `/elections/${id}/result/export`,
      method: 'GET',
      params: { lang: currentLocale() },
      responseType: 'blob',
      timeout: 60000,
    });
  },
  /** 发布公示并生成任期（CLOSED → PUBLISHED）—— election:result:publish */
  publish(id: string, body: { publishDays?: number } = {}): Promise<ElectionResult> {
    return http.post<ElectionResult>(`/elections/${id}/publish`, body);
  },
  /** 任期分页列表 —— election:result:read（507） */
  terms(params: ElectionTermQuery = {}): Promise<ElectionTermPage> {
    return http.get<ElectionTermPage>('/elections/terms', { params });
  },
  /** 提前终止任期 —— election:plan:manage（501） */
  terminateTerm(id: string, body: { reason: string }): Promise<{ id: string }> {
    return http.post<{ id: string }>(`/elections/terms/${id}/terminate`, body);
  },
  /** 异议列表 —— election:result:read（507） */
  objections(id: string, params: { status?: string } = {}): Promise<ElectionObjectionPage> {
    return http.get<ElectionObjectionPage>(`/elections/${id}/objections`, { params });
  },
  /** 提交异议（公示期内）—— election:vote:read（506） */
  createObjection(
    id: string,
    body: { candidateEmployeeId: string; reason: string },
  ): Promise<ElectionObjectionRow> {
    return http.post<ElectionObjectionRow>(`/elections/${id}/objections`, body);
  },
  /** 处理异议 —— election:objection:manage（509） */
  handleObjection(
    id: string,
    body: { status: 'ACCEPTED' | 'REJECTED'; handleNote?: string },
  ): Promise<ElectionObjectionRow> {
    return http.post<ElectionObjectionRow>(`/elections/objections/${id}/handle`, body);
  },
};

export default electionApi;