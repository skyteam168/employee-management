<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('user.title') }}</h2>
            <p class="page__subtitle">{{ t('user.subtitle') }}</p>
          </div>
          <el-tag type="info" effect="plain">{{ t('user.countHint', { total }) }}</el-tag>
        </div>
      </template>

      <!-- 筛选区（rule.md §7.2：筛选 → 操作 → 表格 → 分页） -->
      <el-form :inline="true" class="filter-form" @submit.prevent>
        <el-form-item :label="t('user.filter.keyword')">
          <el-input
            v-model="query.keyword"
            :placeholder="t('user.filter.keywordPlaceholder')"
            clearable
            style="width: 220px"
            @keyup.enter="handleSearch"
            @clear="handleSearch"
          />
        </el-form-item>
        <el-form-item :label="t('user.filter.status')">
          <el-select v-model="query.status" clearable style="width: 140px" :placeholder="t('user.filter.allStatus')" @change="handleSearch">
            <el-option :label="t('user.status.on')" :value="1" />
            <el-option :label="t('user.status.off')" :value="0" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="handleSearch">{{ t('common.search') }}</el-button>
          <el-button :icon="Refresh" @click="handleReset">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>

      <div class="action-bar">
        <el-button
          v-if="authStore.hasPermission('system:user:create')"
          type="primary"
          :icon="Plus"
          @click="openCreate"
        >
          {{ t('user.action.create') }}
        </el-button>
        <el-button :icon="Refresh" :loading="loading" @click="fetchList">{{ t('user.action.refresh') }}</el-button>
        <span class="action-bar__total">{{ t('user.countHint', { total }) }}</span>
      </div>

      <el-alert v-if="loadError" :title="loadError" type="error" show-icon :closable="false" class="load-error" />

      <el-table v-loading="loading" :data="rows" border stripe class="user-table" :empty-text="t('user.empty')">
        <el-table-column :label="t('user.column.username')" prop="username" width="150" fixed="left">
          <template #default="{ row }">
            <strong>{{ row.username }}</strong>
          </template>
        </el-table-column>
        <el-table-column :label="t('user.column.displayName')" prop="displayName" min-width="150" />
        <el-table-column :label="t('user.column.employee')" min-width="150">
          <template #default="{ row }">
            <span v-if="row.employee || row.employeeId">{{ employeeLabel(row) }}</span>
            <span v-else class="muted">{{ t('user.noEmployee') }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('user.column.roles')" min-width="220">
          <template #default="{ row }">
            <template v-if="row.roles?.length">
              <el-tag v-for="role in row.roles" :key="role.id" size="small" type="success" effect="plain" class="role-tag">
                {{ roleLabel(role) }}
              </el-tag>
            </template>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('user.column.status')" width="100">
          <template #default="{ row }">
            <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small">
              {{ row.status === 1 ? t('user.status.on') : t('user.status.off') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('user.column.lastLogin')" width="170">
          <template #default="{ row }">{{ formatTime(row.lastLoginAt) }}</template>
        </el-table-column>
        <el-table-column :label="t('user.column.createdAt')" width="170">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column :label="t('user.column.actions')" width="300" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="authStore.hasPermission('system:user:update')"
              link
              type="primary"
              @click="openEdit(row)"
            >
              {{ t('user.action.edit') }}
            </el-button>
            <el-button
              v-if="authStore.hasPermission('system:user:update')"
              link
              type="primary"
              @click="openAssign(row)"
            >
              {{ t('user.action.assignRoles') }}
            </el-button>
            <el-button
              v-if="authStore.hasPermission('system:user:reset-password')"
              link
              type="warning"
              @click="openPwd(row)"
            >
              {{ t('user.action.resetPwd') }}
            </el-button>
            <el-button
              v-if="authStore.hasPermission('system:user:update')"
              link
              type="danger"
              :disabled="row.id === authStore.user?.id"
              @click="handleDelete(row)"
            >
              {{ t('user.action.delete') }}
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

    <UserFormDialog v-model="formVisible" :user-id="editingId" :roles="roles" @saved="fetchList" />
    <UserRoleDialog v-model="assignVisible" :user="assignTarget" :roles="roles" @saved="fetchList" />
    <UserPwdDialog v-model="pwdVisible" :user="pwdTarget" />
  </div>
</template>

<script setup lang="ts">
/**
 * 用户管理页（M0-20）。
 * - 列表接口 /users，角色选项来自 /roles（只读，用于展示与分配）
 * - 按钮按 system:user:* 权限码控制显示，后端仍逐个接口校验（rule.md §4.2）
 * - 口令只在弹窗里出现，不落列表、不进 URL
 */
import { onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus, Refresh, Search } from '@element-plus/icons-vue';
import type { RoleSummary } from '@em/shared';
import userApi, { type UserItem } from '@/api/user';
import roleApi, { type RoleItem } from '@/api/role';
import { useAppStore, useAuthStore } from '@/stores';
import UserFormDialog from './UserFormDialog.vue';
import UserRoleDialog from './UserRoleDialog.vue';
import { formatDateTime } from '@/utils/datetime';
import UserPwdDialog from './UserPwdDialog.vue';

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const rows = ref<UserItem[]>([]);
const total = ref(0);
const loading = ref(false);
const loadError = ref('');
const roles = ref<RoleItem[]>([]);

const query = reactive({
  page: 1,
  pageSize: 20,
  keyword: '',
  status: undefined as number | undefined,
});

const formVisible = ref(false);
const editingId = ref<string | null>(null);
const assignVisible = ref(false);
const assignTarget = ref<UserItem | null>(null);
const pwdVisible = ref(false);
const pwdTarget = ref<UserItem | null>(null);

function roleLabel(role: RoleSummary | RoleItem): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return role.nameVi || role.nameZh;
  if (locale.startsWith('en')) return role.nameEn || role.nameZh;
  return role.nameZh || role.nameVi;
}

function formatTime(value?: string | null): string {
  return formatDateTime(value);
}

/** 关联员工列：优先显示「工号 姓名」，拿不到员工信息时才退回 ID 片段 */
function employeeLabel(row: UserItem): string {
  const e = row.employee;
  if (!e) return row.employeeId ? shortId(row.employeeId) : '';
  const locale = appStore.locale.toLowerCase();
  const name = locale.startsWith('vi') ? e.nameVi : e.nameZh || e.nameVi;
  return e.employeeNo ? `${e.employeeNo} ${name}` : name;
}

function shortId(id: string): string {
  return id.slice(0, 8);
}

async function loadRoles(): Promise<void> {
  try {
    roles.value = await roleApi.list();
  } catch {
    roles.value = [];
  }
}

async function fetchList(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await userApi.list({
      page: query.page,
      pageSize: query.pageSize,
      keyword: query.keyword || undefined,
      status: query.status,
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
  query.keyword = '';
  query.status = undefined;
  query.page = 1;
  void fetchList();
}

function handleSizeChange(): void {
  query.page = 1;
  void fetchList();
}

function openCreate(): void {
  editingId.value = null;
  formVisible.value = true;
}

function openEdit(row: UserItem): void {
  editingId.value = row.id;
  formVisible.value = true;
}

function openAssign(row: UserItem): void {
  assignTarget.value = row;
  assignVisible.value = true;
}

function openPwd(row: UserItem): void {
  pwdTarget.value = row;
  pwdVisible.value = true;
}

async function handleDelete(row: UserItem): Promise<void> {
  if (row.id === authStore.user?.id) {
    ElMessage.warning(t('user.selfDelete'));
    return;
  }
  try {
    await ElMessageBox.confirm(
      t('user.deleteConfirm', { name: row.displayName || row.username }),
      t('user.deleteTitle'),
      { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
    );
  } catch {
    return;
  }
  try {
    await userApi.remove(row.id);
    ElMessage.success(t('user.deleted', { name: row.displayName || row.username }));
    if (rows.value.length === 1 && query.page > 1) query.page -= 1;
    await fetchList();
  } catch {
    // 拦截器已提示
  }
}

onMounted(async () => {
  await loadRoles();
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

.user-table :deep(.cell) {
  font-size: 13px;
}

.role-tag {
  margin: 0 4px 2px 0;
}

.mono {
  font-family: var(--fk-font-mono, Consolas, monospace);
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}

.muted {
  color: var(--fk-text-muted, #c0c4cc);
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}
</style>