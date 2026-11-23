<template>
  <el-dialog v-model="visible" :title="t('user.resetPwd.title')" width="480px" destroy-on-close>
    <p class="dialog-hint">{{ t('user.resetPwd.target', { name: displayName }) }}</p>
    <el-form ref="formRef" :model="form" :rules="rules" label-width="100px" @submit.prevent>
      <el-form-item :label="t('user.resetPwd.newPwd')" prop="newPwd">
        <el-input v-model="form.newPwd" type="password" show-password autocomplete="new-password" />
      </el-form-item>
      <el-form-item :label="t('user.resetPwd.confirmPwd')" prop="confirmPwd">
        <el-input v-model="form.confirmPwd" type="password" show-password autocomplete="new-password" />
      </el-form-item>
    </el-form>
    <el-alert :title="t('user.resetPwd.tip')" type="warning" :closable="false" show-icon />
    <template #footer>
      <el-button @click="visible = false">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">{{ t('common.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
/** 重置口令弹窗（M0-20）：新口令只在本次提交出现，表单关闭即清空。 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import userApi, { type UserItem } from '@/api/user';

const props = defineProps<{ modelValue: boolean; user: UserItem | null }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; saved: [] }>();

const { t } = useI18n();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const formRef = ref<FormInstance>();
const saving = ref(false);
const form = reactive({ newPwd: '', confirmPwd: '' });

const displayName = computed(() => props.user?.displayName || props.user?.username || '');

const rules = computed<FormRules>(() => ({
  newPwd: [
    { required: true, message: t('user.validation.pwdRequired'), trigger: 'blur' },
    {
      pattern: /^(?=.*[A-Za-z])(?=.*\d).{8,64}$/,
      message: t('user.validation.pwdRule'),
      trigger: 'blur',
    },
  ],
  confirmPwd: [
    { required: true, message: t('user.validation.pwdRequired'), trigger: 'blur' },
    {
      validator: (_rule, value: string, callback: (error?: Error) => void) => {
        if (value !== form.newPwd) callback(new Error(t('user.validation.pwdMismatch')));
        else callback();
      },
      trigger: 'blur',
    },
  ],
}));

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      form.newPwd = '';
      form.confirmPwd = '';
      formRef.value?.clearValidate();
    }
  },
);

async function handleSubmit(): Promise<void> {
  if (!props.user || !formRef.value) return;
  const valid = await formRef.value.validate().catch(() => false);
  if (!valid) return;
  saving.value = true;
  try {
    await userApi.resetPassword(props.user.id, form.newPwd);
    ElMessage.success(t('user.pwdReset', { name: displayName.value }));
    visible.value = false;
    emit('saved');
  } catch {
    // 拦截器已提示
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.dialog-hint {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--fk-text-muted, #606266);
}
</style>