<!--
  题库列表（M3-01 题库 + M3-02 知识点/难度/审核发布）
  - 指标卡与列表同口径：后端同一个 where（关键字 + 题型 + 难度 + 状态 + 知识点），指标随筛选联动；
  - 指标卡副标题各讲本卡口径：实操题卡显示实操题平均分值，评分表异常卡仅在异常时给提示；
  - 六类题型在列表里用标签区分，题干中越双语同时展示（考场按当前语言取用）；
  - 新增/编辑走右侧抽屉，按题型动态呈现选项 / 填空答案 / 参考答案 / 实操评分表；
  - M3-02：草稿/已驳回可编辑删除与提交审核，待审核可审核/撒回，已发布可撒回；知识点标签在全厂共享的弹窗里维护。
-->
<template>
  <div class="exam-question-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('exam.question.title') }}</h2>
        <p class="page-head__desc">{{ t('exam.question.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button
          v-if="canManageKnowledge"
          :icon="Collection"
          @click="knowledgeVisible = true"
        >
          {{ t('exam.question.flow.manageKnowledgePoints') }}
        </el-button>
        <el-button :icon="Refresh" :loading="loading" @click="refresh">
          {{ t('exam.question.action.refresh') }}
        </el-button>
        <el-button
          v-if="canCreate"
          type="primary"
          :icon="Plus"
          @click="openCreate"
        >
          {{ t('exam.question.action.create') }}
        </el-button>
      </div>
    </div>

    <el-row :gutter="12" class="metric-row">
      <el-col v-for="card in metricCards" :key="card.key" :xs="12" :sm="8" :md="4">
        <el-card shadow="never" class="metric-card">
          <div class="metric-card__label">{{ card.label }}</div>
          <div class="metric-card__value" :class="card.tone">{{ card.value }}</div>
          <div class="metric-card__hint">{{ card.hint }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" class="list-card">
      <el-form :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="t('exam.question.filter.keyword')">
          <el-input
            v-model="query.keyword"
            clearable
            :placeholder="t('exam.question.filter.keywordPlaceholder')"
            style="width: 240px"
            @keyup.enter="search"
          />
        </el-form-item>
        <el-form-item :label="t('exam.question.filter.type')">
          <el-select v-model="query.type" clearable style="width: 180px">
            <el-option :label="t('exam.question.filter.allTypes')" value="" />
            <el-option
              v-for="type in questionTypes"
              :key="type"
              :label="typeLabel(type)"
              :value="type"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('exam.question.difficultyLabel')">
          <el-select v-model="query.difficulty" clearable style="width: 140px">
            <el-option :label="t('exam.question.allDifficulties')" value="" />
            <el-option
              v-for="level in difficulties"
              :key="level"
              :label="t(`exam.question.difficulty.${level}`)"
              :value="level"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('exam.question.statusLabel')">
          <el-select v-model="query.status" clearable style="width: 150px">
            <el-option :label="t('exam.question.allStatuses')" value="" />
            <el-option
              v-for="value in statuses"
              :key="value"
              :label="t(`exam.question.status.${value}`)"
              :value="value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('exam.question.knowledgePointsLabel')">
          <el-select v-model="query.knowledgePointId" clearable filterable style="width: 200px">
            <el-option :label="t('exam.question.allKnowledgePoints')" value="" />
            <el-option
              v-for="point in knowledgePoints"
              :key="point.id"
              :label="pointLabel(point)"
              :value="point.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="search">
            {{ t('exam.question.filter.search') }}
          </el-button>
          <el-button @click="resetFilters">{{ t('exam.question.filter.reset') }}</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="loading" :data="rows" border stripe row-key="id">
        <el-table-column
          prop="code"
          :label="t('exam.question.table.code')"
          width="150"
          show-overflow-tooltip
        />
        <el-table-column :label="t('exam.question.table.type')" width="130">
          <template #default="{ row }">
            <el-tag :type="typeTag(row.type)" effect="light">{{ typeLabel(row.type) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.question.table.content')" min-width="320">
          <template #default="{ row }">
            <div class="content-zh">{{ row.contentZh }}</div>
            <div class="content-vi">{{ row.contentVi }}</div>
          </template>
        </el-table-column>
        <el-table-column
          prop="score"
          :label="t('exam.question.table.score')"
          width="90"
          align="right"
        />
        <el-table-column :label="t('exam.question.table.difficulty')" width="100">
          <template #default="{ row }">
            <el-tag :type="difficultyTag(row.difficulty)" effect="plain" size="small">
              {{ t(`exam.question.difficulty.${row.difficulty}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.question.table.status')" width="110">
          <template #default="{ row }">
            <el-tag :type="statusTag(row.status)" effect="light" size="small">
              {{ t(`exam.question.status.${row.status}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('exam.question.table.knowledgePoints')" min-width="170">
          <template #default="{ row }">
            <div v-if="row.knowledgePoints.length === 0" class="muted">—</div>
            <el-tag
              v-for="point in row.knowledgePoints"
              :key="point.id"
              class="kp-tag"
              size="small"
              effect="plain"
              type="info"
            >
              {{ pointLabel(point) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          prop="optionCount"
          :label="t('exam.question.table.options')"
          width="100"
          align="right"
        />
        <el-table-column
          prop="rubricCount"
          :label="t('exam.question.table.rubrics')"
          width="100"
          align="right"
        />
        <el-table-column :label="t('exam.question.table.updatedAt')" width="170">
          <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
        </el-table-column>
        <el-table-column
          v-if="canUpdate || canDelete"
          :label="t('exam.question.table.actions')"
          width="250"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button
              v-if="canUpdate && (row.status === 'DRAFT' || row.status === 'REJECTED')"
              link
              type="success"
              @click="submitReview(row)"
            >
              {{ t('exam.question.flow.submit') }}
            </el-button>
            <el-button
              v-if="canReview && row.status === 'PENDING'"
              link
              type="warning"
              @click="openReview(row)"
            >
              {{ t('exam.question.flow.review') }}
            </el-button>
            <el-button
              v-if="canUpdate && (row.status === 'PENDING' || row.status === 'PUBLISHED')"
              link
              type="info"
              @click="withdraw(row)"
            >
              {{ t('exam.question.flow.withdraw') }}
            </el-button>
            <el-button
              v-if="canUpdate && (row.status === 'DRAFT' || row.status === 'REJECTED')"
              link
              type="primary"
              @click="openEdit(row)"
            >
              {{ t('exam.question.action.edit') }}
            </el-button>
            <el-button
              v-if="canDelete && (row.status === 'DRAFT' || row.status === 'REJECTED')"
              link
              type="danger"
              @click="remove(row)"
            >
              {{ t('exam.question.action.delete') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="table-footer">
        <span class="table-footer__hint">{{ t('exam.question.countHint', { total }) }}</span>
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[10, 20, 50, 100]"
          layout="sizes, prev, pager, next, jumper"
          background
          @current-change="fetchList"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <ExamQuestionFormDrawer
      v-model="formVisible"
      :question-id="editingId"
      @saved="handleSaved"
    />

    <ExamKnowledgePointDialog v-model="knowledgeVisible" @changed="loadKnowledgePoints" />

    <el-dialog v-model="reviewVisible" :title="reviewTitle" width="520px">
      <el-form label-position="top">
        <el-form-item :label="t('exam.question.review.remark')">
          <el-input
            v-model="reviewForm.remark"
            type="textarea"
            :rows="3"
            maxlength="500"
            show-word-limit
            :placeholder="t('exam.question.review.remarkPlaceholder')"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="reviewVisible = false">
          {{ t('exam.question.knowledge.cancel') }}
        </el-button>
        <el-button type="danger" :loading="reviewing" @click="decide('REJECT')">
          {{ t('exam.question.review.reject') }}
        </el-button>
        <el-button type="primary" :loading="reviewing" @click="decide('APPROVE')">
          {{ t('exam.question.review.approve') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 题库列表页（M3-01）。
 * - 指标卡与列表共用一次筛选条件，避免「卡片说 40 条、列表只有 12 条」的口径分歧；
 * - 权限：read 看列表，create/update/delete 分别控制按钮与操作列；
 * - 删除前二次确认，删除后回到第 1 页重新取数（避免当前页空页）。
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Collection, Plus, Refresh, Search } from '@element-plus/icons-vue';
import type {
  ExamKnowledgePointItem,
  ExamQuestionDifficulty,
  ExamQuestionListItem,
  ExamQuestionStatus,
  ExamQuestionSummary,
  ExamQuestionType,
} from '@em/shared';
import { examKnowledgePointApi, examQuestionApi, type ExamQuestionQuery } from '@/api/exam';
import { formatDateTime } from '@/utils/datetime';
import { useAuthStore } from '@/stores';
import ExamQuestionFormDrawer from './ExamQuestionFormDrawer.vue';
import ExamKnowledgePointDialog from './ExamKnowledgePointDialog.vue';

const { t, locale } = useI18n();
const authStore = useAuthStore();

const questionTypes: ExamQuestionType[] = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'FILL_BLANK',
  'SHORT_ANSWER',
  'ANALYSIS',
  'PRACTICAL',
];

const canCreate = computed(() => authStore.hasPermission('exam:question:create'));
const canUpdate = computed(() => authStore.hasPermission('exam:question:update'));
const canDelete = computed(() => authStore.hasPermission('exam:question:delete'));
const canReview = computed(() => authStore.hasPermission('exam:question:review'));
const canManageKnowledge = computed(() =>
  authStore.hasPermission('exam:knowledge-point:manage'),
);

const difficulties: ExamQuestionDifficulty[] = ['EASY', 'MEDIUM', 'HARD'];
const statuses: ExamQuestionStatus[] = ['DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED'];

const query = reactive<Required<Pick<ExamQuestionQuery, 'page' | 'pageSize'>> & ExamQuestionQuery>({
  page: 1,
  pageSize: 20,
  keyword: '',
  type: undefined,
  difficulty: undefined,
  status: undefined,
  knowledgePointId: undefined,
});

const rows = ref<ExamQuestionListItem[]>([]);
const total = ref(0);
const loading = ref(false);
const summary = ref<ExamQuestionSummary | null>(null);

/** 知识点下拉：含停用的（筛选历史题目需要），停用与否在标签里不区分 */
const knowledgePoints = ref<ExamKnowledgePointItem[]>([]);
const knowledgeVisible = ref(false);

const reviewVisible = ref(false);
const reviewing = ref(false);
const reviewTarget = ref<ExamQuestionListItem | null>(null);
const reviewForm = reactive({ remark: '' });

const formVisible = ref(false);
const editingId = ref<string | null>(null);

function typeLabel(type: ExamQuestionType): string {
  return t(`exam.question.type.${type}`);
}

function typeTag(type: ExamQuestionType): 'primary' | 'success' | 'info' | 'warning' | 'danger' {
  const map: Record<ExamQuestionType, 'primary' | 'success' | 'info' | 'warning' | 'danger'> = {
    SINGLE_CHOICE: 'primary',
    MULTIPLE_CHOICE: 'success',
    TRUE_FALSE: 'info',
    FILL_BLANK: 'warning',
    SHORT_ANSWER: 'danger',
    PRACTICAL: 'primary',
    ANALYSIS: 'success',
  };
  return map[type];
}

/** 知识点下拉与列表标签：当前界面语言优先，中越必填所以不会空 */
function pointLabel(point: { nameZh: string; nameVi: string; nameEn?: string | null }): string {
  const current = locale.value;
  if (current === 'vi-VN' && point.nameVi) return point.nameVi;
  if (current === 'en-US' && point.nameEn) return point.nameEn;
  return point.nameZh;
}

function difficultyTag(
  level: ExamQuestionDifficulty,
): 'success' | 'warning' | 'danger' {
  const map: Record<ExamQuestionDifficulty, 'success' | 'warning' | 'danger'> = {
    EASY: 'success',
    MEDIUM: 'warning',
    HARD: 'danger',
  };
  return map[level];
}

function statusTag(
  status: ExamQuestionStatus,
): 'info' | 'warning' | 'success' | 'danger' {
  const map: Record<ExamQuestionStatus, 'info' | 'warning' | 'success' | 'danger'> = {
    DRAFT: 'info',
    PENDING: 'warning',
    PUBLISHED: 'success',
    REJECTED: 'danger',
  };
  return map[status];
}

async function loadKnowledgePoints(): Promise<void> {
  try {
    knowledgePoints.value = await examKnowledgePointApi.list();
  } catch {
    ElMessage.error(t('exam.question.knowledge.loadFailed'));
  }
}

const metricCards = computed(() => {
  const data = summary.value;
  const choiceCount = data
    ? data.byType.SINGLE_CHOICE + data.byType.MULTIPLE_CHOICE + data.byType.TRUE_FALSE
    : 0;
  return [
    {
      key: 'total',
      label: t('exam.question.metric.total'),
      value: data ? String(data.total) : '—',
      hint: t('exam.question.countHint', { total: data?.total ?? 0 }),
      tone: '',
    },
    {
      key: 'choice',
      label: t('exam.question.metric.choice'),
      value: data ? String(choiceCount) : '—',
      hint: data
        ? `${t('exam.question.type.SINGLE_CHOICE')} ${data.byType.SINGLE_CHOICE} · ${t('exam.question.type.MULTIPLE_CHOICE')} ${data.byType.MULTIPLE_CHOICE} · ${t('exam.question.type.TRUE_FALSE')} ${data.byType.TRUE_FALSE}`
        : '',
      tone: '',
    },
    {
      key: 'practical',
      label: t('exam.question.metric.practical'),
      value: data ? String(data.practical) : '—',
      // 副标题只讲本卡口径：当前筛选范围内实操题的平均分值（不再复用全库均分，避免与相邻卡同值重复）
      hint: data && data.practical > 0
        ? `${t('exam.question.metric.avgPracticalScore')} ${data.avgPracticalScore}`
        : '',
      tone: '',
    },
    {
      key: 'mismatch',
      label: t('exam.question.metric.mismatch'),
      value: data ? String(data.rubricMismatch) : '—',
      // 无异常时不回退显示全库均分：那会与实操题卡副标题重复
      hint: data && data.rubricMismatch > 0 ? t('exam.question.form.rubric.mismatch') : '',
      tone: data && data.rubricMismatch > 0 ? 'is-warn' : '',
    },
    {
      key: 'pending',
      label: t('exam.question.metricPending'),
      value: data ? String(data.pending) : '—',
      hint: data
        ? difficulties
            .map((level) => `${t(`exam.question.difficulty.${level}`)} ${data.byDifficulty[level]}`)
            .join(' · ')
        : '',
      tone: data && data.pending > 0 ? 'is-warn' : '',
    },
    {
      key: 'published',
      label: t('exam.question.metricPublished'),
      value: data ? String(data.published) : '—',
      hint: data && data.total > 0
        ? `${Math.round((data.published / data.total) * 100)}%`
        : '',
      tone: '',
    },
  ];
});

async function fetchSummary(): Promise<void> {
  summary.value = await examQuestionApi.stats({
    keyword: query.keyword || undefined,
    type: query.type || undefined,
    difficulty: query.difficulty || undefined,
    status: query.status || undefined,
    knowledgePointId: query.knowledgePointId || undefined,
  });
}

async function fetchList(): Promise<void> {
  loading.value = true;
  try {
    const [page, stats] = await Promise.all([
      examQuestionApi.list({
        page: query.page,
        pageSize: query.pageSize,
        keyword: query.keyword || undefined,
        type: query.type || undefined,
        difficulty: query.difficulty || undefined,
        status: query.status || undefined,
        knowledgePointId: query.knowledgePointId || undefined,
      }),
      fetchSummary(),
    ]);
    rows.value = page.items;
    total.value = page.total;
    void stats;
  } finally {
    loading.value = false;
  }
}

function search(): void {
  query.page = 1;
  void fetchList();
}

function resetFilters(): void {
  query.keyword = '';
  query.type = undefined;
  query.difficulty = undefined;
  query.status = undefined;
  query.knowledgePointId = undefined;
  query.page = 1;
  void fetchList();
}

function refresh(): void {
  void fetchList();
}

function handleSizeChange(): void {
  query.page = 1;
  void fetchList();
}

function openCreate(): void {
  editingId.value = null;
  formVisible.value = true;
}

function openEdit(row: ExamQuestionListItem): void {
  editingId.value = row.id;
  formVisible.value = true;
}

async function remove(row: ExamQuestionListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.question.message.deleteConfirm', { code: row.code }),
      t('exam.question.action.delete'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  let version = 1;
  try {
    const detail = await examQuestionApi.detail(row.id);
    version = detail.version;
  } catch {
    ElMessage.error(t('exam.question.message.detailFailed'));
    return;
  }
  await examQuestionApi.remove(row.id, version);
  ElMessage.success(t('exam.question.message.deleted'));
  if (rows.value.length === 1 && query.page > 1) query.page -= 1;
  void fetchList();
}

function handleSaved(): void {
  formVisible.value = false;
  void fetchList();
}

const reviewTitle = computed(() =>
  t('exam.question.review.title', { code: reviewTarget.value?.code ?? '' }),
);

/** 状态流转后刷新列表与指标（状态改变了待审/已发布口径） */
async function afterStatusChange(): Promise<void> {
  if (rows.value.length === 1 && query.page > 1) query.page -= 1;
  await fetchList();
}

async function submitReview(row: ExamQuestionListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.question.review.submitConfirm', { code: row.code }),
      t('exam.question.flow.submit'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await examQuestionApi.submit(row.id, row.version);
  ElMessage.success(t('exam.question.review.submitted'));
  await afterStatusChange();
}

function openReview(row: ExamQuestionListItem): void {
  reviewTarget.value = row;
  reviewForm.remark = '';
  reviewVisible.value = true;
}

async function decide(action: 'APPROVE' | 'REJECT'): Promise<void> {
  const target = reviewTarget.value;
  if (!target) return;
  const remark = reviewForm.remark.trim();
  if (action === 'REJECT' && remark.length < 2) {
    ElMessage.warning(t('exam.question.review.remarkPlaceholder'));
    return;
  }
  if (action === 'APPROVE') {
    try {
      await ElMessageBox.confirm(t('exam.question.review.approveConfirm'), {
        type: 'warning',
      });
    } catch {
      return;
    }
  }
  reviewing.value = true;
  try {
    await examQuestionApi.review(target.id, {
      version: target.version,
      action,
      remark: remark || undefined,
    });
    ElMessage.success(t('exam.question.review.reviewed'));
    reviewVisible.value = false;
    await afterStatusChange();
  } finally {
    reviewing.value = false;
  }
}

async function withdraw(row: ExamQuestionListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.question.review.withdrawConfirm', { code: row.code }),
      t('exam.question.flow.withdraw'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await examQuestionApi.withdraw(row.id, row.version);
  ElMessage.success(t('exam.question.review.withdrawn'));
  await afterStatusChange();
}

onMounted(() => {
  void loadKnowledgePoints();
  void fetchList();
});
</script>

<style scoped>
.exam-question-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.page-head__title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.page-head__desc {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.metric-card__label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.metric-card__value {
  margin-top: 6px;
  font-size: 26px;
  font-weight: 600;
  line-height: 1.2;
}

.metric-card__value.is-warn {
  color: var(--el-color-warning);
}

.metric-card__hint {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  min-height: 18px;
}

.filter-form {
  margin-bottom: 4px;
}

.content-zh {
  font-size: 13px;
  line-height: 1.4;
}

.content-vi {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.4;
}

.table-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
}

.table-footer__hint {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>