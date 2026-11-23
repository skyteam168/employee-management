<template>
  <el-dialog
    :model-value="modelValue"
    :title="isEdit ? t('skill.form.editTitle') : t('skill.form.createTitle')"
    width="560px"
    :close-on-click-modal="false"
    @update:model-value="emitClose"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="130px" @submit.prevent>
      <el-form-item :label="t('skill.form.code')" prop="code">
        <el-input v-model="form.code" :disabled="isEdit" maxlength="50" />
        <div class="form-tip">{{ t('skill.form.codeTip') }}</div>
      </el-form-item>
      <el-form-item :label="t('skill.form.nameZh')" prop="nameZh">
        <el-input v-model="form.nameZh" maxlength="120" />
      </el-form-item>
      <el-form-item :label="t('skill.form.nameVi')" prop="nameVi">
        <el-input v-model="form.nameVi" maxlength="160" />
      </el-form-item>
      <el-form-item :label="t('skill.form.nameEn')">
        <el-input v-model="form.nameEn" maxlength="120" />
      </el-form-item>
      <el-form-item :label="t('skill.form.category')">
        <el-input v-model="form.category" maxlength="60" :placeholder="t('skill.form.categoryPlaceholder')" />
      </el-form-item>
      <el-form-item v-if="isEdit" :label="t('skill.form.status')">
        <el-switch v-model="form.status" :active-value="1" :inactive-value="0" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="emitClose(false)">{{ t('skill.form.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="submit">{{ t('skill.form.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus';
import { ElMessage } from 'element-plus';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SkillItem } from '@em/shared';
import { skillApi } from '@/api/skill';

const props = defineProps<{ modelValue: boolean; skill: SkillItem | null }>();
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void; (e: 'saved'): void }>();
const { t } = useI18n();

const formRef = ref<FormInstance>();
const saving = ref(false);
const isEdit = computed(() => !!props.skill);

const form = reactive({
  code: '',
  nameZh: '',
  nameVi: '',
  nameEn: '',
  category: '',
  status: 1,
});

const rules = computed<FormRules>(() => ({
  code: [{ required: true, message: t('skill.validation.code'), trigger: 'blur' }],
  nameZh: [{ required: true, message: t('skill.validation.nameZh'), trigger: 'blur' }],
  nameVi: [{ required: true, message: t('skill.validation.nameVi'), trigger: 'blur' }],
}));

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    const row = props.skill;
    form.code = row?.code ?? '';
    form.nameZh = row?.nameZh ?? '';
    form.nameVi = row?.nameVi ?? '';
    form.nameEn = row?.nameEn ?? '';
    form.category = row?.category ?? '';
    form.status = row?.status ?? 1;
    formRef.value?.clearValidate();
  },
);

function emitClose(value: boolean) {
  emit('update:modelValue', value);
}

async function submit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  saving.value = true;
  try {
    if (isEdit.value && props.skill) {
      await skillApi.update(props.skill.id, {
        nameZh: form.nameZh,
        nameVi: form.nameVi,
        nameEn: form.nameEn || null,
        category: form.category || null,
        status: form.status,
      });
      ElMessage.success(t('skill.message.updated'));
    } else {
      await skillApi.create({
        code: form.code,
        nameZh: form.nameZh,
        nameVi: form.nameVi,
        nameEn: form.nameEn || undefined,
        category: form.category || undefined,
      });
      ElMessage.success(t('skill.message.created'));
    }
    emit('saved');
    emitClose(false);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.form-tip {
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
  margin-top: 4px;
}
</style>