<!--
  知识点标签维护弹窗（M3-02）
  - 知识点是全厂共享配置：编号唯一、中越名称必填、英语选填、可启用/停用、软删除；
  - 被题目引用的知识点不允许停用/删除，后端拦截，这里把引用数直接显示出来便于判断；
  - 编辑带 version 乐观锁，保存成功后向上抛 changed 让列表刷新下拉。
-->
<template>
  <el-dialog
    :model-value="modelValue"
    :title="t('exam.question.knowledge.title')"
    width="760px"
    @update:model-value="emit('update:modelValue', $event)"
    @open="load"
  >
    <p class="dialog-subtitle">{{ t('exam.question.knowledge.subtitle') }}</p>

    <div class="toolbar">
      <el-input
        v-model="keyword"
        :placeholder="t('exam.question.filter.keywordPlaceholder')"
        :prefix-icon="Search"
        clearable
        style="width: 240px"
        @clear="load"
        @keyup.enter="load"
      />
      <el-select v-model="enabledFilter" clearable style="width: 140px" @change="load">
        <el-option :label="t('exam.question.allStatuses')" value="" />
        <el-option :label="t('exam.question.knowledge.yes')" :value="true" />
        <el-option :label="t('exam.question.knowledge.no')" :value="false" />
      </el-select>
      <el-button :icon="Plus" type="primary" @click="openCreate">
        {{ t('exam.question.knowledge.add') }}
      </el-button>
    </div>

    <el-table v-loading="loading" :data="rows" size="small" height="360">
      <el-table-column prop="code" :label="t('exam.question.knowledge.code')" width="130" />
      <el-table-column :label="t('exam.question.knowledge.nameZh')" min-width="140">
        <template #default="{ row }">
          <div>{{ row.nameZh }}</div>
          <div class="muted">{{ row.nameVi }}</div>
        </template>
      </el-table-column>
      <el-table-column :label="t('exam.question.knowledge.enabled')" width="100">
        <template #default="{ row }">
          <el-tag :type="row.enabled ? 'success' : 'info'" size="small" effect="plain">
            {{ row.enabled ? t('exam.question.knowledge.yes') : t('exam.question.knowledge.no') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        prop="questionCount"
        :label="t('exam.question.knowledge.questionCount')"
        width="100"
        align="center"
      />
      <el-table-column :label="t('exam.question.table.actions')" width="140" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openEdit(row)">
            {{ t('exam.question.knowledge.edit') }}
          </el-button>
          <el-button link type="danger" @click="remove(row)">
            {{ t('exam.question.knowledge.delete') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <span class="muted">{{ t('exam.question.knowledge.empty') }}</span>
      </template>
    </el-table>

    <el-dialog
      v-model="formVisible"
      :title="editing ? t('exam.question.knowledge.edit') : t('exam.question.knowledge.add')"
      width="520px"
      append-to-body
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="120px">
        <el-form-item :label="t('exam.question.knowledge.code')" prop="code">
          <el-input
            v-model="form.code"
            maxlength="32"
            :placeholder="t('exam.question.knowledge.codePlaceholder')"
          />
        </el-form-item>
        <el-form-item :label="t('exam.question.knowledge.nameZh')" prop="nameZh">
          <el-input v-model="form.nameZh" maxlength="100" />
        </el-form-item>
        <el-form-item :label="t('exam.question.knowledge.nameVi')" prop="nameVi">
          <el-input v-model="form.nameVi" maxlength="100" />
        </el-form-item>
        <el-form-item :label="t('exam.question.knowledge.nameEn')">
          <el-input v-model="form.nameEn" maxlength="100" />
        </el-form-item>
        <el-form-item :label="t('exam.question.knowledge.description')">
          <el-input v-model="form.description" type="textarea" :rows="2" maxlength="500" />
        </el-form-item>
        <el-form-item :label="t('exam.question.knowledge.sortOrder')">
          <el-input-number v-model="form.sortOrder" :min="0" :max="9999" :step="10" />
        </el-form-item>
        <el-form-item :label="t('exam.question.knowledge.enabled')">
          <el-switch v-model="form.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="formVisible = false">
          {{ t('exam.question.knowledge.cancel') }}
        </el-button>
        <el-button type="primary" :loading="saving" @click="submit">
          {{ t('exam.question.knowledge.save') }}
        </el-button>
      </template>
    </el-dialog>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus';
import { Plus, Search } from '@element-plus/icons-vue';
import type { ExamKnowledgePointItem } from '@em/shared';
import { examKnowledgePointApi, type KnowledgePointPayload } from '@/api/exam';

const props = defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void;
  (event: 'changed'): void;
}>();

const { t } = useI18n();

const rows = ref<ExamKnowledgePointItem[]>([]);
const loading = ref(false);
const keyword = ref('');
const enabledFilter = ref<boolean | string>('');

/** 编辑态时带原版本号；新建为 null */
const editing = ref<ExamKnowledgePointItem | null>(null);
const formVisible = ref(false);
const saving = ref(false);
const formRef = ref<FormInstance>();

const form = reactive<KnowledgePointPayload>({
  code: '',
  nameZh: '',
  nameVi: '',
  nameEn: '',
  description: '',
  enabled: true,
  sortOrder: 0,
});

const rules = computed<FormRules>(() => ({
  code: [
    { required: true, message: t('exam.question.knowledge.required'), trigger: 'blur' },
    {
      pattern: /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/,
      message: t('exam.question.knowledge.required'),
      trigger: 'blur',
    },
  ],
  nameZh: [{ required: true, message: t('exam.question.knowledge.required'), trigger: 'blur' }],
  nameVi: [{ required: true, message: t('exam.question.knowledge.required'), trigger: 'blur' }],
}));

async function load(): Promise<void> {
  loading.value = true;
  try {
    rows.value = await examKnowledgePointApi.list({
      keyword: keyword.value || undefined,
      enabled: enabledFilter.value === '' ? undefined : Boolean(enabledFilter.value),
    });
  } catch {
    ElMessage.error(t('exam.question.knowledge.loadFailed'));
  } finally {
    loading.value = false;
  }
}

function resetForm(): void {
  form.code = '';
  form.nameZh = '';
  form.nameVi = '';
  form.nameEn = '';
  form.description = '';
  form.enabled = true;
  form.sortOrder = rows.value.length * 10 + 10;
}

function openCreate(): void {
  editing.value = null;
  resetForm();
  formVisible.value = true;
}

function openEdit(row: ExamKnowledgePointItem): void {
  editing.value = row;
  form.code = row.code;
  form.nameZh = row.nameZh;
  form.nameVi = row.nameVi;
  form.nameEn = row.nameEn ?? '';
  form.description = row.description ?? '';
  form.enabled = row.enabled;
  form.sortOrder = row.sortOrder;
  formVisible.value = true;
}

async function submit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  saving.value = true;
  try {
    const payload: KnowledgePointPayload = {
      code: form.code.trim(),
      nameZh: form.nameZh.trim(),
      nameVi: form.nameVi.trim(),
      nameEn: form.nameEn?.trim() || undefined,
      description: form.description?.trim() || undefined,
      enabled: form.enabled,
      sortOrder: form.sortOrder,
    };
    if (editing.value) {
      await examKnowledgePointApi.update(editing.value.id, {
        ...payload,
        version: editing.value.version,
      });
      ElMessage.success(t('exam.question.knowledge.updated'));
    } else {
      await examKnowledgePointApi.create(payload);
      ElMessage.success(t('exam.question.knowledge.created'));
    }
    formVisible.value = false;
    await load();
    emit('changed');
  } finally {
    saving.value = false;
  }
}

async function remove(row: ExamKnowledgePointItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('exam.question.knowledge.deleteConfirm', { code: row.code }),
      t('exam.question.knowledge.delete'),
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await examKnowledgePointApi.remove(row.id, row.version);
  ElMessage.success(t('exam.question.knowledge.deleted'));
  await load();
  emit('changed');
}

void props;
</script>

<style scoped>
.dialog-subtitle {
  margin: 0 0 12px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.muted {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>