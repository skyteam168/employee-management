<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

const { t } = useI18n();
const router = useRouter();
</script>

<template>
  <div class="not-found">
    <el-result icon="error" :title="t('error.notFoundTitle')" :sub-title="t('error.notFoundDesc')">
      <template #extra>
        <el-button type="primary" @click="router.replace('/dashboard')">
          {{ t('error.goHome') }}
        </el-button>
      </template>
    </el-result>
  </div>
</template>

<style scoped>
.not-found {
  display: grid;
  place-items: center;
  min-height: 100vh;
  background: var(--fk-bg);
}
</style>