<!--
  题目配图展示（M3-10）
  - 图片走受登录保护的读取接口，img 标签带不了 Authorization，所以先取 blob 再转 objectURL；
  - 同一 objectKey 全站只取一次（模块级缓存），作答页几十张图也不会重复请求。
-->
<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { examQuestionApi } from '@/api/exam';

const props = withDefaults(
  defineProps<{
    /** StorageService objectKey；空表示不渲染 */
    imageKey?: string | null;
    maxHeight?: number;
    alt?: string;
  }>(),
  { imageKey: null, maxHeight: 220, alt: '' },
);

/** objectKey → objectURL（全局缓存，组件卸载不回收，避免来回切题重复拉图） */
const urlCache = new Map<string, string>();
const loadingKeys = new Set<string>();
const src = ref('');
const failed = ref(false);

async function load(key: string | null | undefined): Promise<void> {
  failed.value = false;
  if (!key) {
    src.value = '';
    return;
  }
  const cached = urlCache.get(key);
  if (cached) {
    src.value = cached;
    return;
  }
  src.value = '';
  if (loadingKeys.has(key)) return;
  loadingKeys.add(key);
  try {
    const blob = await examQuestionApi.imageBlob(key);
    const url = URL.createObjectURL(blob);
    urlCache.set(key, url);
    if (props.imageKey === key) src.value = url;
  } catch {
    if (props.imageKey === key) failed.value = true;
  } finally {
    loadingKeys.delete(key);
  }
}

watch(() => props.imageKey, load, { immediate: true });

onBeforeUnmount(() => {
  // objectURL 交给缓存复用，不在这里 revoke
});
</script>

<template>
  <div v-if="imageKey" class="exam-image">
    <el-image
      v-if="src"
      :src="src"
      :alt="alt"
      fit="contain"
      :style="{ maxHeight: `${maxHeight}px` }"
      :preview-src-list="[src]"
      preview-teleported
      class="exam-image__img"
    />
    <div v-else-if="failed" class="exam-image__error">{{ alt || '图片加载失败' }}</div>
    <el-skeleton v-else animated class="exam-image__skeleton">
      <template #template>
        <el-skeleton-item variant="image" :style="{ height: `${Math.min(maxHeight, 120)}px` }" />
      </template>
    </el-skeleton>
  </div>
</template>

<style scoped>
.exam-image {
  margin: 8px 0;
  width: 100%;
}
.exam-image__img {
  display: block;
  max-width: 360px;
  width: auto;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: #fff;
}
.exam-image__skeleton {
  max-width: 240px;
}
.exam-image__error {
  font-size: 12px;
  color: var(--el-color-danger);
}
</style>