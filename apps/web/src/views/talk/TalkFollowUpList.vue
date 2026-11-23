<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('talk.followUp.pageTitle') }}</h2>
            <p class="page__subtitle">{{ t('talk.followUp.pageSubtitle') }}</p>
          </div>
          <div class="page__header-actions">
            <el-button :icon="Refresh" @click="refresh">{{ t('talk.action.refresh') }}</el-button>
          </div>
        </div>
      </template>

      <!-- 指标与列表同口径（后端同一 where），逾期口径由服务器当天决定 -->
      <div class="metrics">
        <div class="metrics__item">
          <span class="metrics__label">{{ t('talk.followUp.metric.total') }}</span>
          <span class="metrics__value">{{ summary.total }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('talk.followUp.metric.pending') }}</span>
          <span class="metrics__value">{{ summary.pending }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('talk.followUp.metric.overdue') }}</span>
          <span class="metrics__value metrics__value--danger">{{ summary.overdue }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('talk.followUp.metric.dueSoon') }}</span>
          <span class="metrics__value metrics__value--warning">{{ summary.dueSoon }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('talk.followUp.metric.done') }}</span>
          <span class="metrics__value metrics__value--success">{{ summary.done }}</span>
        </div>
      </div>

      <el-form :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="t('talk.followUp.keyword')">
          <el-input
            v-model="query.keyword"
            :placeholder="t('talk.followUp.keywordPlaceholder')"
            clearable
            style="width: 220px"
            @keyup.enter="handleSearch"
            @clear="handleSearch"
          />
        </el-form-item>
        <el-form-item :label="t('talk.followUp.status')">
          <el-select v-model="query.status" clearable style="width: 140px" @change="handleSearch">
            <el-option :label="t('talk.followUp.pending')" value="PENDING" />
            <el-option :label="t('talk.followUp.done')" value="DONE" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('talk.followUp.dueDate')">
          <el-date-picker
            v-model="dueRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            format="YYYY-MM-DD"
            unlink-panels
            style="width: 250px"
            @change="handleSearch"
          />
        </el-form-item>
        <el-form-item>
          <el-checkbox v-model="query.overdue" @change="handleSearch">
            {{ t('talk.followUp.overdueOnly') }}
          </el-checkbox>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="handleSearch">
            {{ t('talk.action.search') }}
          </el-button>
          <el-button @click="handleReset">{{ t('talk.action.reset') }}</el-button>
        </el-form-item>
      </el-form>

      <p class="count-hint">{{ t('talk.countHint', { total }) }}</p>

      <el-alert
        v-if="loadError"
        :title="loadError"
        type="error"
        show-icon
        :closable="false"
        class="load-error"
      />

      <el-table
        v-loading="loading"
        :data="rows"
        border
        stripe
        :empty-text="t('talk.followUp.tableEmpty')"
        :row-class-name="rowClassName"
      >
        <el-table-column prop="dueDate" :label="t('talk.followUp.dueDate')" width="112" sortable />
        <el-table-column :label="t('talk.followUp.status')" width="120">
          <template #default="{ row }">
            <el-tag v-if="row.status === 'DONE'" type="success" size="small">
              {{ t('talk.followUp.done') }}
            </el-tag>
            <el-tag v-else-if="row.overdueDays > 0" type="danger" size="small">
              {{ t('talk.followUp.overdueTag', { days: row.overdueDays }) }}
            </el-tag>
            <el-tag v-else-if="row.daysLeft === 0" type="warning" size="small">
              {{ t('talk.followUp.dueToday') }}
            </el-tag>
            <el-tag v-else type="info" size="small">
              {{ t('talk.followUp.daysLeft', { days: row.daysLeft }) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="title" :label="t('talk.followUp.item')" min-width="220" show-overflow-tooltip />
        <el-table-column :label="t('talk.followUp.owner')" width="120" show-overflow-tooltip>
          <template #default="{ row }">{{ row.ownerName || '—' }}</template>
        </el-table-column>
        <el-table-column :label="t('talk.followUp.employee')" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="employee-no">{{ row.employeeNo }}</span>
            {{ row.employeeName }}
          </template>
        </el-table-column>
        <el-table-column :label="t('talk.followUp.talkTopic')" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <el-button link type="primary" @click="openTalk(row.talkId)">{{ row.talkTopic }}</el-button>
          </template>
        </el-table-column>
        <el-table-column :label="t('talk.followUp.talkAt')" width="110">
          <template #default="{ row }">{{ row.talkAt }}</template>
        </el-table-column>
        <el-table-column :label="t('talk.followUp.remark')" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.remark || '—' }}</template>
        </el-table-column>
        <el-table-column :label="t('talk.followUp.action')" width="180" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openTalk(row.talkId)">
              {{ t('talk.action.detail') }}
            </el-button>
            <el-button
              v-if="canUpdate"
              link
              :type="row.status === 'DONE' ? 'warning' : 'success'"
              @click="toggle(row)"
            >
              {{ row.status === 'DONE' ? t('talk.followUp.reopen') : t('talk.followUp.finish') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="pager">
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[20, 50, 100]"
          layout="total, sizes, prev, pager, next, jumper"
          background
          @current-change="fetchList"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <TalkDetailDrawer v-model="detailVisible" :talk-id="detailId" @changed="refresh" />
  </div>
</template>

<script setup lang="ts">
/**
 * 跟进待办页（M2-02）。
 * - 列表与统计同口径（后端同一 where），逾期/剩余天数一律由后端算，前端只渲染；
 * - 数据范围继承谈话记录（员工任职部门），由后端强制过滤；
 * - 机密谈话的待办对无敏感权限账号不可见，因此本页不会漏出机密内容。
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import { Refresh, Search } from '@element-plus/icons-vue';
import type { TalkFollowUpItem, TalkFollowUpStatus, TalkFollowUpSummary } from '@em/shared';
import { talkApi, type TalkFollowUpQuery } from '@/api/talk';
import { useAuthStore } from '@/stores';
import TalkDetailDrawer from './TalkDetailDrawer.vue';

const { t } = useI18n();
const authStore = useAuthStore();

const rows = ref<TalkFollowUpItem[]>([]);
const total = ref(0);
const loading = ref(false);
const loadError = ref('');
const dueRange = ref<[string, string] | null>(null);
const summary = ref<TalkFollowUpSummary>({ total: 0, pending: 0, overdue: 0, dueSoon: 0, done: 0 });

const detailVisible = ref(false);
const detailId = ref<string | null>(null);

const canUpdate = computed(() => authStore.hasPermission('talk:followup:update'));

const query = reactive<{
  page: number;
  pageSize: number;
  keyword: string;
  status: TalkFollowUpStatus | '';
  overdue: boolean;
}>({
  page: 1,
  pageSize: 20,
  keyword: '',
  status: '',
  overdue: false,
});

function buildQuery(): TalkFollowUpQuery {
  return {
    page: query.page,
    pageSize: query.pageSize,
    keyword: query.keyword.trim() || undefined,
    status: query.status || undefined,
    overdue: query.overdue ? true : undefined,
    dueFrom: dueRange.value?.[0],
    dueTo: dueRange.value?.[1],
  };
}

async function fetchList(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  const params = buildQuery();
  const [listResult, summaryResult] = await Promise.allSettled([
    talkApi.followUpList(params),
    talkApi.followUpSummary({ ...params, page: undefined, pageSize: undefined }),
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
  query.overdue = false;
  dueRange.value = null;
  void fetchList();
}

function handleSizeChange(): void {
  query.page = 1;
  void fetchList();
}

function refresh(): void {
  void fetchList();
}

function openTalk(talkId: string): void {
  detailId.value = talkId;
  detailVisible.value = true;
}

/** 逾期行整体标红，方便班组长一眼扫到 */
function rowClassName({ row }: { row: TalkFollowUpItem }): string {
  if (row.status === 'PENDING' && row.overdueDays > 0) return 'row-overdue';
  return '';
}

async function toggle(row: TalkFollowUpItem): Promise<void> {
  const next: TalkFollowUpStatus = row.status === 'DONE' ? 'PENDING' : 'DONE';
  try {
    await talkApi.updateFollowUp(row.talkId, row.id, {
      title: row.title,
      ownerId: row.ownerId ?? null,
      dueDate: row.dueDate,
      remark: row.remark ?? '',
      status: next,
      version: row.version,
    });
    ElMessage.success(next === 'DONE' ? t('talk.followUp.finished') : t('talk.followUp.reopened'));
    await fetchList();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  }
}

onMounted(fetchList);
</script>

<style scoped>
.page {
  padding: 0;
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
}
.page__subtitle {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}
.metrics__item {
  flex: 1 1 140px;
  min-width: 130px;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-blank);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.metrics__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.metrics__value {
  font-size: 22px;
  font-weight: 600;
}
.metrics__value--danger {
  color: var(--el-color-danger);
}
.metrics__value--warning {
  color: var(--el-color-warning);
}
.metrics__value--success {
  color: var(--el-color-success);
}
.filter-form {
  margin-bottom: 4px;
}
.count-hint {
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.load-error {
  margin-bottom: 12px;
}
.employee-no {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-right: 6px;
}
.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}
:deep(.row-overdue) {
  background-color: var(--el-color-danger-light-9);
}
</style>