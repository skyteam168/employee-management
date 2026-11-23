<script setup lang="ts">
/**
 * 证书到期提醒（M1-06）。
 * 汇总口径（过期 / 30 / 60 / 90 天累计）与剩余天数都由后端计算，页面只做展示与窗口切换。
 */
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { CertificateExpiryResult, ExpiringCertificateItem } from '@em/shared';
import { employeeSkillApi } from '@/api/employeeSkill';
import { useAppStore } from '@/stores';

const { t } = useI18n();
const appStore = useAppStore();

const loading = ref(false);
const days = ref(30);
const result = ref<CertificateExpiryResult | null>(null);

const windowOptions = computed(() => [
  { value: 30, label: t('certAlert.window.d30') },
  { value: 60, label: t('certAlert.window.d60') },
  { value: 90, label: t('certAlert.window.d90') },
  { value: 365, label: t('certAlert.window.d365') },
]);

const summary = computed(
  () => result.value?.summary ?? { expired: 0, within30: 0, within60: 0, within90: 0 },
);
const items = computed<ExpiringCertificateItem[]>(() => result.value?.items ?? []);

const pickName = (zh?: string | null, vi?: string | null): string => {
  if (appStore.locale === 'vi-VN') return vi || zh || '';
  return zh || vi || '';
};

const statusTagType = (status: ExpiringCertificateItem['status']): 'danger' | 'warning' | 'success' | 'info' => {
  if (status === 'EXPIRED') return 'danger';
  if (status === 'EXPIRING') return 'warning';
  if (status === 'VALID') return 'success';
  return 'info';
};

const daysLeftLabel = (row: ExpiringCertificateItem): string => {
  if (row.daysLeft === null || row.daysLeft === undefined) return t('empSkill.noExpire');
  return row.daysLeft < 0
    ? t('certAlert.days.expired', { days: Math.abs(row.daysLeft) })
    : t('certAlert.days.left', { days: row.daysLeft });
};

async function fetchData(): Promise<void> {
  loading.value = true;
  try {
    result.value = await employeeSkillApi.expiring({ days: days.value });
  } finally {
    loading.value = false;
  }
}

onMounted(fetchData);
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h2>{{ t('certAlert.title') }}</h2>
        <p class="subtitle">{{ t('certAlert.subtitle') }}</p>
      </div>
    </div>

    <el-row :gutter="16" class="summary-row">
      <el-col :span="6">
        <el-card shadow="never" class="summary-card danger">
          <div class="summary-label">{{ t('certAlert.summary.expired') }}</div>
          <div class="summary-value">{{ summary.expired }}</div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="never" class="summary-card warning">
          <div class="summary-label">{{ t('certAlert.summary.within30') }}</div>
          <div class="summary-value">{{ summary.within30 }}</div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="never" class="summary-card">
          <div class="summary-label">{{ t('certAlert.summary.within60') }}</div>
          <div class="summary-value">{{ summary.within60 }}</div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="never" class="summary-card">
          <div class="summary-label">{{ t('certAlert.summary.within90') }}</div>
          <div class="summary-value">{{ summary.within90 }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-form :inline="true" class="filter-form" @submit.prevent>
      <el-form-item :label="t('certAlert.filter.days')">
        <el-select v-model="days" style="width: 150px" @change="fetchData">
          <el-option v-for="opt in windowOptions" :key="opt.value" :value="opt.value" :label="opt.label" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button @click="fetchData">{{ t('certAlert.action.refresh') }}</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="items" border>
      <el-table-column prop="employeeNo" :label="t('certAlert.column.employeeNo')" width="110" />
      <el-table-column prop="displayName" :label="t('certAlert.column.displayName')" width="130" />
      <el-table-column :label="t('certAlert.column.dept')" min-width="160">
        <template #default="{ row }">{{ pickName(row.deptNameZh, row.deptNameVi) || '—' }}</template>
      </el-table-column>
      <el-table-column prop="certName" :label="t('certAlert.column.certName')" min-width="180" />
      <el-table-column prop="certNo" :label="t('certAlert.column.certNo')" width="150" />
      <el-table-column prop="issuer" :label="t('certAlert.column.issuer')" min-width="150" />
      <el-table-column prop="expireDate" :label="t('certAlert.column.expireDate')" width="120" />
      <el-table-column :label="t('certAlert.column.daysLeft')" width="130">
        <template #default="{ row }">{{ daysLeftLabel(row) }}</template>
      </el-table-column>
      <el-table-column :label="t('certAlert.column.status')" width="110" align="center">
        <template #default="{ row }">
          <el-tag :type="statusTagType(row.status)">{{ t(`certAlert.status.${row.status}`) }}</el-tag>
        </template>
      </el-table-column>
      <template #empty>{{ t('certAlert.empty') }}</template>
    </el-table>
  </div>
</template>

<style scoped>
.page-header h2 {
  margin: 0 0 4px;
  font-size: 20px;
}

.subtitle {
  margin: 0 0 16px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.summary-row {
  margin-bottom: 16px;
}

.summary-card {
  text-align: center;
  border-left: 3px solid var(--el-border-color);
}

.summary-card.danger {
  border-left-color: var(--el-color-danger);
}

.summary-card.warning {
  border-left-color: var(--el-color-warning);
}

.summary-label {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  margin-bottom: 6px;
}

.summary-value {
  font-size: 24px;
  font-weight: 600;
}

.filter-form {
  margin-bottom: 8px;
}
</style>