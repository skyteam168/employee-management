<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('employee.title') }}</h2>
            <p class="page__subtitle">{{ t('employee.subtitle') }}</p>
          </div>
          <div class="page__header-actions">
            <el-tag type="info" effect="plain">
              <el-icon><View /></el-icon>
              {{ scopeText }}
            </el-tag>
          </div>
        </div>
      </template>

      <!-- 筛选区（rule.md §7.2：el-form inline → 操作区 → 表格 → 分页） -->
      <el-form :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="t('employee.filter.keyword')">
          <el-input
            v-model="query.keyword"
            :placeholder="t('employee.filter.keywordPlaceholder')"
            clearable
            style="width: 220px"
            @keyup.enter="handleSearch"
            @clear="handleSearch"
          >
            <template #prefix><el-icon><Search /></el-icon></template>
          </el-input>
        </el-form-item>
        <el-form-item v-if="canFilterDept" :label="t('employee.filter.dept')">
          <el-tree-select
            v-model="query.deptId"
            :data="deptTree"
            :props="treeProps"
            node-key="id"
            check-strictly
            clearable
            filterable
            :placeholder="t('employee.filter.deptPlaceholder')"
            style="width: 200px"
            @change="handleSearch"
          />
        </el-form-item>
        <el-form-item :label="t('employee.filter.status')">
          <el-select
            v-model="query.employmentStatus"
            clearable
            :placeholder="t('employee.filter.all')"
            style="width: 140px"
            @change="handleSearch"
          >
            <el-option
              v-for="item in statusOptions"
              :key="item"
              :label="t(`employee.status.${item}`)"
              :value="item"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('employee.filter.type')">
          <el-select
            v-model="query.employeeType"
            clearable
            :placeholder="t('employee.filter.all')"
            style="width: 140px"
            @change="handleSearch"
          >
            <el-option :label="t('employee.type.STAFF')" value="STAFF" />
            <el-option :label="t('employee.type.CADRE')" value="CADRE" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleSearch">
            <el-icon><Search /></el-icon>{{ t('common.search') }}
          </el-button>
          <el-button @click="handleReset">
            <el-icon><Refresh /></el-icon>{{ t('common.reset') }}
          </el-button>
        </el-form-item>
      </el-form>

      <!-- 操作区 -->
      <div class="action-bar">
        <el-button v-permission="'employee:profile:create'" type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>{{ t('employee.action.create') }}
        </el-button>
        <el-button v-permission="'employee:profile:import'" @click="importVisible = true">
          <el-icon><Upload /></el-icon>{{ t('employee.action.import') }}
        </el-button>
        <el-button
          v-permission="'employee:profile:export'"
          :loading="exporting"
          @click="handleExport"
        >
          <el-icon><Download /></el-icon>{{ t('employee.action.export') }}
        </el-button>
        <el-button :loading="loading" @click="fetchList">
          <el-icon><Refresh /></el-icon>{{ t('common.refresh') }}
        </el-button>
        <span class="action-bar__total">{{ t('employee.total', { total }) }}</span>
      </div>

      <el-alert
        v-if="loadError"
        class="load-error"
        type="error"
        :closable="false"
        show-icon
        :title="loadError"
      >
        <el-button size="small" @click="fetchList">{{ t('employee.retry') }}</el-button>
      </el-alert>

      <el-table
        v-loading="loading"
        :data="rows"
        border
        stripe
        row-key="id"
        :empty-text="t('common.noData')"
        class="emp-table"
      >
        <el-table-column :label="t('employee.column.photo')" width="70" align="center">
          <template #default="{ row }">
            <EmployeeAvatar
              :employee-id="row.id"
              :file-id="row.photoFileId"
              :name="row.nameVi || row.displayName"
              :size="34"
            />
          </template>
        </el-table-column>
        <el-table-column
          prop="employeeNo"
          :label="t('employee.field.employeeNo')"
          width="120"
          sortable
        />
        <el-table-column :label="t('employee.column.name')" min-width="180">
          <template #default="{ row }">
            <div class="cell-name">
              <span class="cell-name__vi">{{ row.nameVi }}</span>
              <span v-if="row.nameZh" class="cell-name__zh">{{ row.nameZh }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column :label="t('employee.field.gender')" width="80" align="center">
          <template #default="{ row }">{{ row.gender ? t(`employee.gender.${row.gender}`) : '—' }}</template>
        </el-table-column>
        <el-table-column
          prop="workshopName"
          :label="t('employee.field.workshop')"
          width="140"
          show-overflow-tooltip
        />
        <el-table-column
          prop="deptName"
          :label="t('employee.column.department')"
          width="150"
          show-overflow-tooltip
        />
        <el-table-column
          prop="positionName"
          :label="t('employee.field.positionName')"
          width="120"
          show-overflow-tooltip
        />
        <el-table-column :label="t('employee.field.employeeType')" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="row.employeeType === 'CADRE' ? 'warning' : 'info'" effect="plain" size="small">
              {{ t(`employee.type.${row.employeeType}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('employee.field.employmentStatus')" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="statusTagType(row.employmentStatus)" size="small">
              {{ t(`employee.status.${row.employmentStatus}`) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          v-if="canSeeAppraisal"
          :label="t('employee.column.latestAppraisal')"
          width="190"
        >
          <template #default="{ row }">
            <template v-for="item in [appraisalOf(row.id)]" :key="row.id">
              <div v-if="item" class="cell-appraisal">
                <div class="cell-appraisal__main">
                  <span class="cell-appraisal__score">{{ item.totalScore }} / {{ item.maxScore }}</span>
                  <el-tag
                    size="small"
                    effect="plain"
                    :type="item.status === 'APPEALING' ? 'warning' : 'success'"
                  >
                    {{ gradeLabel(item) || t('employee.appraisal.noGrade') }}
                  </el-tag>
                </div>
                <span class="cell-appraisal__sub">
                  {{ item.period }} · {{ t(`employee.appraisal.status.${item.status}`) }}
                </span>
              </div>
            </template>
            <span v-if="!appraisalOf(row.id)" class="cell-appraisal__empty">—</span>
          </template>
        </el-table-column>
        <el-table-column
          prop="hireDate"
          :label="t('employee.field.hireDate')"
          width="115"
          sortable
        />
        <el-table-column :label="t('employee.field.mobile')" width="140">
          <template #default="{ row }">
            <span :class="{ 'masked-text': isMasked(row, 'mobile') }">
              {{ row.mobile || '—' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column :label="t('employee.field.idCardNo')" width="150">
          <template #default="{ row }">
            <span :class="{ 'masked-text': isMasked(row, 'idCardNo') }">
              {{ row.idCardNo ?? row.idCardNoMask ?? '—' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column :label="t('employee.column.actions')" width="320" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openView(row.id)">
              {{ t('employee.action.view') }}
            </el-button>
            <el-button link type="primary" @click="open360(row)">
              {{ t('emp360.open') }}
            </el-button>
            <el-button
              v-if="authStore.hasPermission('employee:profile:read')"
              link
              type="primary"
              @click="openProfile(row)"
            >
              {{ t('employee.profile.open') }}
            </el-button>
            <el-button
              v-if="authStore.hasPermission('employee:skill:read')"
              link
              type="primary"
              @click="openSkill(row)"
            >
              {{ t('empSkill.open') }}
            </el-button>
            <el-button
              v-if="authStore.hasPermission('employee:profile:update')"
              link
              type="primary"
              @click="openEdit(row.id)"
            >
              {{ t('employee.action.edit') }}
            </el-button>
            <el-button
              v-if="authStore.hasPermission('employee:profile:delete')"
              link
              type="danger"
              @click="handleDelete(row)"
            >
              {{ t('employee.action.delete') }}
            </el-button>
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

    <EmployeeFormDialog
      v-model="formVisible"
      :employee-id="editingId"
      :mode="formMode"
      @saved="fetchList"
    />
    <EmployeeImportDialog v-model="importVisible" @imported="fetchList" />
    <EmployeeProfileDrawer v-model="profileVisible" :employee="profileEmployee" @changed="fetchList" />
    <EmployeeSkillDrawer v-model="skillVisible" :employee="skillEmployee" @changed="fetchList" />
    <Employee360Drawer v-model="view360Visible" :employee="view360Employee" />
  </div>
</template>

<script setup lang="ts">
/**
 * 员工列表页（M0-20）。
 * - 数据范围由后端强制过滤，前端 deptId 只作为交集条件（rule.md §4.3）
 * - 敏感列（手机号/身份证）后端已按权限掩码，前端只做样式提示
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Download, Plus, Refresh, Search, Upload, View } from '@element-plus/icons-vue';
import type { AppraisalLatestItem, DeptNode, EmployeeDetail, EmploymentStatus, EmployeeType } from '@em/shared';
import employeeApi from '@/api/employee';
import { appraisalRecordApi } from '@/api/appraisal';
import deptApi from '@/api/dept';
import { useAppStore, useAuthStore } from '@/stores';
import { saveBlob } from '@/utils/download';
import EmployeeAvatar from './components/EmployeeAvatar.vue';
import EmployeeFormDialog from './EmployeeFormDialog.vue';
import EmployeeImportDialog from './EmployeeImportDialog.vue';
import EmployeeProfileDrawer from './EmployeeProfileDrawer.vue';
import EmployeeSkillDrawer from './EmployeeSkillDrawer.vue';
import Employee360Drawer from './Employee360Drawer.vue';

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const rows = ref<EmployeeDetail[]>([]);
const total = ref(0);
const loading = ref(false);
const exporting = ref(false);
const loadError = ref('');
const deptTree = ref<DeptNode[]>([]);
/** 无 system:dept:read 的角色（如班组长）看不到组织树，隐藏部门筛选，避免无意义的下拉和 403 报错 */
const canFilterDept = computed(() => authStore.hasPermission('system:dept:read'));

const formVisible = ref(false);
const formMode = ref<'create' | 'edit' | 'view'>('create');
const editingId = ref<string | null>(null);
const importVisible = ref(false);
const profileVisible = ref(false);
const profileEmployee = ref<EmployeeDetail | null>(null);
const skillVisible = ref(false);
const skillEmployee = ref<EmployeeDetail | null>(null);
const view360Visible = ref(false);
const view360Employee = ref<EmployeeDetail | null>(null);

/**
 * 最近考核（M2-05）：员工列表当前页批量取一次，按 employeeId 合并；
 * 无考核查看权限的账号不展示该列，也不发请求（避免无意义的 403）。
 */
const canSeeAppraisal = computed(() => authStore.hasPermission('appraisal:record:read'));
const latestAppraisal = ref<Record<string, AppraisalLatestItem>>({});

function appraisalOf(employeeId: string): AppraisalLatestItem | null {
  return latestAppraisal.value[employeeId] ?? null;
}

/** 等级名称按当前语言取，缺越/英文时回落中文，再回落等级编码 */
async function loadLatestAppraisals(ids: string[]): Promise<void> {
  if (!canSeeAppraisal.value || ids.length === 0) {
    latestAppraisal.value = {};
    return;
  }
  try {
    const list = await appraisalRecordApi.latest(ids);
    latestAppraisal.value = Object.fromEntries(list.map((item) => [item.employeeId, item]));
  } catch {
    // 考核块取数失败不影响员工列表主数据，列内显示 —
    latestAppraisal.value = {};
  }
}

function gradeLabel(item: AppraisalLatestItem): string {
  const zh = item.gradeNameZh || item.gradeLevel || '';
  const vi = item.gradeNameVi || item.gradeLevel || '';
  const en = item.gradeNameEn || item.gradeLevel || '';
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return vi || zh;
  if (locale.startsWith('en')) return en || zh;
  return zh || vi;
}

function open360(row: EmployeeDetail): void {
  view360Employee.value = row;
  view360Visible.value = true;
}

function openSkill(row: EmployeeDetail): void {
  skillEmployee.value = row;
  skillVisible.value = true;
}

const statusOptions: EmploymentStatus[] = ['PROBATION', 'ACTIVE', 'SUSPENDED', 'RESIGNED'];

const query = reactive({
  page: 1,
  pageSize: 20,
  keyword: '',
  deptId: '',
  employmentStatus: '' as EmploymentStatus | '',
  employeeType: '' as EmployeeType | '',
});

const treeProps = computed(() => ({
  label: appStore.locale.toLowerCase().startsWith('vi') ? 'nameVi' : 'nameZh',
  children: 'children',
}));

const scopeText = computed(() => {
  const scope = authStore.dataScope;
  if (scope === 'ALL') return t('employee.scopeAll');
  if (scope === 'DEPT') return t('employee.scopeDept');
  return t('employee.scopeSelf');
});

function statusTagType(status: EmploymentStatus): 'success' | 'warning' | 'info' | 'danger' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'PROBATION') return 'warning';
  if (status === 'SUSPENDED') return 'info';
  return 'danger';
}

/** 后端在 maskedFields 里标明被掩码的字段 */
function isMasked(row: EmployeeDetail, field: string): boolean {
  return (row.maskedFields ?? []).some((item) => item === field);
}

async function loadDeptTree(): Promise<void> {
  if (!canFilterDept.value || deptTree.value.length > 0) return;
  try {
    // 静默：无权限时后端 403，不弹全局错误，筛选框直接不显示
    deptTree.value = await deptApi.tree({ __silent: true });
  } catch {
    deptTree.value = [];
  }
}

function buildQuery(): Record<string, unknown> {
  const params: Record<string, unknown> = {
    page: query.page,
    pageSize: query.pageSize,
  };
  if (query.keyword.trim()) params.keyword = query.keyword.trim();
  if (query.deptId) params.deptId = query.deptId;
  if (query.employmentStatus) params.employmentStatus = query.employmentStatus;
  if (query.employeeType) params.employeeType = query.employeeType;
  return params;
}

async function fetchList(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await employeeApi.list(buildQuery());
    rows.value = result.items;
    total.value = result.total;
    await loadLatestAppraisals(result.items.map((row) => row.id));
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
  query.deptId = '';
  query.employmentStatus = '';
  query.employeeType = '';
  void fetchList();
}

function handleSizeChange(): void {
  query.page = 1;
  void fetchList();
}

function openCreate(): void {
  formMode.value = 'create';
  editingId.value = null;
  formVisible.value = true;
}

function openEdit(id: string): void {
  formMode.value = 'edit';
  editingId.value = id;
  formVisible.value = true;
}

function openView(id: string): void {
  formMode.value = 'view';
  editingId.value = id;
  formVisible.value = true;
}

/** 打开子档案抽屉（M1-01）：教育经历 / 合同 / 厂内调动 / 紧急联系人 */
function openProfile(row: EmployeeDetail): void {
  profileEmployee.value = row;
  profileVisible.value = true;
}

async function handleExport(): Promise<void> {
  exporting.value = true;
  try {
    const { page: _page, pageSize: _pageSize, ...rest } = buildQuery();
    const blob = await employeeApi.exportExcel(rest);
    const stamp = new Date().toISOString().slice(0, 10);
    saveBlob(blob, t('employee.exportFilename', { date: stamp }));
    ElMessage.success(t('employee.exported', { total }));
  } catch {
    // 拦截器已提示；下载接口返回二进制的错误信息这里不再二次提示
  } finally {
    exporting.value = false;
  }
}

async function handleDelete(row: EmployeeDetail): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('employee.deleteConfirm', { name: row.nameVi, no: row.employeeNo }),
      t('employee.deleteTitle'),
      { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
    );
  } catch {
    return;
  }
  try {
    await employeeApi.remove(row.id);
    ElMessage.success(t('employee.deleted'));
    // 当前页删空时回退一页
    if (rows.value.length === 1 && query.page > 1) query.page -= 1;
    await fetchList();
  } catch {
    // 拦截器已提示
  }
}

onMounted(async () => {
  await loadDeptTree();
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

.emp-table :deep(.cell) {
  font-size: 13px;
}

.cell-name {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.cell-name__vi {
  font-weight: 500;
  color: var(--fk-text-strong, #1f2d3d);
}

.cell-name__zh {
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}

.cell-appraisal {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.cell-appraisal__main {
  display: flex;
  align-items: center;
  gap: 6px;
}

.cell-appraisal__score {
  font-weight: 500;
  color: var(--fk-text-strong, #1f2d3d);
}

.cell-appraisal__sub {
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}

.cell-appraisal__empty {
  color: var(--fk-text-muted, #909399);
}

.masked-text {
  color: var(--fk-text-muted, #909399);
  letter-spacing: 0.5px;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}
</style>