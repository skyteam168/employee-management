<template>
  <el-drawer
    v-model="visible"
    :title="t('role.grant.drawerTitle', { name: role?.nameZh ?? '' })"
    size="640px"
    destroy-on-close
    @closed="handleClosed"
  >
    <el-tabs v-model="activeTab">
      <el-tab-pane :label="t('role.grant.permissionTab')" name="perm">
        <div class="grant-toolbar">
          <el-button size="small" @click="checkAll">{{ t('role.grant.checkAll') }}</el-button>
          <el-button size="small" @click="checkMenus">{{ t('role.grant.menuOnly') }}</el-button>
          <el-button size="small" @click="clearAll">{{ t('role.grant.clearAll') }}</el-button>
          <span class="grant-toolbar__count">{{ t('role.grant.selected', { count: checkedCount }) }}</span>
        </div>
        <el-tree
          ref="treeRef"
          :data="permTree"
          node-key="key"
          show-checkbox
          default-expand-all
          :props="{ label: 'label', children: 'children' }"
          class="perm-tree"
          @check="refreshCount"
        >
          <template #default="{ data }">
            <span class="perm-node">
              <span class="perm-node__label">{{ data.label }}</span>
              <el-tag v-if="data.type" size="small" effect="plain" class="perm-node__tag">
                {{ t(`role.grant.type.${data.type}`) }}
              </el-tag>
              <span v-if="data.code" class="perm-node__code">{{ data.code }}</span>
            </span>
          </template>
        </el-tree>
      </el-tab-pane>

      <el-tab-pane :label="t('role.grant.scopeTab')" name="scope">
        <el-radio-group v-model="scopeType" class="scope-radios">
          <el-radio value="ALL">
            <div class="scope-radio">
              <span class="scope-radio__title">{{ t('role.grant.scopeAll') }}</span>
              <span class="scope-radio__tip">{{ t('role.grant.scopeAllTip') }}</span>
            </div>
          </el-radio>
          <el-radio value="DEPT">
            <div class="scope-radio">
              <span class="scope-radio__title">{{ t('role.grant.scopeDept') }}</span>
              <span class="scope-radio__tip">{{ t('role.grant.scopeDeptTip') }}</span>
            </div>
          </el-radio>
          <el-radio value="SELF">
            <div class="scope-radio">
              <span class="scope-radio__title">{{ t('role.grant.scopeSelf') }}</span>
              <span class="scope-radio__tip">{{ t('role.grant.scopeSelfTip') }}</span>
            </div>
          </el-radio>
        </el-radio-group>

        <el-form-item v-if="scopeType === 'DEPT'" :label="t('role.grant.scopeType')" label-width="90px" class="scope-dept">
          <el-tree-select
            v-model="scopeDeptIds"
            :data="deptTree"
            multiple
            filterable
            check-strictly
            show-checkbox
            collapse-tags
            collapse-tags-tooltip
            :render-after-expand="false"
            :placeholder="t('role.grant.scopeDeptPlaceholder')"
            style="width: 100%"
          />
        </el-form-item>

        <el-alert :title="t('role.grant.scopeHint')" type="info" :closable="false" show-icon />
      </el-tab-pane>
    </el-tabs>

    <template #footer>
      <div class="drawer-footer">
        <span class="drawer-footer__hint">
          {{ t('role.grant.selected', { count: checkedCount }) }} ·
          {{ t('role.grant.currentCount', { count: currentScopeCount }) }}
        </span>
        <div>
          <el-button @click="visible = false">{{ t('common.cancel') }}</el-button>
          <el-button type="primary" :loading="saving" @click="handleSave">{{ t('common.save') }}</el-button>
        </div>
      </div>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 角色授权抽屉（M0-20）：功能权限树 + 数据范围。
 * - 权限码与菜单来自 /meta/permissions，前端不硬编码权限清单（rule.md §4.2）
 * - 保存时先覆盖权限码再覆盖数据范围，后端各自清缓存；两接口任一失败都会提示
 * - DEPT 范围可多选，多条记录取并集
 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, type TreeInstance } from 'element-plus';
import type { DataScopeType, PermissionDef } from '@em/shared';
import metaApi, { type PermissionGroup } from '@/api/meta';
import deptApi, { type DeptItem } from '@/api/dept';
import roleApi, { type RoleItem } from '@/api/role';
import { useAppStore } from '@/stores';

interface PermNode {
  key: string;
  label: string;
  code?: string;
  type?: string;
  children?: PermNode[];
}

interface DeptNodeOption {
  value: string;
  label: string;
  children?: DeptNodeOption[];
}

const props = defineProps<{ modelValue: boolean; role: RoleItem | null }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; saved: [] }>();

const { t } = useI18n();
const appStore = useAppStore();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const activeTab = ref<'perm' | 'scope'>('perm');
const treeRef = ref<TreeInstance>();
const permTree = ref<PermNode[]>([]);
const allPerms = ref<PermissionDef[]>([]);
const deptTree = ref<DeptNodeOption[]>([]);
const deptFlat = ref<DeptItem[]>([]);
const checkedCount = ref(0);
const saving = ref(false);

const scopeType = ref<DataScopeType>('DEPT');
const scopeDeptIds = ref<string[]>([]);

const currentScopeCount = computed(() => {
  if (scopeType.value === 'DEPT') return scopeDeptIds.value.length;
  return 1;
});

const MODULE_KEYS = [
  'employee',
  'system',
  'talk',
  'appraisal',
  'exam',
  'election',
  'analytics',
];

function localeOf(): string {
  return appStore.locale.toLowerCase();
}

function permLabel(item: PermissionDef): string {
  const locale = localeOf();
  if (locale.startsWith('vi')) return item.nameVi;
  if (locale.startsWith('en')) return item.nameEn;
  return item.nameZh;
}

function moduleLabel(module: string): string {
  const key = MODULE_KEYS.includes(module) ? module : 'other';
  return t(`role.module.${key}`);
}

function buildTree(groups: PermissionGroup[]): PermNode[] {
  return groups
    .slice()
    .sort((a, b) => a.module.localeCompare(b.module))
    .map((group) => ({
      key: `module:${group.module}`,
      label: `${moduleLabel(group.module)}（${group.items.length}）`,
      children: group.items
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((item) => ({
          key: item.code,
          code: item.code,
          type: item.type,
          label: permLabel(item),
        })),
    }));
}

function buildDeptTree(items: DeptItem[]): DeptNodeOption[] {
  const map = new Map<string, DeptNodeOption>();
  const roots: DeptNodeOption[] = [];
  items.forEach((item) => {
    map.set(item.id, { value: item.id, label: `${item.nameZh} / ${item.nameVi}`, children: [] });
  });
  items.forEach((item) => {
    const node = map.get(item.id)!;
    const parent = item.parentId ? map.get(item.parentId) : undefined;
    if (parent) parent.children!.push(node);
    else roots.push(node);
  });
  // 叶子节点去掉空 children，避免出现无意义的展开箭头
  map.forEach((node) => {
    if (node.children && node.children.length === 0) delete node.children;
  });
  return roots;
}

function refreshCount(): void {
  const keys = (treeRef.value?.getCheckedKeys(false) ?? []) as string[];
  checkedCount.value = keys.filter((key) => !key.startsWith('module:')).length;
}

function checkAll(): void {
  treeRef.value?.setCheckedKeys(allPerms.value.map((item) => item.code));
  refreshCount();
}

function checkMenus(): void {
  treeRef.value?.setCheckedKeys(allPerms.value.filter((item) => item.type === 'MENU').map((item) => item.code));
  refreshCount();
}

function clearAll(): void {
  treeRef.value?.setCheckedKeys([]);
  refreshCount();
}

async function loadBase(): Promise<void> {
  const [groups, depts] = await Promise.all([metaApi.permissions(), deptApi.flat().catch(() => [] as DeptItem[])]);
  permTree.value = buildTree(groups);
  allPerms.value = groups.flatMap((group) => group.items);
  deptFlat.value = depts;
  deptTree.value = buildDeptTree(depts);
}

async function loadRole(id: string): Promise<void> {
  const detail = await roleApi.detail(id);
  const codes = detail.permissions.map((item) => item.code);
  treeRef.value?.setCheckedKeys(codes);
  checkedCount.value = codes.length;

  const scopes = detail.dataScopes ?? [];
  if (scopes.some((scope) => scope.scopeType === 'ALL')) {
    scopeType.value = 'ALL';
    scopeDeptIds.value = [];
  } else if (scopes.some((scope) => scope.scopeType === 'DEPT')) {
    scopeType.value = 'DEPT';
    scopeDeptIds.value = scopes
      .filter((scope) => scope.scopeType === 'DEPT' && scope.scopeId)
      .map((scope) => scope.scopeId as string);
  } else if (scopes.some((scope) => scope.scopeType === 'SELF')) {
    scopeType.value = 'SELF';
    scopeDeptIds.value = [];
  } else {
    scopeType.value = 'ALL';
    scopeDeptIds.value = [];
  }
}

watch(
  () => [props.modelValue, props.role?.id] as const,
  async ([open, id]) => {
    if (!open || !id) return;
    activeTab.value = 'perm';
    try {
      await loadBase();
      // el-tree 需要挂载后才能 setCheckedKeys
      requestAnimationFrame(() => {
        void loadRole(id);
      });
    } catch {
      ElMessage.error(t('common.unknownError'));
    }
  },
  { immediate: true },
);

async function handleSave(): Promise<void> {
  if (!props.role) return;
  if (scopeType.value === 'DEPT' && scopeDeptIds.value.length === 0) {
    ElMessage.warning(t('role.grant.scopeDeptRequired'));
    activeTab.value = 'scope';
    return;
  }
  const keys = (treeRef.value?.getCheckedKeys(false) ?? []) as string[];
  const codes = keys.filter((key) => !key.startsWith('module:'));

  const scopes =
    scopeType.value === 'DEPT'
      ? scopeDeptIds.value.map((id) => ({ scopeType: 'DEPT' as DataScopeType, scopeId: id }))
      : [{ scopeType: scopeType.value, scopeId: null }];

  saving.value = true;
  try {
    await roleApi.setPermissions(props.role.id, codes);
    await roleApi.setDataScopes(props.role.id, scopes);
    ElMessage.success(t('role.granted', { name: props.role.nameZh }));
    visible.value = false;
    emit('saved');
  } catch {
    // 拦截器已提示
  } finally {
    saving.value = false;
  }
}

function handleClosed(): void {
  treeRef.value?.setCheckedKeys([]);
  checkedCount.value = 0;
  scopeDeptIds.value = [];
  activeTab.value = 'perm';
}

// deptFlat 仅用于构建树，保留引用便于后续按 id 反查名称
void deptFlat;
</script>

<style scoped>
.grant-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.grant-toolbar__count {
  margin-left: auto;
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}

.perm-tree {
  max-height: calc(100vh - 260px);
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
}

.perm-node {
  display: flex;
  align-items: center;
  gap: 8px;
}

.perm-node__code {
  font-family: var(--fk-font-mono, Consolas, monospace);
  font-size: 11px;
  color: var(--fk-text-muted, #b0b3b8);
}

.scope-radios {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: flex-start;
}

.scope-radio {
  display: flex;
  flex-direction: column;
  line-height: 1.5;
}

.scope-radio__title {
  font-weight: 500;
}

.scope-radio__tip {
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}

.scope-dept {
  margin: 16px 0;
}

.drawer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.drawer-footer__hint {
  font-size: 12px;
  color: var(--fk-text-muted, #909399);
}
</style>