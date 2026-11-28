<!--
  员工头像（M6-29）
  - 照片接口受登录保护（img 标签带不了 Authorization），故统一走 `GET /employees/:id/photo` 取 blob，
    再转 objectURL 交给 el-avatar；
  - 无照片 / 拉取失败 / 无权限：回退姓名首字母，不弹错误（列表里逐行报错会刷屏）；
  - objectURL 按 `员工id:fileId` 复用（分页来回翻不重复拉图），超过上限按 FIFO 回收，避免内存泄漏。
-->
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import employeeApi from '@/api/employee';

/** 缓存上限：一页最多 100 行，留 200 条足够翻两页，再多就回收最早的 */
const CACHE_LIMIT = 200;
const urlCache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

function remember(key: string, url: string): void {
  urlCache.set(key, url);
  while (urlCache.size > CACHE_LIMIT) {
    const oldest = urlCache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    const stale = urlCache.get(oldest);
    urlCache.delete(oldest);
    if (stale) URL.revokeObjectURL(stale);
  }
}

async function loadUrl(employeeId: string, key: string): Promise<string | null> {
  const cached = urlCache.get(key);
  if (cached) return cached;
  const inflight = pending.get(key);
  if (inflight) return inflight;
  const task = (async (): Promise<string | null> => {
    try {
      const blob = await employeeApi.photoBlob(employeeId);
      const url = URL.createObjectURL(blob);
      remember(key, url);
      return url;
    } catch {
      // 没有照片或越权：静默回退首字母
      return null;
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, task);
  return task;
}

const props = withDefaults(
  defineProps<{
    /** 员工 id（拉照片用） */
    employeeId?: string | null;
    /** 员工档案 photoFileId；为空表示没有照片 */
    fileId?: string | null;
    /** 无照片时的首字母来源（姓名） */
    name?: string | null;
    /** 头像直径（px） */
    size?: number;
  }>(),
  { employeeId: null, fileId: null, name: '', size: 34 },
);

const src = ref('');
const initial = computed(() => (props.name || '?').trim().slice(0, 1).toUpperCase() || '?');

/** 切换员工/换照片后旧响应作废，避免串图 */
let seq = 0;

watch(
  () => [props.employeeId, props.fileId] as const,
  async ([employeeId, fileId]) => {
    const current = ++seq;
    if (!employeeId || !fileId) {
      src.value = '';
      return;
    }
    const url = await loadUrl(employeeId, `${employeeId}:${fileId}`);
    if (current !== seq) return;
    src.value = url ?? '';
  },
  { immediate: true },
);
</script>

<template>
  <el-avatar :size="size" :src="src || undefined" class="emp-avatar">{{ initial }}</el-avatar>
</template>

<style scoped>
.emp-avatar {
  flex: none;
  background: var(--el-fill-color-dark);
  color: var(--el-text-color-regular);
  font-size: 13px;
}
</style>