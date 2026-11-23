<template>
  <el-dialog
    v-model="visible"
    :title="isEdit ? t('user.form.editTitle') : t('user.form.createTitle')"
    width="620px"
    destroy-on-close
    @closed="handleClosed"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px" @submit.prevent>
      <el-form-item :label="t('user.form.username')" prop="username">
        <el-input
          v-model="form.username"
          :placeholder="t('user.form.usernamePlaceholder')"
          :disabled="isEdit"
          maxlength="64"
        />
        <div v-if="!isEdit" class="form-tip">{{ t('user.form.usernameTip') }}</div>
      </el-form-item>

      <el-form-item v-if="!isEdit" :label="t('user.form.pwd')" prop="pwd">
        <el-input
          v-model="form.pwd"
          type="password"
          show-password
          autocomplete="new-password"
          :placeholder="t('user.form.pwdPlaceholder')"
        />
      </el-form-item>

      <el-form-item :label="t('user.form.displayName')" prop="displayName">
        <el-input v-model="form.displayName" maxlength="120" :placeholder="t('user.form.displayNamePlaceholder')" />
      </el-form-item>

      <el-form-item :label="t('user.form.employee')">
        <el-select
          v-model="form.employeeId"
          filterable
          remote
          clearable
          reserve-keyword
          :remote-method="searchEmployees"
          :loading="employeeLoading"
          :placeholder="t('user.form.employeePlaceholder')"
          style="width: 100%"
        >
          <el-option
            v-for="item in employeeOptions"
            :key="item.id"
            :label="`${item.employeeNo} ${item.nameVi}`"
            :value="item.id"
          />
        </el-select>
      </el-form-item>

      <el-form-item v-if="!isEdit" :label="t('user.form.roles')">
        <RoleCheckboxGroup v-model="form.roleIds" :roles="roles" />
        <div class="form-tip">{{ t('user.form.rolesPlaceholder') }}</div>
      </el-form-item>

      <el-form-item :label="t('user.form.status')">
        <el-switch v-model="form.status" :active-value="1" :inactive-value="0" :active-text="t('user.status.on')" :inactive-text="t('user.status.off')" />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">{{ t('common.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
/**
 * 用户新增 / 编辑弹窗（M0-20）。
 * - 编辑时登录名只读（登录名是对外标识，rule.md §4.2 同组织编码口径）
 * - 关联员工用远程搜索，避免一次拉全量员工
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import type { EmployeeDetail } from '@em/shared';
import employeeApi from '@/api/employee';
import userApi from '@/api/user';
import { type RoleItem } from '@/api/role';
import RoleCheckboxGroup from '@/components/RoleCheckboxGroup.vue';

const props = defineProps<{
  modelValue: boolean;
  userId?: string | null;
  roles: RoleItem[];
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean]; saved: [] }>();

const { t } = useI18n();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const isEdit = computed(() => !!props.userId);
const formRef = ref<FormInstance>();
const saving = ref(false);
const employeeLoading = ref(false);
const employeeOptions = ref<EmployeeDetail[]>([]);

const form = reactive({
  username: '',
  pwd: '',
  displayName: '',
  employeeId: '' as string | null | undefined,
  roleIds: [] as string[],
  status: 1,
});

const rules = computed<FormRules>(() => ({
  username: [
    { required: true, message: t('user.validation.usernameRequired'), trigger: 'blur' },
    {
      pattern: /^[A-Za-z0-9._-]{2,64}$/,
      message: t('user.validation.usernameFormat'),
      trigger: 'blur',
    },
  ],
  pwd: [
    { required: true, message: t('user.validation.pwdRequired'), trigger: 'blur' },
    {
      pattern: /^(?=.*[A-Za-z])(?=.*\d).{8,64}$/,
      message: t('user.validation.pwdRule'),
      trigger: 'blur',
    },
  ],
  displayName: [{ required: true, message: t('user.validation.displayNameRequired'), trigger: 'blur' }],
}));

async function searchEmployees(keyword: string): Promise<void> {
  employeeLoading.value = true;
  try {
    const result = await employeeApi.list({ keyword: keyword || undefined, page: 1, pageSize: 20 });
    employeeOptions.value = result.items;
    // 编辑时把已关联的员工补进选项，避免下拉里看不到当前值
    if (form.employeeId && !employeeOptions.value.some((item) => item.id === form.employeeId)) {
      try {
        const detail = await employeeApi.detail(form.employeeId);
        employeeOptions.value = [detail, ...employeeOptions.value];
      } catch {
        // 员工可能已删除，忽略
      }
    }
  } catch {
    employeeOptions.value = [];
  } finally {
    employeeLoading.value = false;
  }
}

async function loadDetail(id: string): Promise<void> {
  const detail = await userApi.detail(id);
  form.username = detail.username;
  form.displayName = detail.displayName;
  form.employeeId = detail.employeeId;
  form.status = detail.status;
  form.pwd = '';
  form.roleIds = [...(detail.roleIds ?? [])];
  if (detail.employeeId) await searchEmployees('');
}

function resetForm(): void {
  form.username = '';
  form.pwd = '';
  form.displayName = '';
  form.employeeId = '';
  form.roleIds = [];
  form.status = 1;
  employeeOptions.value = [];
  formRef.value?.clearValidate();
}

watch(
  () => [props.modelValue, props.userId] as const,
  async ([open, id]) => {
    if (!open) return;
    resetForm();
    if (id) {
      try {
        await loadDetail(id);
      } catch {
        ElMessage.error(t('common.unknownError'));
      }
    } else {
      await searchEmployees('');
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
    if (isEdit.value && props.userId) {
      await userApi.update(props.userId, {
        displayName: form.displayName,
        employeeId: form.employeeId || null,
        status: form.status,
      });
      ElMessage.success(t('user.updated', { name: form.displayName }));
    } else {
      await userApi.create(
        {
          username: form.username,
          displayName: form.displayName,
          employeeId: form.employeeId || undefined,
          roleIds: form.roleIds.length ? form.roleIds : undefined,
          status: form.status,
        },
        form.pwd,
      );
      ElMessage.success(t('user.created', { name: form.displayName }));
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