<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { PENDING_MILESTONE } from '@/router/view-registry';
import { useAuthStore } from '@/stores/auth';
import { menuLabel } from '@/utils/menu';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const routePath = computed(() => route.path);
const menu = computed(() => auth.menus.find((item) => item.code === String(route.name ?? '')));
const title = computed(() => (menu.value ? menuLabel(menu.value) : t('pending.title')));
</script>

<template>
  <div class="pending page-card">
    <el-result
      icon="info"
      :title="title"
      :sub-title="t('pending.desc', { milestone: PENDING_MILESTONE, api: '/api/v1' })"
    >
      <template #extra>
        <el-descriptions :column="1" border size="small" class="pending-meta">
          <el-descriptions-item :label="t('pending.route')">{{ routePath }}</el-descriptions-item>
          <el-descriptions-item :label="t('pending.permission')">
            <code>{{ route.meta.permission ?? '-' }}</code>
          </el-descriptions-item>
          <el-descriptions-item :label="t('common.buildTag')">{{ PENDING_MILESTONE }}</el-descriptions-item>
        </el-descriptions>
        <el-button type="primary" plain @click="router.push('/dashboard')">
          {{ t('pending.backDashboard') }}
        </el-button>
      </template>
    </el-result>
  </div>
</template>

<style scoped>
.pending {
  display: grid;
  place-items: center;
  min-height: 420px;
  padding: 24px;
}

.pending-meta {
  max-width: 420px;
  margin: 0 auto 18px;
  text-align: left;
}
</style>