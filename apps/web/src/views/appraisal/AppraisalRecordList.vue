<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('appraisal.record.title') }}</h2>
            <p class="page__subtitle">{{ t('appraisal.record.subtitle') }}</p>
          </div>
          <div class="page__actions">
            <el-button v-if="canCreate" type="primary" @click="openCreate">
              {{ t('appraisal.record.action.create') }}
            </el-button>
            <el-button :loading="loading" @click="loadAll">{{ t('appraisal.record.action.refresh') }}</el-button>
          </div>
        </div>
      </template>

      <!-- 指标卡：与列表同口径，随筛选联动 -->
      <div class="metrics">
        <div class="metric">
          <span class="metric__label">{{ t('appraisal.record.metric.total') }}</span>
          <b class="metric__value">{{ summary.total }}</b>
        </div>
        <div class="metric">
          <span class="metric__label">{{ t('appraisal.record.metric.draft') }}</span>
          <b class="metric__value">{{ summary.draft }}</b>
        </div>
        <div class="metric metric--warn">
          <span class="metric__label">{{ t('appraisal.record.metric.submitted') }}</span>
          <b class="metric__value">{{ summary.submitted }}</b>
        </div>
        <div class="metric metric--ok">
          <span class="metric__label">{{ t('appraisal.record.metric.approved') }}</span>
          <b class="metric__value">{{ summary.approved }}</b>
        </div>
        <div class="metric metric--danger">
          <span class="metric__label">{{ t('appraisal.record.metric.rejected') }}</span>
          <b class="metric__value">{{ summary.rejected }}</b>
        </div>
        <div class="metric metric--info">
          <span class="metric__label">{{ t('appraisal.record.metric.appealing') }}</span>
          <b class="metric__value">{{ summary.appealing }}</b>
        </div>
        <div class="metric">
          <span class="metric__label">{{ t('appraisal.record.metric.avgScore') }}</span>
          <b class="metric__value">{{ summary.avgScore }}</b>
        </div>
      </div>

      <el-form inline class="filters" @submit.prevent>
        <el-form-item :label="t('appraisal.record.filter.keyword')">
          <el-input
            v-model="query.keyword"
            :placeholder="t('appraisal.record.filter.keywordPlaceholder')"
            clearable
            style="width: 260px"
            @keyup.enter="search"
          />
        </el-form-item>
        <el-form-item :label="t('appraisal.record.filter.status')">
          <el-select
            v-model="query.status"
            :placeholder="t('appraisal.record.filter.statusAll')"
            clearable
            style="width: 150px"
          >
            <el-option
              v-for="item in statusOptions"
              :key="item"
              :label="t(`appraisal.record.status.${item}`)"
              :value="item"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('appraisal.record.filter.template')">
          <el-select
            v-model="query.templateId"
            :placeholder="t('appraisal.record.filter.templateAll')"
            clearable
            style="width: 210px"
          >
            <el-option
              v-for="item in templates"
              :key="item.id"
              :label="`${item.code} ${pick3(item.nameZh, item.nameVi, item.nameEn)}`"
              :value="item.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('appraisal.record.filter.period')">
          <el-date-picker
            v-model="query.period"
            type="daterange"
            value-format="YYYY-MM-DD"
            style="width: 240px"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="search">{{ t('common.search') }}</el-button>
          <el-button @click="reset">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="loading" :data="rows" border stripe size="default">
        <el-table-column :label="t('appraisal.record.column.code')" width="140">
          <template #default="{ row }">
            <el-link type="primary" @click="openDetail(row.id)">{{ row.code }}</el-link>
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.employee')" min-width="170">
          <template #default="{ row }">{{ row.employeeNo }} {{ row.employeeName }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.dept')" min-width="130">
          <template #default="{ row }">{{ row.deptNameZh || '—' }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.template')" min-width="160">
          <template #default="{ row }">{{ row.templateCode }} {{ pick3(row.templateNameZh, row.templateNameVi, row.templateNameEn) }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.period')" width="200">
          <template #default="{ row }">{{ row.periodStart }} ~ {{ row.periodEnd }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.totalScore')" width="90" align="right">
          <template #default="{ row }"><b>{{ row.totalScore }}</b></template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.grade')" width="110">
          <template #default="{ row }">
            <span v-if="row.gradeLevel">{{ row.gradeLevel }} {{ pick3(row.gradeNameZh, row.gradeNameVi, row.gradeNameEn) }}</span>
            <span v-else>—</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.status')" width="110" align="center">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)" size="small">
              {{ t(`appraisal.record.status.${row.status}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.appraiser')" width="130">
          <template #default="{ row }">{{ row.appraiserName || '—' }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.updatedAt')" width="170">
          <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
        </el-table-column>
        <el-table-column :label="t('appraisal.record.column.actions')" width="230" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">
              {{ t('appraisal.record.action.detail') }}
            </el-button>
            <template v-if="canUpdate && (row.status === 'DRAFT' || row.status === 'REJECTED')">
              <el-button link type="primary" @click="openEdit(row.id)">
                {{ t('appraisal.record.action.edit') }}
              </el-button>
              <el-button link type="primary" :loading="actingId === row.id" @click="submitRow(row)">
                {{ t('appraisal.record.action.submit') }}
              </el-button>
            </template>
            <el-button
              v-if="canDelete && (row.status === 'DRAFT' || row.status === 'REJECTED')"
              link
              type="danger"
              :loading="actingId === row.id"
              @click="removeRow(row)"
            >
              {{ t('appraisal.record.action.delete') }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty :description="t('appraisal.record.message.empty')" :image-size="80" />
        </template>
      </el-table>

      <div class="pager">
        <span class="pager__hint">{{ t('appraisal.record.countHint', { total: total }) }}</span>
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[10, 20, 50]"
          layout="sizes, prev, pager, next, jumper"
          @current-change="loadList"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <AppraisalRecordFormDrawer v-model="formVisible" :record-id="editingId" @changed="loadAll" />
    <AppraisalRecordDetailDrawer
      v-model="detailVisible"
      :record-id="detailId"
      @changed="loadAll"
      @edit="handleEditFromDetail"
      @open360="open360"
    />
    <Employee360Drawer v-model="view360Visible" :employee="view360Employee" />
  </div>
</template>

<script setup lang="ts">
/**
 * 车间考核列表（M2-04）。
 * 指标卡与列表共用同一套筛选条件（后端 /appraisals/stats 与 /appraisals 同口径），
 * 行内可直接提交复核、删除草稿/驳回记录，其余动作（复核、申诉、处理申诉）在详情抽屉按状态给出。
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import type {
  AppraisalRecordListItem,
  AppraisalRecordStatus,
  AppraisalRecordSummary,
  AppraisalTemplateListItem,
  EmployeeDetail,
} from '@em/shared';
import {
  appraisalRecordApi,
  appraisalTemplateApi,
  type AppraisalRecordQuery,
} from '@/api/appraisal';
import { useAuthStore } from '@/stores/auth';
import { formatDateTime } from '@/utils/datetime';
import employeeApi from '@/api/employee';
import AppraisalRecordFormDrawer from './AppraisalRecordFormDrawer.vue';
import AppraisalRecordDetailDrawer from './AppraisalRecordDetailDrawer.vue';
import Employee360Drawer from '@/views/employee/Employee360Drawer.vue';

const { t, locale } = useI18n();
const authStore = useAuthStore();

const canCreate = computed(() => authStore.hasPermission('appraisal:record:create'));
const canUpdate = computed(() => authStore.hasPermission('appraisal:record:update'));
const canDelete = computed(() => authStore.hasPermission('appraisal:record:delete'));

/** 考核详情「查看 360」（M2-05）：考核记录只带 employeeId，这里先取档案再开抽屉 */
const view360Visible = ref(false);
const view360Employee = ref<EmployeeDetail | null>(null);

async function open360(employeeId: string): Promise<void> {
  try {
    view360Employee.value = await employeeApi.detail(employeeId);
    view360Visible.value = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  }
}

const statusOptions: AppraisalRecordStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'APPEALING'];

const loading = ref(false);
const actingId = ref<string | null>(null);
const rows = ref<AppraisalRecordListItem[]>([]);
const total = ref(0);
const templates = ref<AppraisalTemplateListItem[]>([]);
const summary = reactive<AppraisalRecordSummary>({
  total: 0,
  draft: 0,
  submitted: 0,
  approved: 0,
  rejected: 0,
  appealing: 0,
  avgScore: 0,
});

const query = reactive<{
  page: number;
  pageSize: number;
  keyword: string;
  status: AppraisalRecordStatus | '';
  templateId: string;
  period: string[];
}>({ page: 1, pageSize: 20, keyword: '', status: '', templateId: '', period: [] });

const formVisible = ref(false);
const editingId = ref<string | null>(null);
const detailVisible = ref(false);
const detailId = ref<string | null>(null);

function pick3(zh?: string | null, vi?: string | null, en?: string | null) {
  if (locale.value.startsWith('vi')) return vi ?? zh ?? en ?? '';
  if (locale.value.startsWith('en')) return en ?? zh ?? vi ?? '';
  return zh ?? vi ?? en ?? '';
}

function statusType(status: AppraisalRecordStatus) {
  if (status === 'APPROVED') return 'success';
  if (status === 'REJECTED') return 'danger';
  if (status === 'SUBMITTED') return 'warning';
  if (status === 'APPEALING') return 'info';
  return '';
}

function buildQuery(): AppraisalRecordQuery {
  return {
    page: query.page,
    pageSize: query.pageSize,
    keyword: query.keyword || undefined,
    status: query.status || undefined,
    templateId: query.templateId || undefined,
    from: query.period?.[0] || undefined,
    to: query.period?.[1] || undefined,
  };
}

async function loadList() {
  loading.value = true;
  try {
    const res = await appraisalRecordApi.list(buildQuery());
    rows.value = res.items;
    total.value = res.total;
  } finally {
    loading.value = false;
  }
}

async function loadSummary() {
  const data = await appraisalRecordApi.summary(buildQuery());
  Object.assign(summary, data);
}

async function loadAll() {
  await Promise.all([loadList(), loadSummary()]);
}

async function loadTemplates() {
  const res = await appraisalTemplateApi.list({ pageSize: 100 });
  templates.value = res.items;
}

function search() {
  query.page = 1;
  loadAll();
}

function reset() {
  query.keyword = '';
  query.status = '';
  query.templateId = '';
  query.period = [];
  query.page = 1;
  loadAll();
}

function handleSizeChange() {
  query.page = 1;
  loadList();
}

function openCreate() {
  editingId.value = null;
  formVisible.value = true;
}

function openEdit(id: string) {
  editingId.value = id;
  formVisible.value = true;
}

function handleEditFromDetail(id: string) {
  detailVisible.value = false;
  openEdit(id);
}

function openDetail(id: string) {
  detailId.value = id;
  detailVisible.value = true;
}

async function submitRow(row: AppraisalRecordListItem) {
  await ElMessageBox.confirm(
    t('appraisal.record.message.submitConfirm', { code: row.code }),
    t('appraisal.record.action.submit'),
    { type: 'warning' },
  );
  actingId.value = row.id;
  try {
    await appraisalRecordApi.submit(row.id, row.version);
    ElMessage.success(t('appraisal.record.message.submitSuccess'));
    await loadAll();
  } finally {
    actingId.value = null;
  }
}

async function removeRow(row: AppraisalRecordListItem) {
  await ElMessageBox.confirm(
    t('appraisal.record.message.deleteConfirm', { code: row.code }),
    t('appraisal.record.action.delete'),
    { type: 'warning' },
  );
  actingId.value = row.id;
  try {
    await appraisalRecordApi.remove(row.id, row.version);
    ElMessage.success(t('appraisal.record.message.deleteSuccess'));
    await loadAll();
  } finally {
    actingId.value = null;
  }
}

onMounted(async () => {
  await Promise.all([loadAll(), loadTemplates()]);
});
</script>

<style scoped>
.page__actions {
  display: flex;
  gap: 8px;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.metric {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.metric__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.metric__value {
  font-size: 20px;
}
.metric--warn .metric__value {
  color: var(--el-color-warning);
}
.metric--ok .metric__value {
  color: var(--el-color-success);
}
.metric--danger .metric__value {
  color: var(--el-color-danger);
}
.metric--info .metric__value {
  color: var(--el-color-info);
}
.filters {
  margin-bottom: 8px;
}
.pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 14px;
}
.pager__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
@media (max-width: 1400px) {
  .metrics {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>