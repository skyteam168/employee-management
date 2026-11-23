<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
</script>

<template>
  <div class="error-page page-card">
    <el-result icon="warning" :title="t('error.forbiddenTitle')" :sub-title="t('error.forbiddenDesc')">
      <template #extra>
        <p v-if="route.query.from" class="from">{{ route.query.from }}</p>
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