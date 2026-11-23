<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('role.title') }}</h2>
            <p class="page__subtitle">{{ t('role.subtitle') }}</p>
          </div>
          <el-tag type="info" effect="plain">{{ t('role.countHint', { total: rows.length }) }}</el-tag>
        </div>
      </template>

      <div class="action-bar">
        <el-button
          v-if="authStore.hasPermission('system:role:manage')"
          type="primary"
          :icon="Plus"
          @click="openCreate"
        >
          {{ t('role.action.create') }}
        </el-button>
        <el-button :icon="Refresh" :loading="loading" @click="fetchList">{{ t('role.action.refresh') }}</el-button>
        <span class="action-bar__total">{{ t('role.countHint', { total: rows.length }) }}</span>
      </div>

      <el-alert v-if="loadError" :title="loadError" type="error" show-icon :closable="false" class="load-error" />

      <el-table v-loading="loading" :data="rows" border stripe class="role-table" :empty-text="t('role.empty')">
        <el-table-column :label="t('role.column.code')" width="190" fixed="left">
          <template #default="{ row }">
            <span class="mono">{{ row.code }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('role.column.nameZh')" prop="nameZh" min-width="150" />
        <el-table-column :label="t('role.column.nameVi')" prop="nameVi" min-width="170" />
        <el-table-column :label="t('role.column.nameEn')" min-width="150">
          <template #default="{ row }">{{ row.nameEn || '—' }}</template>
        </el-table-column>
        <el-table-column :label="t('role.column.permissionCount')" width="100" align="center">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ row.permissionCount }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('role.column.userCount')" width="90" align="center" prop="userCount" />
        <el-table-column :label="t('role.column.type')" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="row.isSystem ? 'warning' : 'success'" effect="plain">
              {{ row.isSystem ? t('role.type.system') : t('role.type.custom') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('role.column.status')" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 1 ? 'success' : 'info'">
              {{ row.status === 1 ? t('role.status.on') : t('role.status.off') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('role.column.actions')" width="280" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="authStore.hasPermission('system:role:manage')"
              link
              type="primary"
              @click="openEdit(row)"
            >
              {{ t('role.action.edit') }}
            </el-button>
            <el-button link type="primary" @click="openGrant(row)">{{ t('role.action.grant') }}</el-button>
            <el-tooltip
              v-if="row.isSystem"
              :content="t('role.systemLocked')"
              placement="top"
            >
              <span class="btn-disabled">
                <el-button link type="danger" disabled>{{ t('role.action.delete') }}</el-button>
              </span>
            </el-tooltip>
            <el-button
              v-else-if="authStore.hasPermission('system:role:manage')"
              link
              type="danger"
              @click="handleDelete(row)"
            >
              {{ t('role.action.delete') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <RoleFormDialog v-model="formVisible" :role-id="editingId" @saved="fetchList" />
    <RoleGrantDrawer v-model="grantVisible" :role="grantTarget" @saved="fetchList" />
  </div>
</template>

<script setup lang="ts">
/**
 * 角色管理页（M0-20）。
 * - 列表 /roles 一次返回全部角色（数量有限，不做分页）
 * - 内置角色（isSystem）不可删除，按钮直接禁用并给出提示
 * - 权限与数据范围在抽屉里维护，保存后后端清权限缓存，立即生效
 */
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus, Refresh } from '@element-plus/icons-vue';
import roleApi, { type RoleItem } from '@/api/role';
import { useAuthStore } from '@/stores';
import RoleFormDialog from './RoleFormDialog.vue';
import RoleGrantDrawer from './RoleGrantDrawer.vue';

const { t } = useI18n();
const authStore = useAuthStore();

const rows = ref<RoleItem[]>([]);
const loading = ref(false);
const loadError = ref('');

const formVisible = ref(false);
const editingId = ref<string | null>(null);
const grantVisible = ref(false);
const grantTarget = ref<RoleItem | null>(null);

async function fetchList(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    rows.value = await roleApi.list();
  } catch (error) {
    loadError.value = (error as Error).message || t('common.unknownError');
    rows.value = [];
  } finally {
    loading.value = false;
  }
}

function openCreate(): void {
  editingId.value = null;
  formVisible.value = true;
}

function openEdit(row: RoleItem): void {
  editingId.value = row.id;
  formVisible.value = true;
}

function openGrant(row: RoleItem): void {
  grantTarget.value = row;
  grantVisible.value = true;
}

async function handleDelete(row: RoleItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('role.deleteConfirm', { name: row.nameZh }),
      t('role.deleteTitle'),
      { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
    );
  } catch {
    return;
  }
  try {
    await roleApi.remove(row.id);
    ElMessage.success(t('role.deleted', { name: row.nameZh }));
    await fetchList();
  } catch {
    // 拦截器已提示
  }
}

onMounted(fetchList);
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

.role-table :deep(.cell) {
  font-size: 13px;
}

.mono {
  font-family: var(--fk-font-mono, Consolas, monospace);
  font-size: 12px;
}

.btn-disabled {
  display: inline-block;
  margin-left: 8px;
}
</style>