<!--
  我的考试（M3-05）：作答端入口。
  - 指标卡与本人口径一致：后端 `mine` 已经把状态、剩余次数、剩余秒数算好，前端只做筛选与展示；
  - 开考走 POST /exam-attempts，进行中幂等返回原现场，因此「继续作答」与「再考一次」用的是同一个接口；
  - 交卷后不展示成绩（决策 4），只有「已交卷，等待阅卷」。
-->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Refresh, VideoPlay } from '@element-plus/icons-vue';
import type { ExamMyExamItem, ExamMyExamState } from '@em/shared';
import examAttemptApi from '@/api/examAttempt';
import { formatDateTime } from '@/utils/datetime';

const { t, locale } = useI18n();
const router = useRouter();

const loading = ref(false);
const starting = ref('');
const items = ref<ExamMyExamItem[]>([]);
const keyword = ref('');
const stateFilter = ref<ExamMyExamState | ''>('');

const STATE_TAG: Record<ExamMyExamState, 'info' | 'warning' | 'success' | 'danger' | ''> = {
  NOT_STARTED: 'warning',
  ONGOING: '',
  SUBMITTED: 'success',
  EXPIRED: 'danger',
  ENDED: 'info',
};

const filtered = computed(() => {
  const text = keyword.value.trim().toLowerCase();
  return items.value.filter((item) => {
    if (stateFilter.value && item.state !== stateFilter.value) return false;
    if (!text) return true;
    return (
      item.taskCode.toLowerCase().includes(text) ||
      item.titleZh.toLowerCase().includes(text) ||
      item.titleVi.toLowerCase().includes(text) ||
      item.paperTitleZh.toLowerCase().includes(text)
    );
  });
});

const summary = computed(() => ({
  notStarted: items.value.filter((item) => item.state === 'NOT_STARTED').length,
  ongoing: items.value.filter((item) => item.state === 'ONGOING').length,
  submitted: items.value.filter((item) => item.state === 'SUBMITTED').length,
  expired: items.value.filter((item) => item.state === 'EXPIRED').length,
}));

const metricCards = computed(() => [
  { key: 'notStarted', label: t('examAttempt.mine.metric.notStarted'), value: summary.value.notStarted, tone: 'warning' },
  { key: 'ongoing', label: t('examAttempt.mine.metric.ongoing'), value: summary.value.ongoing, tone: 'primary' },
  { key: 'submitted', label: t('examAttempt.mine.metric.submitted'), value: summary.value.submitted, tone: 'success' },
  { key: 'expired', label: t('examAttempt.mine.metric.expired'), value: summary.value.expired, tone: 'danger' },
]);

function examTitle(item: ExamMyExamItem): string {
  if (locale.value.startsWith('vi')) return item.titleVi || item.titleZh;
  return item.titleZh;
}

function paperTitle(item: ExamMyExamItem): string {
  if (locale.value.startsWith('vi')) return item.paperTitleVi || item.paperTitleZh;
  return item.paperTitleZh;
}

/** 还有剩余次数且任务没结束 → 可以开考 / 重考 */
function canStart(item: ExamMyExamItem): boolean {
  if (item.state === 'ONGOING') return false;
  if (item.state === 'NOT_STARTED') return true;
  return item.state !== 'ENDED' && item.attemptCount < item.maxAttempts;
}

function actionText(item: ExamMyExamItem): string {
  if (item.state === 'ONGOING') return t('examAttempt.mine.action.resume');
  if (item.attemptCount > 0) return t('examAttempt.mine.action.retake');
  return t('examAttempt.mine.action.start');
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    items.value = await examAttemptApi.mine();
  } catch (error) {
    ElMessage.error((error as Error).message || t('common.unknownError'));
  } finally {
    loading.value = false;
  }
}

/** 继续作答：直接进已开考的现场 */
function resume(item: ExamMyExamItem): void {
  if (!item.attemptId) return;
  void router.push(`/exam/session/${item.attemptId}`);
}

/** 开考 / 重考：先确认，再取现场 */
async function start(item: ExamMyExamItem): Promise<void> {
  if (starting.value) return;
  const isRetake = item.attemptCount > 0;
  try {
    await ElMessageBox.confirm(
      t(isRetake ? 'examAttempt.mine.retakeConfirmText' : 'examAttempt.mine.startConfirmText', {
        duration: item.durationMinutes,
        total: item.totalScore,
        count: item.attemptCount,
        max: item.maxAttempts,
      }),
      t(isRetake ? 'examAttempt.mine.retakeConfirmTitle' : 'examAttempt.mine.startConfirmTitle'),
      {
        confirmButtonText: t('examAttempt.mine.action.startNow'),
        cancelButtonText: t('common.cancel'),
        type: 'warning',
      },
    );
  } catch {
    return;
  }
  starting.value = item.taskId;
  try {
    const session = await examAttemptApi.open(item.taskId);
    await router.push(`/exam/session/${session.attemptId}`);
  } catch (error) {
    ElMessage.error((error as Error).message || t('common.unknownError'));
    void load();
  } finally {
    starting.value = '';
  }
}

onMounted(load);
</script>

<template>
  <div class="mine-page">
    <div class="mine-head">
      <div>
        <h2>{{ t('examAttempt.mine.title') }}</h2>
        <p>{{ t('examAttempt.mine.subtitle') }}</p>
      </div>
      <el-button :icon="Refresh" :loading="loading" @click="load">{{ t('common.refresh') }}</el-button>
    </div>

    <el-row :gutter="12" class="mine-metrics">
      <el-col v-for="card in metricCards" :key="card.key" :xs="12" :sm="6">
        <el-card shadow="never" class="mine-metric" :class="`is-${card.tone}`">
          <span class="mine-metric__label">{{ card.label }}</span>
          <strong class="mine-metric__value">{{ card.value }}</strong>
        </el-card>
      </el-col>
    </el-row>

    <div class="mine-filter">
      <el-input
        v-model="keyword"
        clearable
        :placeholder="t('examAttempt.mine.filter.keyword')"
        class="mine-filter__keyword"
      />
      <el-select v-model="stateFilter" clearable :placeholder="t('examAttempt.mine.filter.state')" class="mine-filter__state">
        <el-option
          v-for="state in (['NOT_STARTED', 'ONGOING', 'SUBMITTED', 'EXPIRED', 'ENDED'] as ExamMyExamState[])"
          :key="state"
          :label="t(`examAttempt.mine.state.${state}`)"
          :value="state"
        />
      </el-select>
      <span class="mine-filter__count">{{ t('examAttempt.mine.count', { count: filtered.length }) }}</span>
    </div>

    <div v-loading="loading" class="mine-list">
      <el-empty v-if="!loading && !filtered.length" :description="t('examAttempt.mine.empty')" />

      <article v-for="item in filtered" :key="item.taskId" class="mine-card">
        <header class="mine-card__head">
          <div class="mine-card__title">
            <h3>{{ examTitle(item) }}</h3>
            <div class="mine-card__meta">
              <span class="mine-card__code">{{ item.taskCode }}</span>
              <el-tag size="small" effect="plain">{{ paperTitle(item) }}</el-tag>
              <el-tag size="small" :type="STATE_TAG[item.state]" effect="light">
                {{ t(`examAttempt.mine.state.${item.state}`) }}
              </el-tag>
            </div>
          </div>
          <div class="mine-card__actions">
            <el-button v-if="item.state === 'ONGOING'" type="primary" :icon="VideoPlay" @click="resume(item)">
              {{ actionText(item) }}
            </el-button>
            <el-button
              v-else-if="canStart(item) && item.state !== 'SUBMITTED' && item.state !== 'EXPIRED'"
              type="primary"
              :icon="VideoPlay"
              :loading="starting === item.taskId"
              @click="start(item)"
            >
              {{ actionText(item) }}
            </el-button>
            <el-button
              v-else-if="canStart(item)"
              :loading="starting === item.taskId"
              @click="start(item)"
            >
              {{ actionText(item) }}
            </el-button>
            <el-button v-else-if="item.attemptId" @click="resume(item)">
              {{ t('examAttempt.mine.action.view') }}
            </el-button>
          </div>
        </header>

        <div class="mine-card__rows">
          <div class="mine-card__row">
            <span>{{ t('examAttempt.mine.col.window') }}</span>
            <span>{{ formatDateTime(item.startAt) }} ~ {{ formatDateTime(item.endAt) }}</span>
          </div>
          <div class="mine-card__row">
            <span>{{ t('examAttempt.mine.col.duration') }}</span>
            <span>{{ t('examAttempt.mine.minutes', { minutes: item.durationMinutes }) }}</span>
          </div>
          <div class="mine-card__row">
            <span>{{ t('examAttempt.mine.col.attempts') }}</span>
            <span>{{ item.attemptCount }} / {{ item.maxAttempts }}</span>
          </div>
          <div class="mine-card__row">
            <span>{{ t('examAttempt.mine.col.score') }}</span>
            <span>{{ t('examAttempt.mine.scoreLine', { total: item.totalScore, pass: item.passScore }) }}</span>
          </div>
          <div v-if="item.gradeVisible" class="mine-card__row is-score">
            <span>{{ t('examAttempt.mine.myScore') }}</span>
            <span>
              <b>{{ item.score }}</b> / {{ item.totalScore }}
              <el-tag
                v-if="item.passed !== null && item.passed !== undefined"
                size="small"
                :type="item.passed ? 'success' : 'danger'"
                class="mine-card__result-tag"
              >
                {{ item.passed ? t('examAttempt.mine.result.pass') : t('examAttempt.mine.result.fail') }}
              </el-tag>
            </span>
          </div>
          <div v-else-if="item.state === 'SUBMITTED' || item.state === 'EXPIRED'" class="mine-card__row">
            <span>{{ t('examAttempt.mine.myScore') }}</span>
            <span class="mine-card__muted">{{ t('examAttempt.mine.gradingPending') }}</span>
          </div>
          <div v-if="item.state === 'ONGOING'" class="mine-card__row is-highlight">
            <span>{{ t('examAttempt.mine.col.remaining') }}</span>
            <span>{{ t('examAttempt.mine.remainingValue', { minutes: Math.ceil(item.remainingSeconds / 60) }) }}</span>
          </div>
          <div v-if="item.deadlineAt && item.state !== 'ONGOING'" class="mine-card__row">
            <span>{{ t('examAttempt.mine.col.deadline') }}</span>
            <span>{{ formatDateTime(item.deadlineAt) }}</span>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>

<style scoped>
.mine-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.mine-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.mine-head h2 {
  margin: 0;
  font-size: 19px;
}

.mine-head p {
  margin: 4px 0 0;
  font-size: 13px;
  color: #909399;
}

.mine-metric {
  border-radius: 10px;
}

.mine-metric :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
}

.mine-metric__label {
  font-size: 12px;
  color: #909399;
}

.mine-metric__value {
  font-size: 22px;
  line-height: 1.2;
}

.mine-metric.is-warning .mine-metric__value {
  color: var(--el-color-warning);
}

.mine-metric.is-primary .mine-metric__value {
  color: var(--el-color-primary);
}

.mine-metric.is-success .mine-metric__value {
  color: var(--el-color-success);
}

.mine-metric.is-danger .mine-metric__value {
  color: var(--el-color-danger);
}

.mine-filter {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.mine-filter__keyword {
  width: 260px;
}

.mine-filter__state {
  width: 160px;
}

.mine-filter__count {
  font-size: 13px;
  color: #909399;
}

.mine-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 120px;
}

.mine-card {
  background: var(--fk-surface);
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
  padding: 14px 16px;
}

.mine-card__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.mine-card__title h3 {
  margin: 0;
  font-size: 16px;
  line-height: 1.4;
}

.mine-card__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: 12px;
  color: #909399;
}

.mine-card__code {
  font-family: Consolas, monospace;
}

.mine-card__actions {
  display: flex;
  gap: 8px;
}

.mine-card__rows {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 6px 16px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px dashed #ebeef5;
}

.mine-card__row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
  color: #606266;
}

.mine-card__row span:first-child {
  color: #909399;
}

.mine-card__row.is-highlight span:last-child {
  color: var(--el-color-danger);
  font-weight: 600;
}

.mine-card__row.is-score span:last-child {
  color: var(--el-color-primary);
  font-weight: 600;
}

.mine-card__result-tag {
  margin-left: 6px;
}

.mine-card__muted {
  color: var(--el-text-color-placeholder);
}

@media (max-width: 768px) {
  .mine-filter__keyword,
  .mine-filter__state {
    width: 100%;
  }

  .mine-card__actions {
    width: 100%;
  }

  .mine-card__actions :deep(.el-button) {
    flex: 1;
  }
}
</style>