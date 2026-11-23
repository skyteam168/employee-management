<template>
  <el-dialog
    v-model="visible"
    :title="isEdit ? t('role.form.editTitle') : t('role.form.createTitle')"
    width="600px"
    destroy-on-close
    @closed="handleClosed"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px" @submit.prevent>
      <el-form-item :label="t('role.form.code')" prop="code">
        <el-input v-model="form.code" :disabled="isEdit" :placeholder="t('role.form.codePlaceholder')" maxlength="50" />
        <div v-if="!isEdit" class="form-tip">{{ t('role.form.codeTip') }}</div>
      </el-form-item>
      <el-form-item :label="t('role.form.nameZh')" prop="nameZh">
        <el-input v-model="form.nameZh" maxlength="100" />
      </el-form-item>
      <el-form-item :label="t('role.form.nameVi')" prop="nameVi">
        <el-input v-model="form.nameVi" maxlength="140" />
      </el-form-item>
      <el-form-item :label="t('role.form.nameEn')">
        <el-input v-model="form.nameEn" maxlength="100" />
      </el-form-item>
      <el-form-item :label="t('role.form.description')">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="2"
          maxlength="255"
          show-word-limit
          :placeholder="t('role.form.descriptionPlaceholder')"
        />
      </el-form-item>
      <el-form-item v-if="isEdit" :label="t('role.form.status')">
        <el-switch
          v-model="form.status"
          :active-value="1"
          :inactive-value="0"
          :active-text="t('role.status.on')"
          :inactive-text="t('role.status.off')"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">{{ t('common.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
/** 角色新增 / 编辑弹窗（M0-20）。角色编码创建后不可改，作为外部系统对接键。 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import roleApi from '@/api/role';

const props = defineProps<{ modelValue: boolean; roleId?: string | null }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; saved: [] }>();

const { t } = useI18n();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const isEdit = computed(() => !!props.roleId);
const formRef = ref<FormInstance>();
const saving = ref(false);

const form = reactive({
  code: '',
  nameZh: '',
  nameVi: '',
  nameEn: '',
  description: '',
  status: 1,
});

const rules = computed<FormRules>(() => ({
  code: [
    { required: true, message: t('role.validation.codeRequired'), trigger: 'blur' },
    { pattern: /^[A-Z0-9_]{2,50}$/, message: t('role.validation.codeFormat'), trigger: 'blur' },
  ],
  nameZh: [{ required: true, message: t('role.validation.nameZhRequired'), trigger: 'blur' }],
  nameVi: [{ required: true, message: t('role.validation.nameViRequired'), trigger: 'blur' }],
}));

function resetForm(): void {
  form.code = '';
  form.nameZh = '';
  form.nameVi = '';
  form.nameEn = '';
  form.description = '';
  form.status = 1;
  formRef.value?.clearValidate();
}

async function loadDetail(id: string): Promise<void> {
  const detail = await roleApi.detail(id);
  form.code = detail.code;
  form.nameZh = detail.nameZh;
  form.nameVi = detail.nameVi;
  form.nameEn = detail.nameEn ?? '';
  form.description = detail.description ?? '';
  form.status = detail.status;
}

watch(
  () => [props.modelValue, props.roleId] as const,
  async ([open, id]) => {
    if (!open) return;
    resetForm();
    if (id) {
      try {
        await loadDetail(id);
      } catch {
        ElMessage.error(t('common.unknownError'));
      }
    }
  },
  { immediate: true },
);

async function handleSubmit(): Promise<void> {
  if (!formRef.value) return;
  const valid = await formRef.value.validate().catch(() => false);
  if (!valid) return;
  saving.value = true;
  try {
    if (isEdit.value && props.roleId) {
      await roleApi.update(props.roleId, {
        nameZh: form.nameZh,
        nameVi: form.nameVi,
        nameEn: form.nameEn || undefined,
        description: form.description || undefined,
        status: form.status,
      });
      ElMessage.success(t('role.updated', { name: form.nameZh }));
    } else {
      await roleApi.create({
        code: form.code,
        nameZh: form.nameZh,
        nameVi: form.nameVi,
        nameEn: form.nameEn || undefined,
        description: form.description || undefined,
      });
      ElMessage.success(t('role.created', { name: form.nameZh }));
    }
    visible.value = false;
    emit('saved');
  } catch {
    // 拦截器已提示
  } finally {
    saving.value = false;
  }
}

function handleClosed(): void {
  resetForm();
}
</script>

<style scoped>
.form-tip {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--fk-text-muted, #909399);
}
</style>