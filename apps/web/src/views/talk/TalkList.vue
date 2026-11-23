<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('talk.title') }}</h2>
            <p class="page__subtitle">{{ t('talk.subtitle') }}</p>
          </div>
          <div class="page__header-actions">
            <el-button :icon="Refresh" @click="refresh">{{ t('talk.action.refresh') }}</el-button>
            <el-button
              v-if="authStore.hasPermission('talk:record:create')"
              type="primary"
              :icon="Plus"
              @click="openCreate"
            >
              {{ t('talk.action.create') }}
            </el-button>
          </div>
        </div>
      </template>

      <!-- 关键指标：随筛选条件联动（与列表同口径） -->
      <div class="metrics">
        <div class="metrics__item">
          <span class="metrics__label">{{ t('talk.metric.total') }}</span>
          <span class="metrics__value">{{ summary.total }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('talk.metric.month') }}</span>
          <span class="metrics__value">{{ summary.monthTotal }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('talk.metric.confidential') }}</span>
          <span class="metrics__value metrics__value--danger">{{ summary.confidential }}</span>
        </div>
        <div class="metrics__item">
          <span class="metrics__label">{{ t('talk.metric.employees') }}</span>
          <span class="metrics__value">{{ summary.employeeCount }}</span>
        </div>
      </div>

      <!-- 筛选区（rule.md §7.2：el-form inline → 操作区 → 表格 → 分页） -->
      <el-form :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="t('talk.filter.keyword')">
          <el-input
            v-model="query.keyword"
            :placeholder="t('talk.filter.keywordPlaceholder')"
            clearable
            style="width: 220px"
            @keyup.enter="handleSearch"
            @clear="handleSearch"
          />
        </el-form-item>
        <el-form-item v-if="canFilterDept" :label="t('talk.filter.dept')">
          <el-tree-select
            v-model="query.deptId"
            :data="deptTree"
            :props="treeProps"
            node-key="id"
            check-strictly
            clearable
            :placeholder="t('talk.filter.deptPlaceholder')"
            style="width: 220px"
            @change="handleSearch"
          />
        </el-form-item>
        <el-form-item :label="t('talk.filter.type')">
          <el-select
            v-model="query.type"
            clearable
            style="width: 160px"
            @change="handleSearch"
          >
            <el-option
              v-for="item in typeOptions"
              :key="item.itemKey"
              :label="dictLabel(item)"
              :value="item.itemKey"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('talk.filter.secrecy')">
          <el-select v-model="query.secrecy" clearable style="width: 130px" @change="handleSearch">
            <el-option v-for="item in SECRECIES" :key="item" :label="t(`talk.secrecy.${item}`)" :value="item" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('talk.filter.typeRange')">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            format="YYYY-MM-DD"
            unlink-panels
            style="width: 250px"
            @change="handleSearch"
          />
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

      <el-table v-loading="loading" :data="rows" border stripe :empty-text="t('talk.empty')">
        <el-table-column prop="talkAt" :label="t('talk.column.talkAt')" width="115" sortable />
        <el-table-column :label="t('talk.column.employee')" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <span class="employee-no">{{ row.employeeNo }}</span>
            {{ row.employeeName }}
          </template>
        </el-table-column>
        <el-table-column :label="t('talk.column.dept')" width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ deptLabel(row) }}</template>
        </el-table-column>
        <el-table-column :label="t('talk.column.type')" width="120">
          <template #default="{ row }">{{ typeLabel(row) }}</template>
        </el-table-column>
        <el-table-column :label="t('talk.column.secrecy')" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="secrecyTagType(row.secrecy)" size="small">
              {{ t(`talk.secrecy.${row.secrecy}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('talk.column.topic')" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">
            <span>{{ row.topic }}</span>
            <el-tag v-if="row.contentRestricted" type="warning" effect="plain" size="small" class="lock-tag">
              {{ t('talk.column.secrecy') }}: {{ t('talk.detail.restricted') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          prop="talkerName"
          :label="t('talk.column.talker')"
          width="120"
          show-overflow-tooltip
        />
        <el-table-column :label="t('talk.column.participants')" width="95" align="center">
          <template #default="{ row }">{{ row.participantCount }}</template>
        </el-table-column>
        <el-table-column :label="t('talk.column.attachments')" width="90" align="center">
          <template #default="{ row }">{{ row.attachmentCount }}</template>
        </el-table-column>
        <el-table-column :label="t('talk.column.actions')" width="200" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">
              {{ t('talk.action.detail') }}
            </el-button>
            <el-button
              v-if="authStore.hasPermission('talk:record:update')"
              link
              type="primary"
              @click="openEdit(row.id)"
            >
              {{ t('talk.action.edit') }}
            </el-button>
            <el-button
              v-if="authStore.hasPermission('talk:record:delete')"
              link
              type="danger"
              @click="handleDelete(row)"
            >
              {{ t('talk.action.delete') }}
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

    <TalkFormDrawer v-model="formVisible" :talk-id="editingId" @saved="refresh" />
    <TalkDetailDrawer v-model="detailVisible" :talk-id="detailId" @changed="refresh" />
  </div>
</template>

<script setup lang="ts">
/**
 * 谈话记录列表页（M2-01）。
 * - 数据范围由后端强制过滤，前端 deptId 只作为交集条件（rule.md §4.3）
 * - 机密记录正文由后端按保密级别遮蔽，列表用 contentRestricted 标记
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus, Refresh, Search } from '@element-plus/icons-vue';
import type { DeptNode, TalkListItem, TalkSecrecy, TalkSummary } from '@em/shared';
import deptApi from '@/api/dept';
import { dictApi, type DictItemOption } from '@/api/dict';
import { talkApi, type TalkQuery } from '@/api/talk';
import { useAppStore, useAuthStore } from '@/stores';
import TalkFormDrawer from './TalkFormDrawer.vue';
import TalkDetailDrawer from './TalkDetailDrawer.vue';

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const SECRECIES: TalkSecrecy[] = ['NORMAL', 'INTERNAL', 'CONFIDENTIAL'];

const rows = ref<TalkListItem[]>([]);
const total = ref(0);
const loading = ref(false);
const loadError = ref('');
const deptTree = ref<DeptNode[]>([]);
const typeOptions = ref<DictItemOption[]>([]);
const dateRange = ref<[string, string] | null>(null);
const summary = ref<TalkSummary>({
  total: 0,
  monthTotal: 0,
  confidential: 0,
  employeeCount: 0,
  typeBreakdown: [],
});

const formVisible = ref(false);
const editingId = ref<string | null>(null);
const detailVisible = ref(false);
const detailId = ref<string | null>(null);

const canFilterDept = computed(() => authStore.hasPermission('system:dept:read'));

const treeProps = computed(() => ({
  label: appStore.locale.toLowerCase().startsWith('vi') ? 'nameVi' : 'nameZh',
  children: 'children',
}));

const query = reactive({
  page: 1,
  pageSize: 20,
  keyword: '',
  deptId: '' as string | undefined,
  type: '' as string | undefined,
  secrecy: '' as TalkSecrecy | undefined,
});

function dictLabel(item: DictItemOption): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return item.labelVi || item.labelZh;
  if (locale.startsWith('en')) return item.labelEn || item.labelZh;
  return item.labelZh;
}

function typeLabel(row: TalkListItem): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return row.typeLabelVi || row.typeLabelZh;
  if (locale.startsWith('en')) return row.typeLabelEn || row.typeLabelZh;
  return row.typeLabelZh;
}

function deptLabel(row: TalkListItem): string {
  const vi = appStore.locale.toLowerCase().startsWith('vi');
  return (vi ? row.deptNameVi : row.deptNameZh) || '—';
}

function secrecyTagType(secrecy: TalkSecrecy): 'info' | 'warning' | 'danger' {
  if (secrecy === 'CONFIDENTIAL') return 'danger';
  if (secrecy === 'INTERNAL') return 'warning';
  return 'info';
}

async function loadDeptTree(): Promise<void> {
  if (!canFilterDept.value || deptTree.value.length > 0) return;
  try {
    deptTree.value = await deptApi.tree({ __silent: true });
  } catch {
    deptTree.value = [];
  }
}

async function loadTypes(): Promise<void> {
  if (typeOptions.value.length > 0) return;
  try {
    const result = await dictApi.items('talk_type');
    typeOptions.value = result.items;
  } catch {
    typeOptions.value = [];
  }
}

function buildQuery(): TalkQuery {
  const params: TalkQuery = { page: query.page, pageSize: query.pageSize };
  if (query.keyword.trim()) params.keyword = query.keyword.trim();
  if (query.deptId) params.deptId = query.deptId;
  if (query.type) params.type = query.type;
  if (query.secrecy) params.secrecy = query.secrecy;
  if (dateRange.value?.length === 2) {
    params.from = dateRange.value[0];
    params.to = dateRange.value[1];
  }
  return params;
}

async function fetchList(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const params = buildQuery();
    const [list, stats] = await Promise.all([talkApi.list(params), talkApi.summary(params)]);
    rows.value = list.items;
    total.value = list.total;
    summary.value = stats;
  } catch (error) {
    rows.value = [];
    total.value = 0;
    loadError.value = error instanceof Error ? error.message : t('common.unknownError');
  } finally {
    loading.value = false;
  }
}

function handleSearch(): void {
  query.page = 1;
  void fetchList();
}

function handleReset(): void {
  query.page = 1;
  query.keyword = '';
  query.deptId = undefined;
  query.type = undefined;
  query.secrecy = undefined;
  dateRange.value = null;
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

function openEdit(id: string): void {
  editingId.value = id;
  formVisible.value = true;
}

function openDetail(id: string): void {
  detailId.value = id;
  detailVisible.value = true;
}

async function handleDelete(row: TalkListItem): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    t('talk.form.deleteConfirm'),
    t('common.tip'),
    { type: 'warning' },
  ).catch(() => false);
  if (confirmed === false) return;
  try {
    await talkApi.remove(row.id);
    ElMessage.success(t('talk.form.deleted'));
    void fetchList();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  }
}

onMounted(async () => {
  await Promise.all([loadDeptTree(), loadTypes()]);
  await fetchList();
});
</script>

<style scoped>
.metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}
.metrics__item {
  background: var(--el-fill-color-light);
  border-radius: 6px;
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.metrics__label {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.metrics__value {
  font-size: 22px;
  font-weight: 600;
}
.metrics__value--danger {
  color: var(--el-color-danger);
}
.count-hint {
  margin: 0 0 10px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.load-error {
  margin-bottom: 12px;
}
.employee-no {
  color: var(--el-text-color-secondary);
  margin-right: 4px;
}
.lock-tag {
  margin-left: 6px;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>