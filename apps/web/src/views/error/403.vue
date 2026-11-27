<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();

/** 被拦下的目标路径（由路由守卫带过来），让用户知道是哪个地址没权限 */
const fromPath = computed(() => (typeof route.query.from === 'string' ? route.query.from : ''));
</script>

<template>
  <div class="error-page page-card">
    <el-result icon="warning" :title="t('error.forbiddenTitle')" :sub-title="t('error.forbiddenDesc')">
      <template #extra>
        <p v-if="fromPath" class="from">{{ t('error.forbiddenFrom', { path: fromPath }) }}</p>
        <el-button type="primary" @click="router.replace('/dashboard')">
          {{ t('error.goHome') }}
        </el-button>
      </template>
    </el-result>
  </div>
</template>

<style scoped>
.error-page {
  display: grid;
  place-items: center;
  min-height: 420px;
}

.from {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--fk-text-muted);
}
</style>