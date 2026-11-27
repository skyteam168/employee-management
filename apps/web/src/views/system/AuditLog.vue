<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('audit.title') }}</h2>
            <p class="page__subtitle">{{ t('audit.subtitle') }}</p>
          </div>
          <el-tag type="info" effect="plain">{{ t('audit.countHint', { total }) }}</el-tag>
        </div>
      </template>

      <!-- 筛选区（rule.md §7.2：筛选 → 操作 → 表格 → 分页） -->
      <el-form :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="t('audit.filter.username')">
          <el-input
            v-model="query.username"
            :placeholder="t('audit.filter.usernamePlaceholder')"
            clearable
            style="width: 180px"
            @keyup.enter="handleSearch"
            @clear="handleSearch"
          />
        </el-form-item>
        <el-form-item :label="t('audit.filter.module')">
          <el-select
            v-model="query.module"
            clearable
            filterable
            allow-create
            default-first-option
            style="width: 160px"
            :placeholder="t('audit.filter.modulePlaceholder')"
            @change="handleSearch"
          >
            <el-option v-for="item in modules" :key="item" :label="moduleLabel(item)" :value="item" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('audit.filter.action')">
          <el-input
            v-model="query.action"
            :placeholder="t('audit.filter.actionPlaceholder')"
            clearable
            style="width: 170px"
            @keyup.enter="handleSearch"
            @clear="handleSearch"
          />
        </el-form-item>
        <el-form-item :label="t('audit.filter.result')">
          <el-select
            v-model="query.success"
            clearable
            style="width: 130px"
            :placeholder="t('audit.filter.allResult')"
            @change="handleSearch"
          >
            <el-option :label="t('audit.result.success')" :value="true" />
            <el-option :label="t('audit.result.fail')" :value="false" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('audit.filter.dateRange')">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            :start-placeholder="t('audit.filter.startDate')"
            :end-placeholder="t('audit.filter.endDate')"
            style="width: 260px"
            @change="handleSearch"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="handleSearch">{{ t('common.search') }}</el-button>
          <el-button :icon="Refresh" @click="handleReset">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>

      <div class="action-bar">
        <el-button :icon="Refresh" :loading="loading" @click="fetchList">{{ t('audit.action.refresh') }}</el-button>
        <span class="action-bar__total">{{ t('audit.countHint', { total }) }}</span>
      </div>

      <el-alert v-if="loadError" :title="loadError" type="error" show-icon :closable="false" class="load-error" />

      <el-table v-loading="loading" :data="rows" border stripe class="audit-table" :empty-text="t('audit.empty')">
        <el-table-column :label="t('audit.column.time')" width="160" fixed="left">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column :label="t('audit.column.username')" width="130">
          <template #default="{ row }">
            <strong v-if="row.username">{{ row.username }}</strong>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('audit.column.module')" width="120">
          <template #default="{ row }">{{ moduleLabel(row.module) }}</template>
        </el-table-column>
        <el-table-column :label="t('audit.column.action')" width="130" prop="action" />
        <el-table-column :label="t('audit.column.target')" min-width="150">
          <template #default="{ row }">
            <span v-if="row.targetType" class="mono">{{ row.targetType }}:{{ shortId(row.targetId) }}</span>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('audit.column.result')" width="100">
          <template #default="{ row }">
            <el-tag :type="row.success ? 'success' : 'danger'" size="small">
              {{ row.success ? t('audit.result.success') : t('audit.result.fail') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('audit.column.duration')" width="100">
          <template #default="{ row }">
            <span v-if="row.durationMs !== null">{{ row.durationMs }} ms</span>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('audit.column.path')" min-width="240" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="mono">{{ row.method ? `${row.method} ` : '' }}{{ row.path ?? '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('audit.column.ip')" width="130">
          <template #default="{ row }">
            <span class="mono">{{ row.ip ?? '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('audit.column.actions')" width="90" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)">{{ t('audit.action.detail') }}</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="pager">
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[20, 50, 100, 200]"
          layout="total, sizes, prev, pager, next, jumper"
          background
          @current-change="fetchList"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <el-drawer v-model="detailVisible" :title="t('audit.detail.title')" size="520px" destroy-on-close>
      <el-descriptions v-if="detail" :column="1" border size="small">
        <el-descriptions-item :label="t('audit.detail.time')">{{ formatTime(detail.createdAt, true) }}</el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.operator')">
          {{ detail.username ?? '—' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.module')">{{ moduleLabel(detail.module) }}</el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.action')">{{ detail.action }}</el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.target')">
          <span v-if="detail.targetType" class="mono">{{ detail.targetType }}:{{ detail.targetId }}</span>
          <span v-else class="muted">—</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.request')">
          <span class="mono">{{ detail.method ?? '' }} {{ detail.path ?? '' }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.result')">
          <el-tag :type="detail.success ? 'success' : 'danger'" size="small">
            {{ detail.success ? t('audit.result.success') : t('audit.result.fail') }}
          </el-tag>
          <span v-if="detail.errorCode !== null" class="error-code">{{ t('audit.detail.errorCode') }}: {{ detail.errorCode }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.duration')">
          {{ detail.durationMs !== null ? `${detail.durationMs} ms` : '—' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.ip')">
          <span class="mono">{{ detail.ip ?? '—' }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.userAgent')">
          <span class="mono break">{{ detail.userAgent ?? '—' }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.traceId')">
          <span class="mono break">{{ detail.traceId ?? '—' }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('audit.detail.payload')">
          <pre v-if="payloadText" class="payload">{{ payloadText }}</pre>
          <span v-else class="muted">{{ t('audit.detail.empty') }}</span>
        </el-descriptions-item>
      </el-descriptions>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
/**
 * 审计日志页（M0-20）。
 * - 列表接口 /audit-logs，模块下拉来自 /audit-logs/modules；详情 /audit-logs/:id 才带入参
 * - 数据范围由后端收口：非 ALL 范围只能看到本人记录，页面不再做过滤
 * - 只读页面，不提供任何写操作
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Refresh, Search } from '@element-plus/icons-vue';
import auditApi, { type AuditLogDetail, type AuditLogItem } from '@/api/audit';
import { formatDateTime } from '@/utils/datetime';

const { t, te } = useI18n();

const rows = ref<AuditLogItem[]>([]);
const total = ref(0);
const loading = ref(false);
const loadError = ref('');
const modules = ref<string[]>([]);

const dateRange = ref<[string, string] | null>(null);

const query = reactive({
  page: 1,
  pageSize: 20,
  username: '',
  module: '',
  action: '',
  success: undefined as boolean | undefined,
});

const detailVisible = ref(false);
const detail = ref<AuditLogDetail | null>(null);

const payloadText = computed(() => {
  const payload = detail.value?.payload;
  if (!payload) return '';
  try {
    return JSON.stringify(payload, null, 2);
  } catch {
    return String(payload);
  }
});

/** 模块词条走 audit.module.<code>，未收录的直接显示原文（te 先判断，避免 vue-i18n 缺失告警） */
function moduleLabel(code: string): string {
  const key = `audit.module.${code}`;
  return te(key) ? t(key) : code;
}

function formatTime(value?: string | null, withSeconds = false): string {
  return formatDateTime(value, withSeconds);
}

function shortId(id?: string | null): string {
  return id ? id.slice(0, 8) : '—';
}

async function loadModules(): Promise<void> {
  try {
    const list = await auditApi.modules();
    modules.value = list.map((item) => item.module);
  } catch {
    modules.value = [];
  }
}

async function fetchList(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await auditApi.list({
      page: query.page,
      pageSize: query.pageSize,
      username: query.username || undefined,
      module: query.module || undefined,
      action: query.action || undefined,
      success: query.success,
      dateFrom: dateRange.value?.[0] ? `${dateRange.value[0]}T00:00:00.000` : undefined,
      dateTo: dateRange.value?.[1] ? `${dateRange.value[1]}T23:59:59.999` : undefined,
    });
    rows.value = result.items;
    total.value = result.total;
  } catch (error) {
    loadError.value = (error as Error).message || t('common.unknownError');
    rows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

function handleSearch(): void {
  query.page = 1;
  void fetchList();
}

function handleReset(): void {
  query.username = '';
  query.module = '';
  query.action = '';
  query.success = undefined;
  dateRange.value = null;
  query.page = 1;
  void fetchList();
}

function handleSizeChange(): void {
  query.page = 1;
  void fetchList();
}

async function openDetail(row: AuditLogItem): Promise<void> {
  detail.value = null;
  detailVisible.value = true;
  try {
    detail.value = await auditApi.detail(row.id);
  } catch {
    // 拦截器已提示
    detailVisible.value = false;
  }
}

onMounted(async () => {
  await loadModules();
  await fetchList();
});
</script>

<style scoped>
.page {
  padding: 4px 0 16px;
}

.page__card {
  border-radius: 10px;
}

.page__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.page__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--fk-text-strong, #1f2d3d);
}

.page__subtitle {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}

.filter-form {
  margin-bottom: 4px;
}

.action-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.action-bar__total {
  margin-left: auto;
  font-size: 13px;
  color: var(--fk-text-muted, #909399);
}

.load-error {
  margin-bottom: 12px;
}

.audit-table :deep(.cell) {
  font-size: 13px;
}

.mono {
  font-family: var(--fk-font-mono, Consolas, monospace);
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}

.break {
  word-break: break-all;
}

.muted {
  color: var(--fk-text-muted, #c0c4cc);
}

.error-code {
  margin-left: 8px;
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}

.payload {
  margin: 0;
  max-height: 320px;
  overflow: auto;
  font-family: var(--fk-font-mono, Consolas, monospace);
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}
</style>