<template>
  <el-dialog
    :model-value="modelValue"
    :title="title"
    width="640px"
    top="8vh"
    destroy-on-close
    :close-on-click-modal="false"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="115px" scroll-to-error @submit.prevent>
      <el-form-item :label="t('dept.form.parent')" prop="parentId">
        <el-tree-select
          v-model="form.parentId"
          :data="parentOptions"
          :props="treeProps"
          node-key="id"
          check-strictly
          clearable
          filterable
          default-expand-all
          :disabled="isFactory"
          :placeholder="t('dept.form.parentPlaceholder')"
          class="w-full"
        />
        <div class="form-tip">{{ t('dept.form.parentTip') }}</div>
      </el-form-item>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item :label="t('dept.field.type')" prop="type">
            <el-select v-model="form.type" class="w-full" :disabled="!typeOptions.length">
              <el-option
                v-for="item in typeOptions"
                :key="item"
                :value="item"
                :label="t(`dept.type.${item}`)"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('dept.form.code')" prop="code">
            <el-input
              v-model="form.code"
              :placeholder="t('dept.form.codePlaceholder')"
              :disabled="mode === 'edit'"
              maxlength="50"
            />
          </el-form-item>
        </el-col>
      </el-row>
      <div v-if="mode === 'create'" class="form-tip form-tip--inline">{{ t('dept.form.codeTip') }}</div>

      <el-form-item :label="t('dept.field.nameZh')" prop="nameZh">
        <el-input v-model="form.nameZh" :placeholder="t('dept.placeholder.nameZh')" maxlength="120" />
      </el-form-item>
      <el-form-item :label="t('dept.field.nameVi')" prop="nameVi">
        <el-input v-model="form.nameVi" :placeholder="t('dept.placeholder.nameVi')" maxlength="160" />
      </el-form-item>
      <el-form-item :label="t('dept.field.nameEn')" prop="nameEn">
        <el-input v-model="form.nameEn" :placeholder="t('dept.placeholder.nameEn')" maxlength="120" />
      </el-form-item>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item :label="t('dept.field.sortOrder')" prop="sortOrder">
            <el-input-number v-model="form.sortOrder" :min="0" :max="9999" controls-position="right" />
            <div class="form-tip">{{ t('dept.form.sortOrderTip') }}</div>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('dept.field.status')" prop="status">
            <el-radio-group v-model="form.status">
              <el-radio :value="1">{{ t('dept.field.statusOn') }}</el-radio>
              <el-radio :value="0">{{ t('dept.field.statusOff') }}</el-radio>
            </el-radio-group>
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="submit">{{ t('common.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
/**
 * 组织节点表单（新建/编辑复用，rule.md §7.3）。
 * 层级规则：顶级只能是工厂，上级类型决定可选类型；后端同样校验，前端只做交互约束。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import type { DeptNode, DeptType } from '@em/shared';
import deptApi, { type CreateDeptPayload, type UpdateDeptPayload } from '@/api/dept';
import { useAppStore } from '@/stores';

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    mode?: 'create' | 'edit';
    dept?: DeptNode | null;
    parentId?: string | null;
    tree: DeptNode[];
  }>(),
  { mode: 'create', dept: null, parentId: null },
);

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  saved: [];
}>();

const { t } = useI18n();
const appStore = useAppStore();

/** 每级允许的下级类型（与 apps/api 的 assertTypeRule 保持一致） */
const CHILD_TYPES: Record<DeptType, DeptType[]> = {
  FACTORY: ['WORKSHOP', 'DEPARTMENT'],
  WORKSHOP: ['DEPARTMENT', 'TEAM'],
  DEPARTMENT: ['TEAM'],
  TEAM: [],
};

interface FormState {
  parentId: string | null;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string;
  type: DeptType;
  sortOrder: number;
  status: number;
}

const formRef = ref<FormInstance>();
const saving = ref(false);
const form = reactive<FormState>({
  parentId: null,
  code: '',
  nameZh: '',
  nameVi: '',
  nameEn: '',
  type: 'FACTORY',
  sortOrder: 0,
  status: 1,
});

const treeProps = computed(() => ({
  label: appStore.locale.toLowerCase().startsWith('vi') ? 'nameVi' : 'nameZh',
  children: 'children',
}));

const isFactory = computed(() => props.mode === 'edit' && props.dept?.type === 'FACTORY');

/** 编辑时不能把节点挂到自己的后代下：整棵子树从候选里剔除 */
const parentOptions = computed(() => pruneTree(props.tree, props.mode === 'edit' ? props.dept?.id : undefined));

const parentType = computed<DeptType | null>(() => findNode(props.tree, form.parentId)?.type ?? null);
const typeOptions = computed<DeptType[]>(() =>
  parentType.value ? CHILD_TYPES[parentType.value] : ['FACTORY'],
);

const title = computed(() => {
  if (props.mode === 'edit') return t('dept.form.editTitle');
  const parent = findNode(props.tree, props.parentId ?? null);
  return parent
    ? t('dept.form.createChildTitle', { parent: displayName(parent) })
    : t('dept.form.createTitle');
});

const rules = computed<FormRules>(() => ({
  code: [
    { required: true, message: t('dept.validation.codeRequired'), trigger: 'blur' },
    { pattern: /^[A-Za-z0-9_-]+$/, message: t('dept.validation.codeFormat'), trigger: 'blur' },
  ],
  nameZh: [{ required: true, message: t('dept.validation.nameZhRequired'), trigger: 'blur' }],
  nameVi: [{ required: true, message: t('dept.validation.nameViRequired'), trigger: 'blur' }],
  type: [{ required: true, message: t('dept.validation.typeRequired'), trigger: 'change' }],
}));

/** 打开时回填：编辑取节点原值，新建继承上级 */
watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return;
    const dept = props.dept;
    form.parentId = props.mode === 'edit' ? dept?.parentId ?? null : props.parentId ?? null;
    form.code = props.mode === 'edit' ? dept?.code ?? '' : '';
    form.nameZh = props.mode === 'edit' ? dept?.nameZh ?? '' : '';
    form.nameVi = props.mode === 'edit' ? dept?.nameVi ?? '' : '';
    form.nameEn = props.mode === 'edit' ? dept?.nameEn ?? '' : '';
    form.type =
      props.mode === 'edit' ? dept?.type ?? 'FACTORY' : typeOptions.value[0] ?? 'FACTORY';
    form.sortOrder = props.mode === 'edit' ? dept?.sortOrder ?? 0 : 0;
    form.status = props.mode === 'edit' ? dept?.status ?? 1 : 1;
    formRef.value?.clearValidate();
  },
);

/** 上级变了而当前类型不再合法时，自动切到第一个合法类型 */
watch(
  () => form.parentId,
  () => {
    if (!typeOptions.value.includes(form.type) && typeOptions.value.length > 0) {
      form.type = typeOptions.value[0];
    }
  },
);

async function submit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  if (typeOptions.value.length === 0) {
    ElMessage.warning(t('dept.drag.teamNoChild'));
    return;
  }
  saving.value = true;
  try {
    if (props.mode === 'create') {
      const payload: CreateDeptPayload = {
        parentId: form.parentId || null,
        code: form.code.trim(),
        nameZh: form.nameZh.trim(),
        nameVi: form.nameVi.trim(),
        nameEn: form.nameEn.trim() || null,
        type: form.type,
        sortOrder: form.sortOrder,
        status: form.status,
      };
      await deptApi.create(payload);
      ElMessage.success(t('dept.created', { name: payload.nameZh }));
    } else if (props.dept) {
      const payload: UpdateDeptPayload = {
        nameZh: form.nameZh.trim(),
        nameVi: form.nameVi.trim(),
        nameEn: form.nameEn.trim() || null,
        type: form.type,
        sortOrder: form.sortOrder,
        status: form.status,
      };
      // 工厂是根节点，不参与上级变更；其余节点允许清空上级（提升为顶级）
      if (!isFactory.value) payload.parentId = form.parentId || null;
      await deptApi.update(props.dept.id, payload);
      ElMessage.success(t('dept.saved'));
    }
    emit('saved');
    emit('update:modelValue', false);
  } finally {
    saving.value = false;
  }
}

function pruneTree(nodes: DeptNode[], excludeId?: string): DeptNode[] {
  return nodes
    .filter((node) => node.id !== excludeId)
    .map((node) => ({ ...node, children: node.children ? pruneTree(node.children, excludeId) : [] }));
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

function displayName(node: DeptNode): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return node.nameVi;
  if (locale.startsWith('en')) return node.nameEn || node.nameZh;
  return node.nameZh;
}
</script>

<style scoped>
.w-full {
  width: 100%;
}

.form-tip {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}

.form-tip--inline {
  margin: -8px 0 12px 115px;
}
</style>