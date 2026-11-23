<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('dept.title') }}</h2>
            <p class="page__subtitle">{{ t('dept.subtitle') }}</p>
          </div>
          <div class="page__header-actions">
            <el-tag type="info" effect="plain">{{ scopeText }}</el-tag>
            <el-tag type="success" effect="plain">{{ t('dept.countHint') }}</el-tag>
          </div>
        </div>
      </template>

      <el-alert
        v-if="loadError"
        type="error"
        :title="loadError"
        :closable="false"
        show-icon
        class="load-error"
      >
        <el-button size="small" @click="fetchTree(false)">{{ t('common.refresh') }}</el-button>
      </el-alert>

      <el-row v-else :gutter="16">
        <!-- 左：组织树 -->
        <el-col :xs="24" :md="11" :lg="10">
          <div class="panel">
            <div class="panel__toolbar">
              <el-button
                v-permission="'system:dept:manage'"
                type="primary"
                :icon="Plus"
                @click="openCreate(null)"
              >
                {{ t('dept.action.createRoot') }}
              </el-button>
              <el-button :icon="Sort" @click="toggleExpand">
                {{ expanded ? t('dept.action.collapseAll') : t('dept.action.expandAll') }}
              </el-button>
              <el-button :icon="Refresh" :loading="loading" @click="fetchTree()">
                {{ t('common.refresh') }}
              </el-button>
            </div>

            <div v-loading="loading" class="tree-wrap">
              <el-tree
                v-if="tree.length > 0"
                :key="expanded ? 'expanded' : 'collapsed'"
                ref="treeRef"
                :data="tree"
                :props="treeProps"
                node-key="id"
                :default-expand-all="expanded"
                :expand-on-click-node="false"
                highlight-current
                :draggable="canManage"
                :allow-drag="allowDrag"
                :allow-drop="allowDrop"
                :empty-text="t('common.noData')"
                @node-click="handleNodeClick"
                @node-drop="handleDrop"
              >
                <template #default="{ data }">
                  <span class="dept-node">
                    <span class="dept-node__name">{{ displayName(data) }}</span>
                    <el-tag size="small" effect="plain" :type="typeTagType(data.type)">
                      {{ t(`dept.type.${data.type}`) }}
                    </el-tag>
                    <el-tag size="small" type="success" effect="plain" round>
                      {{ t('dept.node.count', { count: totalCount(data) }) }}
                    </el-tag>
                    <el-tag v-if="data.status === 0" size="small" type="info" effect="plain">
                      {{ t('dept.field.statusOff') }}
                    </el-tag>
                  </span>
                </template>
              </el-tree>
              <el-empty v-else :description="t('dept.empty.data')">
                <p class="empty-tip">{{ t('dept.empty.dataTip') }}</p>
              </el-empty>
            </div>
          </div>
        </el-col>

        <!-- 右：节点详情 -->
        <el-col :xs="24" :md="13" :lg="14">
          <div class="panel panel--detail">
            <el-empty v-if="!current" :description="t('dept.empty.select')" />
            <template v-else>
              <div class="detail__head">
                <div>
                  <h3 class="detail__title">{{ displayName(current) }}</h3>
                  <p class="detail__code">{{ current.code }}</p>
                </div>
                <el-tag :type="typeTagType(current.type)" effect="dark">
                  {{ t(`dept.type.${current.type}`) }}
                </el-tag>
              </div>

              <el-descriptions :column="2" border>
                <el-descriptions-item :label="t('dept.field.nameZh')">{{ current.nameZh }}</el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.nameVi')">{{ current.nameVi }}</el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.nameEn')">
                  {{ current.nameEn || '—' }}
                </el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.code')">{{ current.code }}</el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.parent')">{{ parentName }}</el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.level')">{{ current.level }}</el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.status')">
                  <el-tag size="small" :type="current.status === 1 ? 'success' : 'info'">
                    {{ current.status === 1 ? t('dept.field.statusOn') : t('dept.field.statusOff') }}
                  </el-tag>
                </el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.sortOrder')">{{ current.sortOrder }}</el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.employeeCount')">
                  <span class="count">{{ current.employeeCount ?? 0 }}</span>
                </el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.totalEmployeeCount')">
                  <span class="count">{{ totalCount(current) }}</span>
                </el-descriptions-item>
                <el-descriptions-item :label="t('dept.field.childCount')" :span="2">
                  {{ (current.children ?? []).length }}
                </el-descriptions-item>
              </el-descriptions>

              <div class="detail__actions">
                <el-button
                  v-permission="'system:dept:manage'"
                  type="primary"
                  :icon="Plus"
                  :disabled="current.type === 'TEAM'"
                  @click="openCreate(current)"
                >
                  {{ t('dept.action.createChild') }}
                </el-button>
                <el-button
                  v-permission="'system:dept:manage'"
                  type="warning"
                  :icon="Edit"
                  @click="openEdit(current)"
                >
                  {{ t('dept.action.edit') }}
                </el-button>
                <el-button
                  v-permission="'system:dept:manage'"
                  type="danger"
                  plain
                  :icon="Delete"
                  @click="handleRemove(current)"
                >
                  {{ t('dept.action.remove') }}
                </el-button>
              </div>
            </template>
          </div>
        </el-col>
      </el-row>
    </el-card>

    <DeptFormDialog
      v-model="formVisible"
      :mode="formMode"
      :dept="editingDept"
      :parent-id="formParentId"
      :tree="tree"
      @saved="handleSaved"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * 组织架构页（M0-20）。
 * - 树数据与在职人数全部来自 GET /depts/tree（后端按数据范围裁剪）
 * - 拖拽只允许 inner：改变上级并让后端级联重算子树 path/level；
 *   同级排序走表单里的「排序号」，避免拖拽顺序与后端排序规则不一致
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox, type AllowDropType, type TreeInstance } from 'element-plus';
import { Delete, Edit, Plus, Refresh, Sort } from '@element-plus/icons-vue';
import type { AllowDropFunction } from 'element-plus';
import type { DeptNode, DeptType } from '@em/shared';
import deptApi from '@/api/dept';
import { useAppStore, useAuthStore } from '@/stores';
import DeptFormDialog from './DeptFormDialog.vue';

/** el-tree 回调节点：用 Element Plus 的公开签名推导，避免引用内部类型路径 */
type TreeButtonNode = Parameters<AllowDropFunction>[0];

/** 每级允许的下级类型（与后端 assertTypeRule 保持一致） */
const CHILD_TYPES: Record<DeptType, DeptType[]> = {
  FACTORY: ['WORKSHOP', 'DEPARTMENT'],
  WORKSHOP: ['DEPARTMENT', 'TEAM'],
  DEPARTMENT: ['TEAM'],
  TEAM: [],
};

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const treeRef = ref<TreeInstance>();
const tree = ref<DeptNode[]>([]);
const loading = ref(false);
const loadError = ref('');
const selectedId = ref<string | null>(null);
const expanded = ref(true);

const formVisible = ref(false);
const formMode = ref<'create' | 'edit'>('create');
const editingDept = ref<DeptNode | null>(null);
const formParentId = ref<string | null>(null);

const canManage = computed(() => authStore.hasPermission('system:dept:manage'));

const treeProps = computed(() => ({
  label: appStore.locale.toLowerCase().startsWith('vi') ? 'nameVi' : 'nameZh',
  children: 'children',
}));

const scopeText = computed(() =>
  authStore.dataScope === 'ALL' ? t('dept.scopeAll') : t('dept.scopeDept'),
);

const current = computed<DeptNode | null>(() =>
  selectedId.value ? findNode(tree.value, selectedId.value) : null,
);

const parentName = computed(() => {
  const node = current.value;
  if (!node?.parentId) return '—';
  const parent = findNode(tree.value, node.parentId);
  return parent ? displayName(parent) : '—';
});

onMounted(() => {
  void fetchTree(false);
});

async function fetchTree(keepSelection = true): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    tree.value = await deptApi.tree();
    await nextTick();
    if (keepSelection && selectedId.value && findNode(tree.value, selectedId.value)) {
      treeRef.value?.setCurrentKey(selectedId.value);
    } else if (!keepSelection) {
      selectedId.value = null;
    }
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : t('common.unknownError');
  } finally {
    loading.value = false;
  }
}

/** 展开/收起靠重建树实现，else 需要遍历内部 store */
async function toggleExpand(): Promise<void> {
  expanded.value = !expanded.value;
  await nextTick();
  if (selectedId.value) treeRef.value?.setCurrentKey(selectedId.value);
}

function handleNodeClick(data: DeptNode): void {
  selectedId.value = data.id;
}

function allowDrag(node: TreeButtonNode): boolean {
  const source = asDept(node);
  return canManage.value && source.type !== 'FACTORY';
}

function allowDrop(dragging: TreeButtonNode, drop: TreeButtonNode, type: AllowDropType): boolean {
  if (type !== 'inner' || !canManage.value) return false;
  const source = asDept(dragging);
  const target = asDept(drop);
  if (source.type === 'FACTORY' || source.id === target.id) return false;
  if (target.path.startsWith(source.path)) return false;
  return CHILD_TYPES[target.type].includes(source.type);
}

async function handleDrop(dragging: TreeButtonNode, drop: TreeButtonNode): Promise<void> {
  const source = asDept(dragging);
  const target = asDept(drop);
  try {
    await deptApi.move(source.id, target.id);
    ElMessage.success(
      t('dept.drag.success', { name: displayName(source), parent: displayName(target) }),
    );
  } catch {
    // 失败原因已由 http 拦截器提示；重新拉树恢复 el-tree 的本地移动
  } finally {
    selectedId.value = source.id;
    await fetchTree();
  }
}

function openCreate(parent: DeptNode | null): void {
  formMode.value = 'create';
  editingDept.value = null;
  formParentId.value = parent?.id ?? null;
  formVisible.value = true;
}

function openEdit(node: DeptNode): void {
  formMode.value = 'edit';
  editingDept.value = node;
  formParentId.value = node.parentId;
  formVisible.value = true;
}

async function handleSaved(): Promise<void> {
  await fetchTree();
}

async function handleRemove(node: DeptNode): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('dept.deleteConfirm', { name: displayName(node) }),
      t('dept.deleteTitle'),
      {
        type: 'warning',
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel'),
      },
    );
  } catch {
    return;
  }
  try {
    await deptApi.remove(node.id);
    ElMessage.success(t('dept.deleted', { name: displayName(node) }));
    selectedId.value = null;
    await fetchTree(false);
  } catch {
    // 有下级/有员工时后端返回 2102/2103，提示已由拦截器弹出
  }
}

function asDept(node: TreeButtonNode): DeptNode {
  return node.data as unknown as DeptNode;
}

function findNode(nodes: DeptNode[], id: string | null): DeptNode | null {
  if (!id) return null;
  for (const node of nodes) {
    if (node.id === id) return node;
    const hit = findNode(node.children ?? [], id);
    if (hit) return hit;
  }
  return null;
}

/** 含下级在职人数：后端只给直属人数，父节点需要前端汇总 */
function totalCount(node: DeptNode): number {
  return (node.employeeCount ?? 0) +
    (node.children ?? []).reduce((sum, child) => sum + totalCount(child), 0);
}

function displayName(node: DeptNode): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return node.nameVi;
  if (locale.startsWith('en')) return node.nameEn || node.nameZh;
  return node.nameZh;
}

function typeTagType(type: DeptType): 'primary' | 'success' | 'warning' | 'info' {
  if (type === 'FACTORY') return 'primary';
  if (type === 'WORKSHOP') return 'success';
  if (type === 'DEPARTMENT') return 'warning';
  return 'info';
}
</script>

<style scoped>
.page__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.page__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}

.page__subtitle {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.page__header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}

.load-error {
  margin-bottom: 12px;
}

.panel {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  padding: 12px;
  min-height: 420px;
}

.panel--detail {
  background: var(--el-fill-color-blank);
}

.panel__toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}

.tree-wrap {
  min-height: 360px;
  max-height: calc(100vh - 320px);
  overflow: auto;
}

.dept-node {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  line-height: 22px;
}

.dept-node__name {
  font-size: 14px;
}

.empty-tip {
  max-width: 320px;
  margin: 4px auto 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.detail__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.detail__title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.detail__code {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
}

.count {
  font-weight: 600;
  color: var(--el-color-primary);
}

.detail__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}
</style>