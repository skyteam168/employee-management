<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('appraisal.template.title') }}</h2>
            <p class="page__subtitle">{{ t('appraisal.template.subtitle') }}</p>
          </div>
          <div class="page__header-actions">
            <el-button :icon="Refresh" @click="refresh">{{ t('appraisal.template.action.refresh') }}</el-button>
            <el-button
              v-if="canManage"
              type="primary"
              :icon="Plus"
              @click="openCreate"
            >
              {{ t('appraisal.template.action.create') }}
            </el-button>
          </div>
        </div>
      </template>

      <!-- 指标与列表同口径（后端同一 where），随筛选联动 -->
      <div class="metrics">
        <div class="metrics__item">
          <span class="metrics__label">{{ t('appraisal.template.metric.total') }}</span>
          <span class="metrics__value">{{ summary.total }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('appraisal.template.metric.draft') }}</span>
          <span class="metrics__value">{{ summary.draft }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('appraisal.template.metric.active') }}</span>
          <span class="metrics__value metrics__value--success">{{ summary.active }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('appraisal.template.metric.archived') }}</span>
          <span class="metrics__value">{{ summary.archived }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('appraisal.template.metric.activeIndicators') }}</span>
          <span class="metrics__value">{{ summary.activeIndicators }}</span>
        </div>
      </div>

      <el-form :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="t('appraisal.template.filter.keyword')">
          <el-input
            v-model="query.keyword"
            :placeholder="t('appraisal.template.filter.keywordPlaceholder')"
            clearable
            style="width: 220px"
            @keyup.enter="handleSearch"
            @clear="handleSearch"
          />
        </el-form-item>
        <el-form-item :label="t('appraisal.template.filter.status')">
          <el-select v-model="query.status" clearable style="width: 160px" @change="handleSearch">
            <el-option
              v-for="item in STATUS_OPTIONS"
              :key="item"
              :label="t(`appraisal.template.status.${item}`)"
              :value="item"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="handleSearch">
            {{ t('talk.action.search') }}
          </el-button>
          <el-button @click="handleReset">{{ t('talk.action.reset') }}</el-button>
        </el-form-item>
      </el-form>

      <p class="count-hint">{{ t('appraisal.template.countHint', { total }) }}</p>

      <el-alert
        v-if="loadError"
        :title="loadError"
        type="error"
        show-icon
        :closable="false"
        class="load-error"
      />

      <el-table v-loading="loading" :data="rows" border stripe :empty-text="t('common.noData')">
        <el-table-column prop="code" :label="t('appraisal.template.column.code')" width="150" />
        <el-table-column :label="t('appraisal.template.column.name')" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ pickName(row.nameZh, row.nameVi, row.nameEn) }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.column.status')" width="110">
          <template #default="{ row }">
            <el-tag :type="statusTagType(row.status)" size="small">
              {{ t(`appraisal.template.status.${row.status}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.column.indicators')" width="90" align="right">
          <template #default="{ row }">{{ row.indicatorCount }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.column.weight')" width="110" align="right">
          <template #default="{ row }">
            <span :class="weightClass(row.totalWeight)">{{ formatNumber(row.totalWeight) }}%</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.column.grades')" width="110" align="right">
          <template #default="{ row }">{{ row.gradeCount }}</template>
        </el-table-column>
        <el-table-column prop="maxScore" :label="t('appraisal.template.form.maxScore')" width="90" align="right" />
        <el-table-column :label="t('appraisal.template.column.updatedAt')" width="160">
          <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.template.column.actions')" width="230" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">{{ t('appraisal.template.action.edit') }}</el-button>
            <template v-if="canManage">
              <el-button
                v-if="row.status !== 'ACTIVE'"
                link
                type="success"
                :loading="actingId === row.id"
                @click="changeStatus(row, 'ACTIVE')"
              >
                {{ t('appraisal.template.action.activate') }}
              </el-button>
              <el-button
                v-else
                link
                type="warning"
                :loading="actingId === row.id"
                @click="changeStatus(row, 'ARCHIVED')"
              >
                {{ t('appraisal.template.action.archive') }}
              </el-button>
              <el-button
                v-if="row.status === 'ARCHIVED'"
                link
                type="primary"
                :loading="actingId === row.id"
                @click="changeStatus(row, 'DRAFT')"
              >
                {{ t('appraisal.template.action.backToDraft') }}
              </el-button>
              <el-button
                v-if="row.status !== 'ACTIVE'"
                link
                type="danger"
                :loading="actingId === row.id"
                @click="removeTemplate(row)"
              >
                {{ t('appraisal.template.action.remove') }}
              </el-button>
            </template>
          </template>
        </el-table-column>
      </el-table>

      <div class="pager">
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next, jumper"
          background
          @current-change="fetchList"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <AppraisalTemplateFormDrawer
      v-model="formVisible"
      :template-id="editingId"
      @changed="refresh"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * 考核模板列表（M2-03）。
 * - 模板为全厂配置，不参与数据范围裁剪，权限靠 appraisal:template:read / manage；
 * - 指标与统计同口径：后端同一个 where；
 * - 启用/归档/退回草稿走独立的状态接口，启用前服务端会校验权重与评分区间。
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus, Refresh, Search } from '@element-plus/icons-vue';
import type {
  AppraisalTemplateListItem,
  AppraisalTemplateStatus,
  AppraisalTemplateSummary,
} from '@em/shared';
import { appraisalTemplateApi, type AppraisalTemplateQuery } from '@/api/appraisal';
import { formatDateTime } from '@/utils/datetime';
import { useAppStore, useAuthStore } from '@/stores';
import AppraisalTemplateFormDrawer from './AppraisalTemplateFormDrawer.vue';

const { t } = useI18n();
const authStore = useAuthStore();
const appStore = useAppStore();

const STATUS_OPTIONS: AppraisalTemplateStatus[] = ['DRAFT', 'ACTIVE', 'ARCHIVED'];

const rows = ref<AppraisalTemplateListItem[]>([]);
const total = ref(0);
const loading = ref(false);
const loadError = ref('');
const actingId = ref('');
const summary = ref<AppraisalTemplateSummary>({
  total: 0,
  draft: 0,
  active: 0,
  archived: 0,
  activeIndicators: 0,
});

const formVisible = ref(false);
const editingId = ref<string | null>(null);

const canManage = computed(() => authStore.hasPermission('appraisal:template:manage'));

const query = reactive<{
  page: number;
  pageSize: number;
  keyword: string;
  status: AppraisalTemplateStatus | '';
}>({ page: 1, pageSize: 10, keyword: '', status: '' });

function pickName(zh?: string | null, vi?: string | null, en?: string | null): string {
  if (appStore.locale === 'vi-VN') return vi || zh || en || '';
  if (appStore.locale === 'en-US') return en || zh || vi || '';
  return zh || vi || en || '';
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function weightClass(value: number): string {
  return Math.abs(value - 100) <= 0.01 ? '' : 'weight--warn';
}

function statusTagType(status: AppraisalTemplateStatus): 'info' | 'success' | 'warning' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'ARCHIVED') return 'warning';
  return 'info';
}

function buildQuery(): AppraisalTemplateQuery {
  return {
    page: query.page,
    pageSize: query.pageSize,
    keyword: query.keyword.trim() || undefined,
    status: query.status || undefined,
  };
}

async function fetchList(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  const params = buildQuery();
  const [listResult, summaryResult] = await Promise.allSettled([
    appraisalTemplateApi.list(params),
    appraisalTemplateApi.summary({ ...params, page: undefined, pageSize: undefined }),
  ]);
  if (listResult.status === 'fulfilled') {
    rows.value = listResult.value.items;
    total.value = listResult.value.total;
  } else {
    rows.value = [];
    total.value = 0;
    loadError.value =
      listResult.reason instanceof Error ? listResult.reason.message : t('common.unknownError');
  }
  if (summaryResult.status === 'fulfilled') {
    summary.value = summaryResult.value;
  }
  loading.value = false;
}

function handleSearch(): void {
  query.page = 1;
  void fetchList();
}

function handleReset(): void {
  query.page = 1;
  query.keyword = '';
  query.status = '';
  void fetchList();
}

function handleSizeChange(): void {
  query.page = 1;
  void fetchList();
}

function refresh(): void {
  void fetchList();
}

function openCreate(): void {
  editingId.value = null;
  formVisible.value = true;
}

function openEdit(row: AppraisalTemplateListItem): void {
  editingId.value = row.id;
  formVisible.value = true;
}

async function changeStatus(
  row: AppraisalTemplateListItem,
  status: AppraisalTemplateStatus,
): Promise<void> {
  const confirmKey =
    status === 'ACTIVE' ? 'activate' : status === 'ARCHIVED' ? 'archive' : 'backToDraft';
  try {
    await ElMessageBox.confirm(
      t(`appraisal.template.confirm.${confirmKey}Message`),
      t(`appraisal.template.confirm.${confirmKey}Title`),
      { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
    );
  } catch {
    return;
  }
  actingId.value = row.id;
  try {
    await appraisalTemplateApi.changeStatus(row.id, status, row.version);
    const messageKey =
      status === 'ACTIVE' ? 'activated' : status === 'ARCHIVED' ? 'archived' : 'backToDraft';
    ElMessage.success(t(`appraisal.template.message.${messageKey}`));
    await fetchList();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  } finally {
    actingId.value = '';
  }
}

async function removeTemplate(row: AppraisalTemplateListItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('appraisal.template.confirm.removeMessage'),
      t('appraisal.template.confirm.removeTitle'),
      { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
    );
  } catch {
    return;
  }
  actingId.value = row.id;
  try {
    await appraisalTemplateApi.remove(row.id, row.version);
    ElMessage.success(t('appraisal.template.message.removed'));
    await fetchList();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  } finally {
    actingId.value = '';
  }
}

onMounted(() => {
  void fetchList();
});
</script>

<style scoped>
.page__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.page__title {
  margin: 0 0 4px;
  font-size: 18px;
  font-weight: 600;
}

.page__subtitle {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}

.metrics__item {
  flex: 1 1 150px;
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.metrics__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.metrics__value {
  font-size: 20px;
  font-weight: 600;
}

.metrics__value--success {
  color: var(--el-color-success);
}

.filter-form {
  margin-bottom: 8px;
}

.count-hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.load-error {
  margin-bottom: 12px;
}

.weight--warn {
  color: var(--el-color-danger);
  font-weight: 600;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}
</style>