/**
 * 作答自动保存（M3-05 方案 §七）：
 * - 每题作答立即写本地暂存 `em:exam:attempt:<attemptId>`，断网 / 刷新不丢；
 * - 800ms 防抖批量 PATCH（服务端限 20 条/次），失败保留队列，10s 后与 online 事件重试；
 * - 刷新续答时本地与服务端按 answeredAt 合并，本地较新的重新上传（服务端只在更新时覆盖）；
 * - 交卷成功后清本地。
 */
import { onBeforeUnmount, ref, type Ref } from 'vue';
import type { ExamAnswerSaveItem, ExamAttemptAnswerItem } from '@em/shared';
import examAttemptApi from '@/api/examAttempt';

export type SaveState = 'idle' | 'saving' | 'saved' | 'pending' | 'offline' | 'error';

interface DraftEntry {
  answerJson: string;
  answeredAt: string;
}

export interface UseAttemptAutosaveOptions {
  /** 每次服务端回包后校准倒计时（服务端时间为准，不信任本地时钟） */
  onServerClock?: (serverNow: string, remainingSeconds: number) => void;
  /** 保存过程中发现记录已超时/已交卷等，交给页面处理 */
  onStatusChanged?: (status: 'EXPIRED' | 'SUBMITTED') => void;
}

const DEBOUNCE_MS = 800;
const RETRY_MS = 10_000;
const BATCH_MAX = 20;

export const attemptStorageKey = (attemptId: string): string => `em:exam:attempt:${attemptId}`;

const readLocal = (key: string): Record<string, DraftEntry> => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const result: Record<string, DraftEntry> = {};
    for (const [paperQuestionId, value] of Object.entries(parsed as Record<string, unknown>)) {
      const entry = value as Partial<DraftEntry>;
      if (typeof entry?.answerJson === 'string' && typeof entry?.answeredAt === 'string') {
        result[paperQuestionId] = { answerJson: entry.answerJson, answeredAt: entry.answeredAt };
      }
    }
    return result;
  } catch {
    return {};
  }
};

export function useAttemptAutosave(attemptId: string, options: UseAttemptAutosaveOptions = {}) {
  const storageKey = attemptStorageKey(attemptId);
  /** 本地暂存（含已同步与待同步），交卷成功后清空 */
  let draft: Record<string, DraftEntry> = {};
  /** 待同步队列：paperQuestionId -> 待上传的 answeredAt */
  const dirty = new Map<string, string>();

  const state = ref<SaveState>('idle');
  const lastSavedAt: Ref<string | null> = ref(null);
  /** 本地作答条数（交卷提示与题卡用） */
  const answeredCount = ref(0);

  let debounceTimer: number | null = null;
  let retryTimer: number | null = null;
  let flushing = false;
  let disposed = false;
  let stopped = false;

  const clearTimers = () => {
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    debounceTimer = null;
    retryTimer = null;
  };

  const persist = () => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // 隐私模式 / 配额满：只影响本地暂存，不阻断作答
    }
  };

  const countAnswered = () => {
    answeredCount.value = Object.keys(draft).length;
  };

  const refreshState = () => {
    if (dirty.size === 0) {
      state.value = 'saved';
    } else if (!navigator.onLine) {
      state.value = 'offline';
    } else {
      state.value = 'pending';
    }
  };

  /** 待同步答案（交卷时随 submit 一起提交，避免再走一次 PATCH） */
  const pendingItems = (): ExamAnswerSaveItem[] => {
    const items: ExamAnswerSaveItem[] = [];
    for (const [paperQuestionId, answeredAt] of dirty) {
      const entry = draft[paperQuestionId];
      if (entry && entry.answeredAt === answeredAt) {
        items.push({ paperQuestionId, answerJson: entry.answerJson, answeredAt });
      }
    }
    return items;
  };

  const flush = async (): Promise<boolean> => {
    if (disposed || stopped || flushing) return dirty.size === 0;
    if (dirty.size === 0) return true;
    if (!navigator.onLine) {
      state.value = 'offline';
      scheduleRetry();
      return false;
    }
    flushing = true;
    clearTimers();
    state.value = 'saving';
    try {
      while (dirty.size > 0) {
        const batch = pendingItems().slice(0, BATCH_MAX);
        if (batch.length === 0) break;
        const result = await examAttemptApi.save(attemptId, batch);
        // 只清理「发出的那条仍是最新」的项，期间又改过的留在队列里
        for (const item of batch) {
          if (dirty.get(item.paperQuestionId) === item.answeredAt) dirty.delete(item.paperQuestionId);
        }
        lastSavedAt.value = result.savedAt || result.serverNow;
        options.onServerClock?.(result.serverNow, result.remainingSeconds);
      }
      flushing = false;
      refreshState();
      return dirty.size === 0;
    } catch (error) {
      flushing = false;
      const status = (error as { response?: { data?: { code?: number } } })?.response?.data?.code;
      // 超时 / 已交卷：服务端已封存，停掉自动保存由页面接手
      if (status === 4035) {
        stopped = true;
        return false;
      }
      state.value = navigator.onLine ? 'error' : 'offline';
      scheduleRetry();
      return false;
    }
  };

  const scheduleRetry = () => {
    if (disposed || stopped || retryTimer !== null) return;
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      void flush();
    }, RETRY_MS);
  };

  const scheduleFlush = (delay = DEBOUNCE_MS) => {
    if (disposed || stopped) return;
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      void flush();
    }, delay);
  };

  /**
   * 续答合并：服务端答案为底，本地暂存更新的覆盖并进待同步队列。
   * 返回合并后的 answerJson 字典，供页面回填控件。
   */
  const hydrate = (serverAnswers: ExamAttemptAnswerItem[]): Record<string, string> => {
    const merged: Record<string, string> = {};
    for (const answer of serverAnswers) merged[answer.paperQuestionId] = answer.answerJson;

    draft = {};
    for (const answer of serverAnswers) {
      draft[answer.paperQuestionId] = { answerJson: answer.answerJson, answeredAt: answer.answeredAt };
    }
    const local = readLocal(storageKey);
    for (const [paperQuestionId, entry] of Object.entries(local)) {
      const stored = draft[paperQuestionId];
      if (!stored || new Date(entry.answeredAt).getTime() > new Date(stored.answeredAt).getTime()) {
        draft[paperQuestionId] = entry;
        merged[paperQuestionId] = entry.answerJson;
        dirty.set(paperQuestionId, entry.answeredAt);
      }
    }
    countAnswered();
    lastSavedAt.value = null;
    persist();
    refreshState();
    if (dirty.size > 0) scheduleFlush(0);
    return merged;
  };

  /** 单题作答：先写本地，再排队上传 */
  const queue = (paperQuestionId: string, answerJson: string) => {
    if (disposed || stopped) return;
    const entry: DraftEntry = { answerJson, answeredAt: new Date().toISOString() };
    draft[paperQuestionId] = entry;
    dirty.set(paperQuestionId, entry.answeredAt);
    countAnswered();
    persist();
    state.value = 'pending';
    scheduleFlush();
  };

  /** 交卷前强刷：把队列里的答案尽量全部落库 */
  const flushNow = async (): Promise<boolean> => {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    return flush();
  };

  /** 交卷成功 / 记录作废后清本地暂存 */
  const clearLocal = () => {
    stopped = true;
    clearTimers();
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // 忽略
    }
  };

  const onOnline = () => {
    if (dirty.size > 0) void flush();
  };
  const onVisibility = () => {
    // 切后台前把待同步答案推上去，回来时刷一次服务端时间
    if (document.visibilityState === 'hidden' && dirty.size > 0) void flush();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);

  onBeforeUnmount(() => {
    disposed = true;
    clearTimers();
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibility);
  });

  return {
    state,
    lastSavedAt,
    answeredCount,
    hydrate,
    queue,
    flushNow,
    pendingItems,
    clearLocal,
    pendingCount: () => dirty.size,
    stop: () => {
      stopped = true;
      clearTimers();
    },
  };
}

export type AttemptAutosave = ReturnType<typeof useAttemptAutosave>;