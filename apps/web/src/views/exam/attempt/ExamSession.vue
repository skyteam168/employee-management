<!--
  作答页（M3-05）：PC 与平板同一套响应式布局。
  - 单栏题目流 + 答题卡导航；倒计时按服务端 remainingSeconds 校准，不信任本地时钟；
  - 作答即存：本地暂存 + 800ms 防抖批量落库，断网 / 刷新 / 切后台后凭 attemptId 续答；
  - 交卷后不再取题（服务端也不下发），只显示「已交卷，等待阅卷」，成绩留 M3-06。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { ArrowLeft, ArrowRight, Check, Document, Flag, Refresh } from '@element-plus/icons-vue';
import type {
  ExamAttemptAnswerItem,
  ExamAttemptEventKind,
  ExamAttemptEventReportItem,
  ExamAttemptSession,
  ExamAttemptSubmitResult,
} from '@em/shared';
import examAttemptApi from '@/api/examAttempt';
import { formatDateTime } from '@/utils/datetime';
import ExamAnswerSheet, { type AnswerSheetItem } from './components/ExamAnswerSheet.vue';
import ExamCountdown from './components/ExamCountdown.vue';
import ExamQuestionCard from './components/ExamQuestionCard.vue';
import {
  answersToValues,
  emptyAnswer,
  fromAnswerJson,
  isAnswered,
  toAnswerJson,
  type AnswerValue,
} from './answer-utils';
import { useAttemptAutosave } from './useAttemptAutosave';

const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
const attemptId = String(route.params.id ?? '');

const loading = ref(true);
const loadError = ref('');
const session = ref<ExamAttemptSession | null>(null);
const values = reactive<Record<string, AnswerValue>>({});
const flags = reactive<Record<string, boolean>>({});
const currentId = ref('');
const remaining = ref(0);
const submitting = ref(false);
const finished = ref<ExamAttemptSubmitResult | null>(null);
const sheetVisible = ref(false);
const timeoutHandled = ref(false);

/** 防作弊（M3-07）：切屏 / 失焦记录——只记录 + 页面提示，不阻断、不自动交卷 */
const switchCount = ref(0);
const pendingSwitchEvents: ExamAttemptEventReportItem[] = [];
let reportingSwitches = false;
let hiddenAt: number | null = null;
let blurAt: number | null = null;
let lastSwitchAt = 0;

const autosave = useAttemptAutosave(attemptId, {
  onServerClock: (_serverNow, remainingSeconds) => syncClock(remainingSeconds),
  onStatusChanged: (status) => {
    if (status === 'EXPIRED') timeoutHandled.value = true;
  },
});

/** 服务端校准：把 remaining 的基准重置成「此刻 = remainingSeconds」 */
let remainingBase = 0;
let syncedAt = 0;
let tickTimer: number | null = null;
let heartbeatTimer: number | null = null;
let leaving = false;

function syncClock(remainingSeconds: number): void {
  remainingBase = Math.max(0, Math.floor(remainingSeconds));
  syncedAt = Date.now();
  remaining.value = remainingBase;
}

const questions = computed(() => session.value?.questions ?? []);
const active = computed(() => session.value?.status === 'IN_PROGRESS' && !finished.value);
const total = computed(() => questions.value.length);
const answered = computed(
  () => questions.value.filter((question) => isAnswered(question, values[question.paperQuestionId])).length,
);
const title = computed(() => {
  const item = session.value;
  if (!item) return '';
  return locale.value.startsWith('vi') ? item.titleVi || item.titleZh : item.titleZh;
});
const paperTitle = computed(() => {
  const item = session.value;
  if (!item) return '';
  return locale.value.startsWith('vi') ? item.paperTitleVi || item.paperTitleZh : item.paperTitleZh;
});
const currentIndex = computed(() =>
  questions.value.findIndex((question) => question.paperQuestionId === currentId.value),
);

const sheetItems = computed<AnswerSheetItem[]>(() =>
  questions.value.map((question, index) => ({
    paperQuestionId: question.paperQuestionId,
    index: index + 1,
    answered: isAnswered(question, values[question.paperQuestionId]),
    flagged: !!flags[question.paperQuestionId],
  })),
);

const saveStateText = computed(() => {
  if (!active.value) return '';
  if (autosave.state.value === 'saving') return t('examAttempt.session.saveState.saving');
  if (autosave.state.value === 'offline') return t('examAttempt.session.saveState.offline');
  if (autosave.state.value === 'error') return t('examAttempt.session.saveState.error');
  if (autosave.state.value === 'pending') return t('examAttempt.session.saveState.pending');
  const stamp = autosave.lastSavedAt.value;
  return stamp
    ? t('examAttempt.session.saveState.savedAt', { time: formatDateTime(stamp, true).slice(11) })
    : t('examAttempt.session.saveState.saved');
});

/** 题面与已存答案回填（本地暂存较新的优先，并自动重传） */
function fillValues(answersSource: ExamAttemptAnswerItem[], mergedJson?: Record<string, string>): void {
  const base = answersToValues(questions.value, answersSource);
  for (const question of questions.value) {
    const json = mergedJson?.[question.paperQuestionId];
    values[question.paperQuestionId] = json
      ? fromAnswerJson(json, question.fillCount)
      : (base[question.paperQuestionId] ?? emptyAnswer(question));
  }
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const data = await examAttemptApi.session(attemptId);
    session.value = data;
    switchCount.value = data.switchCount;
    syncClock(data.remainingSeconds);
    if (data.status === 'IN_PROGRESS') {
      const merged = autosave.hydrate(data.answers);
      // 服务端答案与本地暂存按 answeredAt 合并后再回填，避免刷新丢最新一笔
      fillValues(data.answers, merged);
      currentId.value = data.questions[0]?.paperQuestionId ?? '';
      startTimers();
    } else {
      fillValues(data.answers);
    }
  } catch (error) {
    loadError.value = (error as Error).message || t('common.unknownError');
  } finally {
    loading.value = false;
  }
}

function startTimers(): void {
  stopTimers();
  tickTimer = window.setInterval(() => {
    if (!active.value) return;
    const elapsed = Math.floor((Date.now() - syncedAt) / 1000);
    remaining.value = Math.max(0, remainingBase - elapsed);
    if (remaining.value <= 0) void handleTimeout();
  }, 1000);
  heartbeatTimer = window.setInterval(() => {
    if (!active.value || !navigator.onLine) return;
    void examAttemptApi
      .heartbeat(attemptId)
      .then((result) => {
        syncClock(result.remainingSeconds);
        switchCount.value = result.switchCount;
        void flushSwitchEvents();
        if (result.status !== 'IN_PROGRESS') timeoutHandled.value = true;
      })
      .catch(() => {
        // 心跳失败不打扰作答，下次再来
      });
  }, 30_000);
}

function stopTimers(): void {
  if (tickTimer !== null) window.clearInterval(tickTimer);
  if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
  tickTimer = null;
  heartbeatTimer = null;
}

function handleAnswer(paperQuestionId: string, value: AnswerValue): void {
  if (!active.value) return;
  values[paperQuestionId] = value;
  const question = questions.value.find((item) => item.paperQuestionId === paperQuestionId);
  if (!question) return;
  const json = toAnswerJson(question, value);
  // 清空 / 不足为空答案时不提交：服务端 keys 必须非空、填空必须满空数
  if (json) autosave.queue(paperQuestionId, json);
}

function toggleFlag(paperQuestionId: string): void {
  flags[paperQuestionId] = !flags[paperQuestionId];
}

function jumpTo(paperQuestionId: string): void {
  currentId.value = paperQuestionId;
  sheetVisible.value = false;
  const element = document.getElementById(`q-${paperQuestionId}`);
  element?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function step(offset: number): void {
  const next = questions.value[currentIndex.value + offset];
  if (next) jumpTo(next.paperQuestionId);
}

/** 倒计时到 0：自动交卷（已存答案全部参与判分） */
async function handleTimeout(): Promise<void> {
  if (timeoutHandled.value || !active.value) return;
  timeoutHandled.value = true;
  ElMessage.warning(t('examAttempt.session.timeoutSubmit'));
  await submit(true);
}

async function submit(auto = false): Promise<void> {
  if (!session.value || submitting.value || finished.value || session.value.status !== 'IN_PROGRESS') return;
  if (!auto) {
    const rest = total.value - answered.value;
    try {
      await ElMessageBox.confirm(
        rest > 0
          ? t('examAttempt.session.submitConfirmText', { count: rest })
          : t('examAttempt.session.submitConfirmAll'),
        t('examAttempt.session.submitConfirmTitle'),
        {
          confirmButtonText: t('examAttempt.session.submit'),
          cancelButtonText: t('common.cancel'),
          type: rest > 0 ? 'warning' : 'info',
        },
      );
    } catch {
      return;
    }
  }
  submitting.value = true;
  try {
    await autosave.flushNow();
    const pending = autosave.pendingItems();
    const result = await examAttemptApi.submit(attemptId, pending);
    finished.value = result;
    autosave.clearLocal();
    stopTimers();
    ElMessage.success(t('examAttempt.session.submitDone'));
  } catch (error) {
    timeoutHandled.value = false; // 交卷失败允许再次提交
    ElMessage.error((error as Error).message || t('common.unknownError'));
  } finally {
    submitting.value = false;
  }
}

function backToMine(): void {
  leaving = true;
  void router.replace('/exam/my');
}

/**
 * 防作弊（M3-07）：切屏 / 失焦记录。
 * 切标签时 blur 与 visibilitychange 成对触发，以「页面隐藏」为准记一条；回到页面时带离开时长上报。
 * 上报失败不打扰作答，随心跳或下一次切屏重传；只记录，封卷与处置由阅卷人决定。
 */
const SWITCH_MERGE_MS = 1500;
const SWITCH_MAX_SECONDS = 7200;

function queueSwitchEvent(kind: ExamAttemptEventKind, durationMs: number): void {
  if (!active.value) return;
  const seconds = Math.max(0, Math.min(SWITCH_MAX_SECONDS, Math.round(durationMs / 1000)));
  pendingSwitchEvents.push({ kind, durationSeconds: seconds });
  lastSwitchAt = Date.now();
  switchCount.value += 1;
  void flushSwitchEvents();
}

async function flushSwitchEvents(): Promise<void> {
  if (reportingSwitches || pendingSwitchEvents.length === 0 || !active.value) return;
  reportingSwitches = true;
  const batch = pendingSwitchEvents.splice(0, 20);
  try {
    const result = await examAttemptApi.reportEvents(attemptId, batch);
    switchCount.value = result.switchCount;
  } catch {
    pendingSwitchEvents.unshift(...batch);
  } finally {
    reportingSwitches = false;
  }
}

function onVisibilityChange(): void {
  if (!active.value) return;
  if (document.visibilityState === 'hidden') {
    hiddenAt = hiddenAt ?? Date.now();
    blurAt = null; // 切后台以页面隐藏为准，避免回到页面时重复记一条
    return;
  }
  if (hiddenAt === null) return;
  const duration = Date.now() - hiddenAt;
  hiddenAt = null;
  queueSwitchEvent('VISIBILITY_HIDDEN', duration);
}

function onWindowBlur(): void {
  // 切标签时 blur 先于 visibilitychange，抑制窗口内不单独记
  if (!active.value || document.visibilityState === 'hidden') return;
  if (Date.now() - lastSwitchAt < SWITCH_MERGE_MS) return;
  blurAt = Date.now();
}

function onWindowFocus(): void {
  if (blurAt === null) return;
  const duration = Date.now() - blurAt;
  blurAt = null;
  queueSwitchEvent('WINDOW_BLUR', duration);
}

/** 离开保护：作答中刷新 / 关闭 / 路由离开都提示（切后台不拦，只记服务端断线计数） */
function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (!active.value) return;
  event.preventDefault();
  event.returnValue = '';
}

onBeforeRouteLeave(async () => {
  if (leaving || !active.value) return true;
  try {
    await ElMessageBox.confirm(t('examAttempt.session.leaveConfirm'), t('examAttempt.session.leaveTitle'), {
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel'),
      type: 'warning',
    });
    // 离开前尽力把待同步答案落库，回来还能续答
    await autosave.flushNow();
    autosave.stop();
    return true;
  } catch {
    return false;
  }
});

onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('focus', onWindowFocus);
  void load();
});

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('focus', onWindowFocus);
  void flushSwitchEvents();
  stopTimers();
});
</script>

<template>
  <div v-loading="loading" class="attempt-page">
    <el-alert v-if="loadError" type="error" :closable="false" show-icon :title="loadError" class="attempt-error">
      <div class="attempt-error__actions">
        <el-button size="small" :icon="Refresh" @click="load">{{ t('common.refresh') }}</el-button>
        <el-button size="small" @click="backToMine">{{ t('examAttempt.session.backToMine') }}</el-button>
      </div>
    </el-alert>

    <template v-else-if="session">
      <!-- 交卷 / 超时后的结果页：不展示分数、答案与解析（决策 4） -->
      <el-result
        v-if="!active"
        :icon="finished?.status === 'EXPIRED' || session.status === 'EXPIRED' ? 'warning' : 'success'"
        :title="
          (finished?.status ?? session.status) === 'EXPIRED'
            ? t('examAttempt.session.expiredTitle')
            : t('examAttempt.session.submittedTitle')
        "
        :sub-title="
          (finished?.status ?? session.status) === 'EXPIRED'
            ? t('examAttempt.session.expiredDesc')
            : t('examAttempt.session.submittedDesc')
        "
      >
        <template #extra>
          <div class="attempt-result">
            <div class="attempt-result__row">
              <span>{{ title }}</span>
              <el-tag effect="plain">{{ paperTitle }}</el-tag>
            </div>
            <div class="attempt-result__row">
              <span>{{ t('examAttempt.session.resultAnswered') }}</span>
              <strong>{{ finished?.answeredCount ?? session.answeredCount }} / {{ finished?.questionCount ?? session.questionCount }}</strong>
            </div>
            <div class="attempt-result__row">
              <span>{{ t('examAttempt.session.resultSubmittedAt') }}</span>
              <span>{{ formatDateTime(finished?.submittedAt ?? session.deadlineAt, true) }}</span>
            </div>
            <el-button type="primary" @click="backToMine">{{ t('examAttempt.session.backToMine') }}</el-button>
          </div>
        </template>
      </el-result>

      <template v-else>
        <el-alert
          v-if="switchCount > 0"
          class="attempt-switch-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="t('examAttempt.session.switchNotice', { count: switchCount })"
        />
        <div class="attempt-top">
          <div class="attempt-top__title">
            <h2>{{ title }}</h2>
            <div class="attempt-top__meta">
              <el-tag size="small" effect="plain">{{ paperTitle }}</el-tag>
              <span>{{ t('examAttempt.session.attemptNo', { no: session.attemptNo }) }}</span>
              <span>{{ t('examAttempt.session.progress', { answered: answered, total: total }) }}</span>
            </div>
          </div>
          <div class="attempt-top__side">
            <el-tag :type="autosave.state.value === 'error' || autosave.state.value === 'offline' ? 'warning' : 'success'" effect="plain" size="small">
              {{ saveStateText }}
            </el-tag>
            <ExamCountdown :seconds="remaining" />
            <el-button type="primary" :icon="Check" :loading="submitting" @click="submit(false)">
              {{ t('examAttempt.session.submit') }}
            </el-button>
          </div>
        </div>

        <div class="attempt-body">
          <div class="attempt-flow">
            <ExamQuestionCard
              v-for="(question, index) in questions"
              :key="question.paperQuestionId"
              :question="question"
              :index="index + 1"
              :value="values[question.paperQuestionId] ?? {}"
              :flagged="!!flags[question.paperQuestionId]"
              @update:value="(value) => handleAnswer(question.paperQuestionId, value)"
              @toggle-flag="toggleFlag(question.paperQuestionId)"
            />

            <div class="attempt-flow__foot">
              <el-button :icon="ArrowLeft" :disabled="currentIndex <= 0" @click="step(-1)">
                {{ t('examAttempt.session.prev') }}
              </el-button>
              <el-button
                :icon="ArrowRight"
                :disabled="currentIndex >= total - 1"
                @click="step(1)"
              >
                {{ t('examAttempt.session.next') }}
              </el-button>
              <el-button type="primary" plain :icon="Check" :loading="submitting" @click="submit(false)">
                {{ t('examAttempt.session.submit') }}
              </el-button>
            </div>
          </div>

          <aside class="attempt-side">
            <el-card shadow="never" class="attempt-side__card">
              <template #header>
                <div class="attempt-side__head">
                  <span>{{ t('examAttempt.sheet.title') }}</span>
                  <span class="attempt-side__hint">{{ t('examAttempt.session.autoSaveHint') }}</span>
                </div>
              </template>
              <ExamAnswerSheet :items="sheetItems" :current-id="currentId" @select="jumpTo" />
            </el-card>
          </aside>
        </div>

        <!-- 平板 / 手机：答题卡收进抽屉 -->
        <div class="attempt-mobile-bar">
          <el-button :icon="Document" @click="sheetVisible = true">{{ t('examAttempt.sheet.title') }}</el-button>
          <el-button :icon="Flag" link @click="toggleFlag(currentId)">
            {{ flags[currentId] ? t('examAttempt.session.unflag') : t('examAttempt.session.flag') }}
          </el-button>
          <el-button type="primary" :loading="submitting" @click="submit(false)">
            {{ t('examAttempt.session.submit') }}
          </el-button>
        </div>

        <el-drawer v-model="sheetVisible" :title="t('examAttempt.sheet.title')" direction="btt" size="45%">
          <ExamAnswerSheet :items="sheetItems" :current-id="currentId" @select="jumpTo" />
        </el-drawer>
      </template>
    </template>
  </div>
</template>

<style scoped>
.attempt-page {
  min-height: 60vh;
}

.attempt-error__actions {
  margin-top: 8px;
  display: flex;
  gap: 8px;
}

.attempt-switch-alert {
  margin-bottom: 10px;
}

.attempt-top {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  background: var(--fk-surface);
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
}

.attempt-top__title h2 {
  margin: 0;
  font-size: 17px;
  line-height: 1.4;
}

.attempt-top__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  font-size: 12px;
  color: #909399;
}

.attempt-top__side {
  display: flex;
  align-items: center;
  gap: 10px;
}

.attempt-body {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  margin-top: 14px;
}

.attempt-flow {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.attempt-flow__foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 0 24px;
}

.attempt-side {
  width: 280px;
  flex: none;
  position: sticky;
  top: 92px;
}

.attempt-side__card {
  border-radius: 10px;
}

.attempt-side__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-weight: 600;
}

.attempt-side__hint {
  font-size: 12px;
  font-weight: 400;
  color: #909399;
}

.attempt-mobile-bar {
  display: none;
}

.attempt-result {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 260px;
  font-size: 14px;
}

.attempt-result__row {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  color: var(--el-text-color-regular);
}

@media (max-width: 1023px) {
  .attempt-side {
    display: none;
  }

  .attempt-mobile-bar {
    position: sticky;
    bottom: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    margin-top: 12px;
    background: var(--fk-surface);
    border-top: 1px solid var(--el-border-color-light);
  }

  .attempt-flow :deep(.q-card) {
    scroll-margin-top: 140px;
  }
}
</style>