<!--
  作答进度抽屉（M3-05 决策 3）：挂在考试下发列表的行操作里，不新增左侧菜单。
  - 指标卡：参与人数 / 未开始 / 作答中 / 已交卷 / 超时；
  - 列表按人一行（取最新一次作答），未交卷显示剩余时间，缺号参与人提示先建账号；
  - 数据范围与考试任务一致，由后端裁剪，页面不重复判断。
-->
<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Refresh, Search } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import type { ExamAttemptProgressItem, ExamAttemptProgressSummary, ExamTaskListItem } from '@em/shared';
import examAttemptApi from '@/api/examAttempt';
import { formatDateTime } from '@/utils/datetime';

const props = defineProps<{ modelValue: boolean; task: ExamTaskListItem | null }>();
const emit = defineEmits<{ (event: 'update:modelValue', value: boolean): void }>();

const { t } = useI18n();

const loading = ref(false);
const rows = ref<ExamAttemptProgressItem[]>([]);
const total = ref(0);
const summary = ref<ExamAttemptProgressSummary | null>(null);
const query = reactive({
  page: 1,
  pageSize: 20,
  keyword: '',
  status: '' as '' | 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED',
});

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const title = computed(() =>
  props.task ? t('examAttempt.progress.title', { code: props.task.code, name: props.task.titleZh }) : '',
);

const metricCards = computed(() => [
  { key: 'total', label: t('examAttempt.progress.metric.total'), value: summary.value?.total ?? 0, tone: '' },
  { key: 'notStarted', label: t('examAttempt.progress.metric.notStarted'), value: summary.value?.notStarted ?? 0, tone: 'is-warning' },
  { key: 'inProgress', label: t('examAttempt.progress.metric.inProgress'), value: summary.value?.inProgress ?? 0, tone: 'is-primary' },
  { key: 'submitted', label: t('examAttempt.progress.metric.submitted'), value: summary.value?.submitted ?? 0, tone: 'is-success' },
  { key: 'expired', label: t('examAttempt.progress.metric.expired'), value: summary.value?.expired ?? 0, tone: 'is-danger' },
]);

const STATUS_TAG: Record<ExamAttemptProgressItem['status'], 'info' | 'warning' | 'success' | 'danger' | ''> = {
  NOT_STARTED: 'info',
  IN_PROGRESS: '',
  SUBMITTED: 'success',
  EXPIRED: 'danger',
};

function statusTag(status: ExamAttemptProgressItem['status']): 'info' | 'warning' | 'success' | 'danger' | '' {
  return STATUS_TAG[status] ?? '';
}

/** M3-07：切屏次数颜色——≥5 红、≥3 橙，其余灰 */
function switchTag(count: number): 'info' | 'warning' | 'danger' {
  if (count >= 5) return 'danger';
  if (count >= 3) return 'warning';
  return 'info';
}

async function fetchList(): Promise<void> {
  if (!props.task) return;
  loading.value = true;
  try {
    const result = await examAttemptApi.progress({
      taskId: props.task.id,
      keyword: query.keyword || undefined,
      status: query.status || undefined,
      page: query.page,
      pageSize: query.pageSize,
    });
    rows.value = result.items;
    total.value = result.total;
    summary.value = result.summary;
  } catch (error) {
    ElMessage.error((error as Error).message || t('common.unknownError'));
  } finally {
    loading.value = false;
  }
}

function search(): void {
  query.page = 1;
  void fetchList();
}

watch(
  () => [props.modelValue, props.task?.id] as const,
  ([open]) => {
    if (!open) return;
    query.page = 1;
    query.keyword = '';
    query.status = '';
    void fetchList();
  },
);
</script>

<template>
  <el-drawer v-model="visible" :title="title" size="760px" destroy-on-close>
    <div class="progress">
      <el-row :gutter="10" class="progress__metrics">
        <el-col v-for="card in metricCards" :key="card.key" :xs="12" :sm="8">
          <el-card shadow="never" class="progress__metric" :class="card.tone">
            <span class="progress__label">{{ card.label }}</span>
            <strong class="progress__value">{{ card.value }}</strong>
          </el-card>
        </el-col>
      </el-row>

      <div class="progress__filter">
        <el-input
          v-model="query.keyword"
          clearable
          :placeholder="t('examAttempt.progress.filter.keyword')"
          class="progress__keyword"
          @keyup.enter="search"
        />
        <el-select v-model="query.status" clearable :placeholder="t('examAttempt.progress.filter.status')" class="progress__status">
          <el-option
            v-for="status in (['NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'EXPIRED'] as const)"
            :key="status"
            :label="t(`examAttempt.progress.status.${status}`)"
            :value="status"
          />
        </el-select>
        <el-button :icon="Search" @click="search">{{ t('common.search') }}</el-button>
        <el-button :icon="Refresh" :loading="loading" @click="fetchList">{{ t('common.refresh') }}</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" border size="small" class="progress__table">
        <el-table-column prop="employeeNo" :label="t('examAttempt.progress.col.employeeNo')" width="110" />
        <el-table-column :label="t('examAttempt.progress.col.name')" min-width="130">
          <template #default="{ row }">
            <span>{{ row.displayName }}</span>
            <el-tag v-if="row.accountMissing" size="small" type="warning" effect="plain" class="progress__missing">
              {{ t('examAttempt.progress.accountMissing') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="deptName" :label="t('examAttempt.progress.col.dept')" min-width="110" />
        <el-table-column :label="t('examAttempt.progress.col.status')" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTag(row.status)" effect="light">
              {{ t(`examAttempt.progress.status.${row.status}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('examAttempt.progress.col.attemptNo')" width="80" align="center">
          <template #default="{ row }">{{ row.attemptNo || '—' }}</template>
        </el-table-column>
        <el-table-column :label="t('examAttempt.progress.col.answered')" width="90" align="center">
          <template #default="{ row }">{{ row.attemptId ? row.answeredCount : '—' }}</template>
        </el-table-column>
        <el-table-column
          :label="t('examAttempt.progress.col.switchCount')"
          width="96"
          align="center"
        >
          <template #default="{ row }">
            <span v-if="!row.attemptId">—</span>
            <el-tag
              v-else-if="row.switchCount > 0"
              size="small"
              :type="switchTag(row.switchCount)"
              effect="light"
            >
              {{ row.switchCount }}
            </el-tag>
            <span v-else>0</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('examAttempt.progress.col.startedAt')" width="140">
          <template #default="{ row }">{{ formatDateTime(row.startedAt) }}</template>
        </el-table-column>
        <el-table-column :label="t('examAttempt.progress.col.submittedAt')" width="140">
          <template #default="{ row }">{{ formatDateTime(row.submittedAt) }}</template>
        </el-table-column>
        <el-table-column :label="t('examAttempt.progress.col.remaining')" width="100" align="center">
          <template #default="{ row }">
            <span v-if="row.status === 'IN_PROGRESS'" class="progress__remaining">
              {{ t('examAttempt.progress.minutes', { minutes: Math.ceil(row.remainingSeconds / 60) }) }}
            </span>
            <span v-else>—</span>
          </template>
        </el-table-column>
      </el-table>

      <div class="progress__footer">
        <span class="progress__hint">{{ t('examAttempt.progress.countHint', { total }) }}</span>
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[10, 20, 50, 100]"
          layout="total, sizes, prev, pager, next"
          @current-change="fetchList"
          @size-change="search"
        />
      </div>
    </div>
  </el-drawer>
</template>

<style scoped>
.progress {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.progress__metrics {
  row-gap: 10px;
}

.progress__metric :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
}

.progress__label {
  font-size: 12px;
  color: #909399;
}

.progress__value {
  font-size: 20px;
  line-height: 1.2;
}

.progress__metric.is-warning .progress__value {
  color: var(--el-color-warning);
}

.progress__metric.is-primary .progress__value {
  color: var(--el-color-primary);
}

.progress__metric.is-success .progress__value {
  color: var(--el-color-success);
}

.progress__metric.is-danger .progress__value {
  color: var(--el-color-danger);
}

.progress__filter {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.progress__keyword {
  width: 200px;
}

.progress__status {
  width: 150px;
}

.progress__missing {
  margin-left: 6px;
}

.progress__remaining {
  color: var(--el-color-danger);
  font-weight: 600;
}

.progress__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.progress__hint {
  font-size: 13px;
  color: #909399;
}
</style>