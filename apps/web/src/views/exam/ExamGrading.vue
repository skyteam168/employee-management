<!--
  阅卷与成绩（M3-06）
  - 顶部选考试任务（可搜索），下面的指标卡 / 列表 / 抽屉都按该任务取数；
  - 指标卡与列表同口径：后端同一 where，按人取最新一次作答；
  - 客观题交卷即自动判分，「待判分」只剩简答/实操题；全部评完才能发布；
  - 发布支持勾选发布与按任务一键发布，发布后该次作答评分锁定、员工端可见分数。
-->
<template>
  <div class="exam-grading-page">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">{{ t('examGrading.page.title') }}</h2>
        <p class="page-head__desc">{{ t('examGrading.page.subtitle') }}</p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="reload">{{ t('examGrading.page.refresh') }}</el-button>
      </div>
    </div>

    <el-card shadow="never" class="task-card">
      <el-form :inline="true" @submit.prevent>
        <el-form-item :label="t('examGrading.page.task')" class="task-form-item">
          <el-select
            v-model="taskId"
            filterable
            remote
            clearable
            reserve-keyword
            :remote-method="searchTasks"
            :loading="taskLoading"
            :placeholder="t('examGrading.page.taskPlaceholder')"
            style="width: 460px"
            @change="onTaskChange"
          >
            <el-option
              v-for="task in taskOptions"
              :key="task.id"
              :label="`${task.code} ${task.titleZh}`"
              :value="task.id"
            />
          </el-select>
        </el-form-item>
      </el-form>
    </el-card>

    <el-row v-if="taskId" :gutter="12" class="metric-row">
      <el-col v-for="card in metricCards" :key="card.key" :xs="12" :sm="8" :md="3">
        <el-card shadow="never" class="metric-card">
          <div class="metric-card__label">{{ card.label }}</div>
          <div class="metric-card__value" :class="card.tone">{{ card.value }}</div>
          <div class="metric-card__hint">{{ card.hint }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" class="list-card">
      <el-form v-if="taskId" :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="t('examGrading.filter.keyword')">
          <el-input
            v-model="query.keyword"
            clearable
            :placeholder="t('examGrading.filter.keyword')"
            style="width: 200px"
            @keyup.enter="search"
          />
        </el-form-item>
        <el-form-item :label="t('examGrading.filter.status')">
          <el-select v-model="query.status" clearable style="width: 150px">
            <el-option :label="t('exam.task.filter.all')" value="" />
            <el-option :label="t('examGrading.status.PENDING')" value="PENDING" />
            <el-option :label="t('examGrading.status.GRADED')" value="GRADED" />
            <el-option :label="t('examGrading.status.PUBLISHED')" value="PUBLISHED" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="search">{{ t('exam.paper.filter.search') }}</el-button>
          <el-button @click="reset">{{ t('exam.paper.filter.reset') }}</el-button>
        </el-form-item>
        <el-form-item v-if="canPublish" class="filter-form__right">
          <el-button :disabled="selection.length === 0" type="warning" plain @click="publishSelected">
            {{ t('examGrading.action.publishSelected') }}（{{ selection.length }}）
          </el-button>
          <el-button type="success" :disabled="!taskId" @click="publishAll">
            {{ t('examGrading.action.publishAll') }}
          </el-button>
        </el-form-item>
      </el-form>

      <el-alert
        v-if="!taskId"
        class="grading-guide"
        type="info"
        :closable="false"
        show-icon
        :title="t('examGrading.page.noTaskGuide')"
        :description="t('examGrading.page.noTaskGuideHint')"
      />

      <el-table
        v-loading="loading"
        :data="rows"
        border
        size="small"
        row-key="attemptId"
        @selection-change="onSelectionChange"
      >
        <el-table-column v-if="canPublish" type="selection" width="42" :selectable="publishable" />
        <el-table-column prop="employeeNo" :label="t('examGrading.col.employeeNo')" width="100" />
        <el-table-column :label="t('examGrading.col.name')" min-width="130">
          <template #default="{ row }">
            <div class="content-zh">{{ row.employeeName }}</div>
            <div class="content-vi">{{ row.deptName || '—' }} · {{ row.positionName || '—' }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="t('examGrading.col.attemptNo')" width="90" align="center">
          <template #default="{ row }">
            <span>{{ row.attemptNo }}</span>
            <el-tag v-if="row.status === 'EXPIRED'" size="small" type="info" class="tag-inline">
              {{ t('examGrading.attemptStatus.EXPIRED') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('examGrading.col.submittedAt')" width="150">
          <template #default="{ row }">{{ formatDateTime(row.submittedAt) || '—' }}</template>
        </el-table-column>
        <el-table-column :label="t('examGrading.col.answered')" width="90" align="center">
          <template #default="{ row }">{{ row.answeredCount }} / {{ row.questionCount }}</template>
        </el-table-column>
        <el-table-column :label="t('examGrading.col.objectiveScore')" width="110" align="center">
          <template #default="{ row }">{{ scoreText(row.objectiveScore) }}</template>
        </el-table-column>
        <el-table-column :label="t('examGrading.col.pendingManual')" width="110" align="center">
          <template #default="{ row }">
            <el-tag v-if="row.pendingManualCount > 0" size="small" type="warning">
              {{ row.pendingManualCount }}
            </el-tag>
            <span v-else class="text-muted">0</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('examGrading.col.score')" width="120" align="center">
          <template #default="{ row }">
            <div class="score-cell" :class="resultTone(row)">
              {{ scoreText(row.score) }}
              <span class="score-cell__total">/ {{ row.totalScore }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column :label="t('examGrading.col.status')" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTone(row)">
              {{ t(`examGrading.status.${row.publishedAt ? 'PUBLISHED' : row.gradingStatus}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('examGrading.col.publishedAt')" width="150">
          <template #default="{ row }">{{ formatDateTime(row.publishedAt) || '—' }}</template>
        </el-table-column>
        <el-table-column :label="t('examGrading.col.action')" width="160" fixed="right">
          <template #default="{ row }">
            <el-button v-if="canGrade" link type="primary" @click="openGrading(row)">
              {{ t('examGrading.action.grade') }}
            </el-button>
            <el-button
              v-if="canPublish && publishable(row)"
              link
              type="success"
              @click="publishOne(row)"
            >
              {{ t('examGrading.action.publish') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="pager">
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[20, 50, 100]"
          layout="total, sizes, prev, pager, next"
          background
          size="small"
          @change="loadList"
        />
      </div>
    </el-card>

    <ExamGradingDrawer
      v-model="drawerVisible"
      :attempt-id="activeAttemptId"
      :can-publish="canPublish"
      @changed="reload"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Refresh, Search } from '@element-plus/icons-vue';
import type { ExamGradingListItem, ExamGradingStatusFilter, ExamGradingSummary, ExamTaskListItem } from '@em/shared';
import examGradingApi from '@/api/examGrading';
import { examTaskApi } from '@/api/examTask';
import { formatDateTime } from '@/utils/datetime';
import { useAuthStore } from '@/stores';
import ExamGradingDrawer from './ExamGradingDrawer.vue';

const { t } = useI18n();
const route = useRoute();
const authStore = useAuthStore();
const canGrade = computed(() => authStore.hasPermission('exam:attempt:grade'));
const canPublish = computed(() => authStore.hasPermission('exam:result:publish'));

const loading = ref(false);
const taskLoading = ref(false);
const taskId = ref<string>('');
const taskOptions = ref<ExamTaskListItem[]>([]);
const rows = ref<ExamGradingListItem[]>([]);
const total = ref(0);
const summary = ref<ExamGradingSummary | null>(null);
const selection = ref<ExamGradingListItem[]>([]);
/** 没有找到待判分任务时置 true，页面显示引导空态 */
const noPendingTask = ref(false);

const drawerVisible = ref(false);
const activeAttemptId = ref<string>('');

const query = reactive({
  keyword: '',
  status: '' as ExamGradingStatusFilter | '',
  page: 1,
  pageSize: 20,
});

const scoreText = (value: number | null | undefined): string =>
  value === null || value === undefined ? '—' : String(value);

const statusTone = (row: ExamGradingListItem): 'success' | 'warning' | 'info' => {
  if (row.publishedAt) return 'success';
  return row.gradingStatus === 'GRADED' ? 'warning' : 'info';
};

const resultTone = (row: ExamGradingListItem): string => {
  if (row.publishedAt === null || row.passed === null) return '';
  return row.passed ? 'score-cell--pass' : 'score-cell--fail';
};

const metricCards = computed(() => {
  const value = summary.value;
  return [
    {
      key: 'submitted',
      label: t('examGrading.metric.submitted'),
      value: value?.submittedCount ?? 0,
      hint: t('examGrading.metric.inProgress') + `：${value?.inProgressCount ?? 0}`,
      tone: '',
    },
    {
      key: 'pending',
      label: t('examGrading.metric.pending'),
      value: value?.pendingCount ?? 0,
      hint: t('examGrading.status.PENDING'),
      tone: (value?.pendingCount ?? 0) > 0 ? 'is-warning' : '',
    },
    {
      key: 'graded',
      label: t('examGrading.metric.graded'),
      value: value?.gradedCount ?? 0,
      hint: t('examGrading.status.GRADED'),
      tone: (value?.gradedCount ?? 0) > 0 ? 'is-primary' : '',
    },
    {
      key: 'published',
      label: t('examGrading.metric.published'),
      value: value?.publishedCount ?? 0,
      hint: t('examGrading.status.PUBLISHED'),
      tone: 'is-success',
    },
    {
      key: 'avg',
      label: t('examGrading.metric.avgScore'),
      value: value?.avgScore ?? 0,
      hint: t('examGrading.col.score'),
      tone: '',
    },
    {
      key: 'passRate',
      label: t('examGrading.metric.passRate'),
      value: `${value?.passRate ?? 0}%`,
      hint: t('examGrading.result.pass'),
      tone: '',
    },
  ];
});

/** 连续显示的任务下拉：首屏取最近 20 个，输入关键字再远程查 */
async function searchTasks(keyword = ''): Promise<void> {
  taskLoading.value = true;
  try {
    const result = await examTaskApi.list({ page: 1, pageSize: 30, keyword: keyword || undefined });
    taskOptions.value = result.items;
  } catch {
    taskOptions.value = [];
  } finally {
    taskLoading.value = false;
  }
}

async function loadList(): Promise<void> {
  if (!taskId.value) return;
  noPendingTask.value = false;
  loading.value = true;
  try {
    const result = await examGradingApi.list({
      taskId: taskId.value,
      keyword: query.keyword || undefined,
      status: query.status || undefined,
      page: query.page,
      pageSize: query.pageSize,
    });
    rows.value = result.items;
    total.value = result.total;
    summary.value = result.summary;
  } catch {
    rows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

function reload(): void {
  void loadList();
}

function search(): void {
  query.page = 1;
  void loadList();
}

function reset(): void {
  query.keyword = '';
  query.status = '';
  query.page = 1;
  void loadList();
}

function onTaskChange(value: string): void {
  query.page = 1;
  if (!value) {
    rows.value = [];
    total.value = 0;
    summary.value = null;
    return;
  }
  void loadList();
}

function onSelectionChange(selected: ExamGradingListItem[]): void {
  selection.value = selected;
}

/** 只有「判分完成且未发布」才能发布 */
function publishable(row: ExamGradingListItem): boolean {
  return row.publishedAt === null && row.gradingStatus === 'GRADED';
}

function openGrading(row: ExamGradingListItem): void {
  activeAttemptId.value = row.attemptId;
  drawerVisible.value = true;
}

async function confirmPublish(count: number): Promise<boolean> {
  try {
    await ElMessageBox.confirm(
      t('examGrading.publishConfirmText', { count }),
      t('examGrading.publishConfirmTitle'),
      { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
    );
    return true;
  } catch {
    return false;
  }
}

function showPublishResult(published: number, skipped: number): void {
  ElMessage.success(t('examGrading.publishDone', { published, skipped }));
}

async function publishOne(row: ExamGradingListItem): Promise<void> {
  if (!(await confirmPublish(1))) return;
  const result = await examGradingApi.publish(row.attemptId);
  showPublishResult(result.published, result.skipped);
  await loadList();
}

async function publishSelected(): Promise<void> {
  if (selection.value.length === 0) {
    ElMessage.warning(t('examGrading.selectFirst'));
    return;
  }
  const ids = selection.value.filter(publishable).map((row) => row.attemptId);
  if (ids.length === 0) {
    ElMessage.warning(t('examGrading.selectFirst'));
    return;
  }
  if (!(await confirmPublish(ids.length))) return;
  const result = await examGradingApi.publishBatch({ attemptIds: ids });
  showPublishResult(result.published, result.skipped);
  await loadList();
}

async function publishAll(): Promise<void> {
  if (!taskId.value) {
    ElMessage.warning(t('examGrading.noTask'));
    return;
  }
  const count = summary.value?.gradedCount ?? 0;
  if (count === 0) {
    ElMessage.warning(t('examGrading.publishDone', { published: 0, skipped: 0 }));
    return;
  }
  if (!(await confirmPublish(count))) return;
  const result = await examGradingApi.publishBatch({ taskId: taskId.value });
  showPublishResult(result.published, result.skipped);
  await loadList();
}

/**
 * 默认任务：优先选「有待判分」的任务，其次选「已判分待发布」的，
 * 避免落到草稿任务导致整页全 0；都没有则返回空串，由页面显示引导空态。
 */
async function pickDefaultTask(): Promise<string> {
  const candidates = taskOptions.value.slice(0, 12);
  if (candidates.length === 0) return '';
  const results = await Promise.allSettled(candidates.map((item) => examGradingApi.summary(item.id)));
  const countOf = (index: number, key: 'pendingCount' | 'gradedCount'): number => {
    const res = results[index];
    return res.status === 'fulfilled' ? (res.value[key] ?? 0) : 0;
  };
  const pending = candidates.findIndex((_, index) => countOf(index, 'pendingCount') > 0);
  if (pending >= 0) return candidates[pending].id;
  const graded = candidates.findIndex((_, index) => countOf(index, 'gradedCount') > 0);
  if (graded >= 0) return candidates[graded].id;
  return '';
}

onMounted(async () => {
  await searchTasks();
  const fromRoute = typeof route.query.taskId === 'string' ? route.query.taskId : '';
  if (fromRoute) {
    taskId.value = fromRoute;
    await loadList();
    return;
  }
  const picked = await pickDefaultTask();
  if (picked) {
    taskId.value = picked;
    await loadList();
    return;
  }
  noPendingTask.value = true;
});
</script>

<style scoped>
.exam-grading-page {
  padding: 4px 2px 24px;
}
.metric-row {
  margin-bottom: 12px;
}
.grading-guide {
  margin: 4px 0 8px;
}
.metric-card__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.metric-card__value {
  font-size: 22px;
  font-weight: 600;
  line-height: 1.4;
}
.metric-card__value.is-warning {
  color: var(--el-color-warning);
}
.metric-card__value.is-primary {
  color: var(--el-color-primary);
}
.metric-card__value.is-success {
  color: var(--el-color-success);
}
.metric-card__hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
.task-card {
  margin-bottom: 12px;
}
.task-form-item {
  margin-bottom: 0;
}
.filter-form__right {
  margin-left: auto;
  margin-right: 0;
}
.content-zh {
  font-size: 13px;
}
.content-vi {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.tag-inline {
  margin-left: 4px;
}
.score-cell {
  font-weight: 600;
}
.score-cell--pass {
  color: var(--el-color-success);
}
.score-cell--fail {
  color: var(--el-color-danger);
}
.score-cell__total {
  font-weight: 400;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.text-muted {
  color: var(--el-text-color-placeholder);
}
.pager {
  display: flex;
  justify-content: flex-end;
  padding-top: 12px;
}
</style>