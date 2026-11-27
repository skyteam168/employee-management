<!--
  阅卷详情抽屉（M3-06）
  - 单份作答逐题展示：题干 + 选项（正确项标出）+ 学员作答 + 标准答案 + 解析 + 实操评分要点；
  - 客观题由系统判分（只读），简答 / 实操题由考官打分并可写评语；
  - 只有考官真正填过的题才提交，未点开的题不会被当作 0 分（避免误判完成阅卷）；
  - 全部题有分才算判分完成，完成后可在此直接发布成绩（发布即锁定）。
-->
<template>
  <el-drawer v-model="visible" :title="drawerTitle" size="900px" destroy-on-close @open="load">
    <div v-loading="loading" class="grading-drawer">
      <template v-if="detail">
        <el-descriptions :column="4" border size="small" class="info-block">
          <el-descriptions-item :label="t('examGrading.drawer.info.employeeNo')">
            {{ detail.employeeNo }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('examGrading.drawer.info.dept')">
            {{ detail.deptName || '—' }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('examGrading.drawer.info.position')">
            {{ detail.positionName || '—' }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('examGrading.drawer.info.attemptNo')">
            {{ detail.attemptNo }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('examGrading.drawer.info.submittedAt')">
            {{ formatDateTime(detail.submittedAt) || '—' }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('examGrading.drawer.info.answered')">
            {{ detail.answeredCount }} / {{ detail.questionCount }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('examGrading.drawer.summary.objective')">
            {{ scoreText(detail.objectiveScore) }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('examGrading.col.status')">
            <el-tag size="small" :type="detail.publishedAt ? 'success' : detail.gradingStatus === 'GRADED' ? 'warning' : 'info'">
              {{ t(`examGrading.status.${detail.publishedAt ? 'PUBLISHED' : detail.gradingStatus}`) }}
            </el-tag>
          </el-descriptions-item>
        </el-descriptions>

        <div
          v-if="switchInfo"
          class="switch-block"
          :class="{ 'switch-block--risk': switchInfo.switchCount >= 3 }"
        >
          <div class="switch-block__head">
            <span class="switch-block__title">{{ t('examGrading.drawer.switch.title') }}</span>
            <el-tag
              size="small"
              :type="switchInfo.switchCount >= 5 ? 'danger' : switchInfo.switchCount > 0 ? 'warning' : 'info'"
            >
              {{ t('examGrading.drawer.switch.count', { count: switchInfo.switchCount }) }}
            </el-tag>
            <span v-if="switchInfo.maxDurationSeconds > 0" class="switch-block__max">
              {{ t('examGrading.drawer.switch.maxDuration', { seconds: switchInfo.maxDurationSeconds }) }}
            </span>
          </div>
          <div v-if="switchInfo.items.length === 0" class="switch-block__empty">
            {{ t('examGrading.drawer.switch.empty') }}
          </div>
          <ul v-else class="switch-block__list">
            <li v-for="item in switchInfo.items" :key="item.id" class="switch-block__item">
              <span class="switch-block__time">{{ formatDateTime(item.occurredAt) }}</span>
              <span class="switch-block__kind">{{ kindText(item.kind) }}</span>
              <span class="switch-block__duration">{{ durationText(item.durationSeconds) }}</span>
            </li>
          </ul>
        </div>

        <el-alert
          v-if="detail.publishedAt"
          type="success"
          :closable="false"
          show-icon
          class="lock-alert"
          :title="t('examGrading.drawer.publishedLock')"
        />
        <el-alert
          v-else-if="pendingManual > 0"
          type="warning"
          :closable="false"
          show-icon
          class="lock-alert"
          :title="t('examGrading.drawer.notGraded', { count: pendingManual })"
        />

        <div class="question-list">
          <el-card v-for="(item, index) in detail.questions" :key="item.paperQuestionId" shadow="never" class="question-card">
            <div class="question-head">
              <div>
                <el-tag size="small" type="info">{{ t('examGrading.drawer.questionNo', { no: index + 1 }) }}</el-tag>
                <el-tag size="small" class="tag-gap">{{ t(`examGrading.type.${item.type}`) }}</el-tag>
                <el-tag v-if="isObjective(item.type)" size="small" type="success" class="tag-gap">
                  {{ t('examGrading.drawer.autoGradedTag') }}
                </el-tag>
                <el-tag v-else size="small" type="warning" class="tag-gap">
                  {{ t('examGrading.drawer.manualTag') }}
                </el-tag>
              </div>
              <div class="question-score">
                <el-input-number
                  v-if="!isObjective(item.type)"
                  v-model="inputs[item.paperQuestionId].score"
                  :min="0"
                  :max="item.score"
                  :step="0.5"
                  :precision="2"
                  :disabled="Boolean(detail.publishedAt)"
                  size="small"
                  controls-position="right"
                  class="score-input"
                />
                <span v-else class="readonly-score">{{ scoreText(item.gotScore) }}</span>
                <span class="score-total">/ {{ item.score }}</span>
              </div>
            </div>

            <div class="question-content">
              <div class="content-primary">{{ pickText(item.contentZh, item.contentVi, item.contentEn) }}</div>
              <div class="content-secondary">{{ pickSecondary(item.contentZh, item.contentVi, item.contentEn) }}</div>
              <ExamImage v-if="item.imageKey" :image-key="item.imageKey" :max-height="220" />
            </div>

            <ul v-if="item.options.length > 0" class="option-list">
              <li
                v-for="option in item.options"
                :key="option.key"
                class="option-item"
                :class="{
                  'is-correct': option.correct,
                  'is-picked': pickedKeys(item).includes(option.key),
                }"
              >
                <span class="option-key">{{ option.key }}</span>
                <span class="option-text">{{ pickText(option.textZh, option.textVi, option.textEn) }}</span>
                <ExamImage v-if="option.imageKey" :image-key="option.imageKey" :max-height="140" />
                <el-tag v-if="option.correct" size="small" type="success" class="tag-gap">
                  {{ t('examGrading.drawer.standardAnswer') }}
                </el-tag>
                <el-tag v-if="pickedKeys(item).includes(option.key)" size="small" type="primary" class="tag-gap">
                  {{ t('examGrading.drawer.studentAnswer') }}
                </el-tag>
              </li>
            </ul>

            <div class="answer-block">
              <div class="answer-line">
                <span class="answer-label">{{ t('examGrading.drawer.studentAnswer') }}</span>
                <span class="answer-value">{{ studentAnswerText(item) }}</span>
              </div>
              <div class="answer-line">
                <span class="answer-label">{{ t('examGrading.drawer.standardAnswer') }}</span>
                <span class="answer-value">{{ standardAnswerText(item) }}</span>
              </div>
              <div v-if="item.standardAnswer.textVi" class="answer-line">
                <span class="answer-label">{{ t('examGrading.drawer.standardAnswerVi') }}</span>
                <span class="answer-value">{{ item.standardAnswer.textVi }}</span>
              </div>
              <div v-if="item.analysisZh || item.analysisVi" class="answer-line">
                <span class="answer-label">{{ t('examGrading.drawer.analysis') }}</span>
                <span class="answer-value">{{ pickText(item.analysisZh || '', item.analysisVi || '') }}</span>
              </div>
              <div v-if="item.rubric.length > 0" class="answer-line">
                <span class="answer-label">{{ t('examGrading.drawer.rubric') }}</span>
                <span class="answer-value">
                  <span v-for="rubric in item.rubric" :key="rubric.sortOrder" class="rubric-item">
                    {{ pickText(rubric.nameZh, rubric.nameVi) }}（{{ rubric.maxScore }}）
                  </span>
                </span>
              </div>
            </div>

            <el-input
              v-if="!isObjective(item.type)"
              v-model="inputs[item.paperQuestionId].comment"
              type="textarea"
              :rows="2"
              maxlength="500"
              show-word-limit
              :disabled="Boolean(detail.publishedAt)"
              :placeholder="t('examGrading.drawer.commentPlaceholder')"
              class="comment-input"
            />
            <div v-else class="objective-hint">{{ t('examGrading.drawer.objectiveLocked') }}</div>

            <div v-if="item.gradedAt || item.gradedByName" class="graded-by">
              {{ item.gradedByName || '—' }} · {{ formatDateTime(item.gradedAt) }}
            </div>
          </el-card>
        </div>
      </template>
    </div>

    <template #footer>
      <div class="drawer-footer">
        <div class="footer-summary">
          <span>{{ t('examGrading.drawer.summary.total') }}：{{ scoreText(detail?.score) }} / {{ detail?.totalScore ?? 0 }}</span>
          <span class="footer-gap">{{ t('examGrading.drawer.summary.passScore') }}：{{ detail?.passScore ?? 0 }}</span>
          <span class="footer-gap">
            {{ t('examGrading.drawer.summary.pendingManual') }}：{{ pendingManual }}
          </span>
          <el-tag v-if="detail?.publishedAt && detail.passed !== null" size="small" :type="detail.passed ? 'success' : 'danger'">
            {{ detail.passed ? t('examGrading.drawer.result.pass') : t('examGrading.drawer.result.fail') }}
          </el-tag>
        </div>
        <div class="footer-actions">
          <el-button @click="visible = false">{{ t('common.cancel') }}</el-button>
          <el-button type="primary" :loading="saving" :disabled="!hasManual || Boolean(detail?.publishedAt)" @click="save">
            {{ t('examGrading.drawer.save') }}
          </el-button>
          <el-button
            v-if="props.canPublish && detail && !detail.publishedAt && detail.gradingStatus === 'GRADED'"
            type="success"
            @click="publish"
          >
            {{ t('examGrading.action.publish') }}
          </el-button>
        </div>
      </div>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import type {
  ExamAttemptEventKind,
  ExamAttemptEventsResult,
  ExamGradingDetail,
  ExamGradingQuestionItem,
  ExamGradingScoreItem,
  ExamQuestionType,
} from '@em/shared';
import examGradingApi from '@/api/examGrading';
import examAttemptApi from '@/api/examAttempt';
import { formatDateTime } from '@/utils/datetime';
import ExamImage from './components/ExamImage.vue';

const props = defineProps<{ modelValue: boolean; attemptId: string; canPublish?: boolean }>();
const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void;
  (event: 'changed'): void;
}>();

const { t, locale } = useI18n();

const loading = ref(false);
const saving = ref(false);
const detail = ref<ExamGradingDetail | null>(null);
/** M3-07：切屏 / 失焦记录（拿不到时为 null，不阻碍阅卷） */
const switchInfo = ref<ExamAttemptEventsResult | null>(null);

function kindText(kind: ExamAttemptEventKind): string {
  return t(`examGrading.drawer.switch.kind.${kind}`);
}

function durationText(seconds: number | null): string {
  return seconds === null ? '—' : t('examGrading.drawer.switch.duration', { seconds });
}
/** 人工评分输入：只提交考官真正填过的题（未填保持 undefined，不当作 0 分） */
const inputs = reactive<Record<string, { score: number | undefined; comment: string }>>({});

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const drawerTitle = computed(() => {
  if (!detail.value) return t('examGrading.page.title');
  return t('examGrading.drawer.title', {
    code: detail.value.taskCode,
    name: detail.value.employeeName,
  });
});

const OBJECTIVE: ExamQuestionType[] = ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK'];
const isObjective = (type: ExamQuestionType): boolean => OBJECTIVE.includes(type);

const scoreText = (value: number | null | undefined): string =>
  value === null || value === undefined ? '—' : String(value);

const pendingManual = computed(() => {
  const data = detail.value;
  if (!data) return 0;
  return data.questions.filter(
    (item) => !isObjective(item.type) && inputs[item.paperQuestionId]?.score === undefined,
  ).length;
});

const hasManual = computed(() => (detail.value?.questions ?? []).some((item) => !isObjective(item.type)));

/** 按界面语言取文本（缺英文回落中文） */
function pickText(zh: string, vi: string, en?: string | null): string {
  const current = String(locale.value);
  if (current === 'vi-VN') return vi || zh;
  if (current === 'en-US') return en || zh;
  return zh;
}

/** 次行提示：与主行不同的另一种语言，方便中越文对照 */
function pickSecondary(zh: string, vi: string, en?: string | null): string {
  const current = String(locale.value);
  if (current === 'vi-VN') return zh;
  if (current === 'en-US') return vi || '';
  return vi || en || '';
}

function pickedKeys(item: ExamGradingQuestionItem): string[] {
  return item.answer?.keys ?? [];
}

function studentAnswerText(item: ExamGradingQuestionItem): string {
  const answer = item.answer;
  if (!answer) return t('examGrading.drawer.notAnswered');
  if (answer.keys && answer.keys.length > 0) return answer.keys.join('、');
  if (answer.fills && answer.fills.length > 0) {
    return answer.fills.map((fill, index) => `${index + 1}. ${fill || '—'}`).join('  ');
  }
  if (answer.text && answer.text.trim() !== '') return answer.text;
  return t('examGrading.drawer.notAnswered');
}

function standardAnswerText(item: ExamGradingQuestionItem): string {
  const standard = item.standardAnswer;
  if (standard.keys && standard.keys.length > 0) return standard.keys.join('、');
  if (standard.fills && standard.fills.length > 0) {
    return standard.fills.map((fill, index) => `${index + 1}. ${fill || '—'}`).join('  ');
  }
  if (standard.text) return standard.text;
  return '—';
}

async function load(): Promise<void> {
  if (!props.attemptId) return;
  loading.value = true;
  try {
    const [data, events] = await Promise.all([
      examGradingApi.detail(props.attemptId),
      // 切屏记录（M3-07）拿不到不影响阅卷，失败静默
      examAttemptApi.events(props.attemptId).catch(() => null),
    ]);
    detail.value = data;
    switchInfo.value = events;
    Object.keys(inputs).forEach((key) => delete inputs[key]);
    for (const item of data.questions) {
      inputs[item.paperQuestionId] = {
        // 已评过的题带出原分；未评过留 undefined，避免误当 0 分
        score: isObjective(item.type) ? undefined : (item.gotScore ?? undefined),
        comment: item.comment ?? '',
      };
    }
  } catch {
    detail.value = null;
  } finally {
    loading.value = false;
  }
}

async function save(): Promise<void> {
  const data = detail.value;
  if (!data) return;
  const items: ExamGradingScoreItem[] = [];
  for (const item of data.questions) {
    if (isObjective(item.type)) continue;
    const input = inputs[item.paperQuestionId];
    if (!input || input.score === undefined) continue;
    items.push({
      paperQuestionId: item.paperQuestionId,
      score: input.score,
      comment: input.comment || null,
    });
  }
  if (items.length === 0) {
    ElMessage.warning(t('examGrading.drawer.notGraded', { count: data.questions.length }));
    return;
  }

  saving.value = true;
  try {
    const result = await examGradingApi.saveScores(data.attemptId, items);
    ElMessage.success(t('examGrading.drawer.saved', { score: scoreText(result.score) }));
    emit('changed');
    await load();
  } finally {
    saving.value = false;
  }
}

async function publish(): Promise<void> {
  const data = detail.value;
  if (!data) return;
  try {
    await ElMessageBox.confirm(
      t('examGrading.publishConfirmText', { count: 1 }),
      t('examGrading.publishConfirmTitle'),
      { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
    );
  } catch {
    return;
  }
  const result = await examGradingApi.publish(data.attemptId);
  ElMessage.success(t('examGrading.publishDone', { published: result.published, skipped: result.skipped }));
  emit('changed');
  await load();
}

watch(
  () => props.modelValue,
  (value) => {
    if (value) void load();
  },
);
</script>

<style scoped>
.grading-drawer {
  padding-bottom: 8px;
}
.info-block {
  margin-bottom: 12px;
}

/* M3-07 切屏记录：≥3 次橙色提醒、≥5 次红色 */
.switch-block {
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}
.switch-block--risk {
  border-color: var(--el-color-warning-light-5);
}
.switch-block__head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.switch-block__title {
  font-weight: 600;
}
.switch-block__max {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.switch-block__empty {
  margin-top: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.switch-block__list {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  max-height: 140px;
  overflow-y: auto;
}
.switch-block__item {
  display: flex;
  gap: 12px;
  padding: 2px 0;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.switch-block__time {
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}
.switch-block__duration {
  margin-left: auto;
}
.lock-alert {
  margin-bottom: 12px;
}
.question-card {
  margin-bottom: 12px;
}
.question-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.tag-gap {
  margin-left: 6px;
}
.question-score {
  display: flex;
  align-items: center;
  gap: 6px;
}
.score-input {
  width: 120px;
}
.readonly-score {
  font-weight: 600;
  font-size: 15px;
}
.score-total {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.question-content {
  margin: 10px 0 6px;
}
.content-primary {
  font-size: 14px;
  line-height: 1.6;
}
.content-secondary {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
}
.option-list {
  margin: 6px 0 8px;
  padding: 0;
  list-style: none;
}
.option-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 13px;
  line-height: 1.6;
}
.option-item.is-correct {
  background: var(--el-color-success-light-9);
}
.option-item.is-picked {
  outline: 1px dashed var(--el-color-primary);
}
.option-key {
  font-weight: 600;
  min-width: 16px;
}
.option-text {
  flex: 1;
}
.answer-block {
  background: var(--el-fill-color-lighter);
  border-radius: 4px;
  padding: 8px 10px;
  margin-bottom: 8px;
}
.answer-line {
  display: flex;
  gap: 8px;
  font-size: 13px;
  line-height: 1.7;
}
.answer-label {
  color: var(--el-text-color-secondary);
  min-width: 84px;
  flex-shrink: 0;
}
.answer-value {
  white-space: pre-wrap;
  word-break: break-word;
}
.rubric-item {
  margin-right: 10px;
}
.comment-input {
  margin-top: 4px;
}
.objective-hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
.graded-by {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
.drawer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.footer-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.footer-gap {
  margin-left: 8px;
}
.footer-actions {
  display: flex;
  gap: 8px;
}
</style>