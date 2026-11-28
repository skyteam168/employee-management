<template>
  <el-dialog
    :model-value="modelValue"
    :title="title"
    width="960px"
    top="6vh"
    destroy-on-close
    :close-on-click-modal="false"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <div v-loading="loading" class="emp-form">
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        :disabled="readonly"
        label-width="110px"
        scroll-to-error
      >
        <el-divider content-position="left">{{ t('employee.section.basic') }}</el-divider>
        <el-row :gutter="16">
          <el-col :span="8">
            <el-form-item :label="t('employee.field.employeeNo')" prop="employeeNo">
              <el-input v-model="form.employeeNo" :placeholder="t('employee.placeholder.employeeNo')" maxlength="40" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.nameVi')" prop="nameVi">
              <el-input v-model="form.nameVi" :placeholder="t('employee.placeholder.nameVi')" maxlength="160" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.nameZh')" prop="nameZh">
              <el-input v-model="form.nameZh" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.nameEn')" prop="nameEn">
              <el-input v-model="form.nameEn" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.gender')" prop="gender">
              <el-select v-model="form.gender" class="w-full">
                <el-option :label="t('employee.gender.MALE')" value="MALE" />
                <el-option :label="t('employee.gender.FEMALE')" value="FEMALE" />
                <el-option :label="t('employee.gender.UNKNOWN')" value="UNKNOWN" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.birthDate')" prop="birthDate">
              <el-date-picker
                v-model="form.birthDate"
                type="date"
                value-format="YYYY-MM-DD"
                class="w-full"
                :placeholder="t('employee.placeholder.date')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.nationality')" prop="nationality">
              <el-select
                v-model="form.nationality"
                class="w-full"
                filterable
                clearable
                :placeholder="t('employee.placeholder.select')"
              >
                <el-option v-for="opt in nationalityOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.maritalStatus')" prop="maritalStatus">
              <el-select
                v-model="form.maritalStatus"
                class="w-full"
                filterable
                clearable
                :placeholder="t('employee.placeholder.select')"
              >
                <el-option v-for="opt in maritalOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-divider content-position="left">{{ t('employee.section.identity') }}</el-divider>
        <el-row :gutter="16">
          <el-col :span="8">
            <el-form-item :label="t('employee.field.idCardNo')" prop="idCardNo">
              <el-input
                v-model="form.idCardNo"
                maxlength="40"
                :disabled="readonly || !canEditIdCard"
                :placeholder="idCardPlaceholder"
              />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.idIssueDate')" prop="idIssueDate">
              <el-date-picker
                v-model="form.idIssueDate"
                type="date"
                value-format="YYYY-MM-DD"
                class="w-full"
                :placeholder="t('employee.placeholder.date')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.idIssuePlace')" prop="idIssuePlace">
              <el-input v-model="form.idIssuePlace" maxlength="200" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-divider content-position="left">{{ t('employee.section.org') }}</el-divider>
        <el-row :gutter="16">
          <el-col :span="8">
            <el-form-item :label="t('employee.field.dept')" prop="deptId">
              <el-tree-select
                v-model="form.deptId"
                :data="deptTree"
                :props="treeProps"
                node-key="id"
                check-strictly
                filterable
                class="w-full"
                :placeholder="t('employee.placeholder.dept')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.positionName')" prop="positionName">
              <el-input v-model="form.positionName" maxlength="60" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.employeeType')" prop="employeeType">
              <el-select v-model="form.employeeType" class="w-full">
                <el-option :label="t('employee.type.STAFF')" value="STAFF" />
                <el-option :label="t('employee.type.CADRE')" value="CADRE" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.employmentStatus')" prop="employmentStatus">
              <el-select v-model="form.employmentStatus" class="w-full">
                <el-option
                  v-for="item in statusOptions"
                  :key="item"
                  :label="t(`employee.status.${item}`)"
                  :value="item"
                />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.hireDate')" prop="hireDate">
              <el-date-picker
                v-model="form.hireDate"
                type="date"
                value-format="YYYY-MM-DD"
                class="w-full"
                :placeholder="t('employee.placeholder.date')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.leaveDate')" prop="leaveDate">
              <el-date-picker
                v-model="form.leaveDate"
                type="date"
                value-format="YYYY-MM-DD"
                class="w-full"
                :placeholder="t('employee.placeholder.date')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.currentTask')" prop="currentTask">
              <el-input v-model="form.currentTask" maxlength="255" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.currentStation')" prop="currentStation">
              <el-input v-model="form.currentStation" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.currentShift')" prop="currentShift">
              <el-select
                v-model="form.currentShift"
                class="w-full"
                filterable
                clearable
                :placeholder="t('employee.placeholder.select')"
              >
                <el-option v-for="opt in shiftOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col v-if="form.employmentStatus === 'RESIGNED'" :span="8">
            <el-form-item :label="t('employee.field.resignReason')" prop="resignReason">
              <el-input v-model="form.resignReason" maxlength="255" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-divider content-position="left">{{ t('employee.section.contact') }}</el-divider>
        <el-row :gutter="16">
          <el-col :span="8">
            <el-form-item :label="t('employee.field.mobile')" prop="mobile">
              <el-input v-model="form.mobile" maxlength="30" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.phone')" prop="phone">
              <el-input v-model="form.phone" maxlength="30" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.email')" prop="email">
              <el-input v-model="form.email" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('employee.field.homeAddress')" prop="homeAddress">
              <el-input v-model="form.homeAddress" maxlength="255" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('employee.field.permanentAddress')" prop="permanentAddress">
              <el-input v-model="form.permanentAddress" maxlength="255" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-divider content-position="left">{{ t('employee.section.other') }}</el-divider>
        <el-row :gutter="16">
          <el-col :span="24">
            <el-form-item :label="t('employee.field.photo')">
              <EmployeePhotoUpload
                v-model="form.photoFileId"
                :employee-id="employeeId ?? null"
                :readonly="readonly"
                :fallback="form.nameVi || form.nameZh || '?'"
              />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item :label="t('employee.field.hobbies')" prop="hobbies">
              <el-input v-model="form.hobbies" maxlength="255" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('employee.field.habits')" prop="habits">
              <el-input v-model="form.habits" maxlength="255" />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('employee.field.note')" prop="note">
              <el-input v-model="form.note" type="textarea" :rows="2" maxlength="500" show-word-limit />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">{{ readonly ? t('common.close') : t('common.cancel') }}</el-button>
      <el-button v-if="!readonly" type="primary" :loading="saving" @click="submit">{{ t('common.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
/**
 * 员工新增/编辑/查看弹窗（rule.md §7.3：新建与编辑复用同一表单组件）。
 * 照片字段（M6-27）：`EmployeePhotoUpload` 负责上传与预览，只回抛 photoFileId，落库随表单保存。
 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import type { DeptNode, EmployeeDetail, EmploymentStatus, EmployeeType } from '@em/shared';
import { normalizeDictCode } from '@em/shared';
import employeeApi, { type EmployeePayload } from '@/api/employee';
import deptApi from '@/api/dept';
import { useDictOptions } from '@/composables/useDictOptions';
import EmployeePhotoUpload from './components/EmployeePhotoUpload.vue';
import { useAppStore, useAuthStore } from '@/stores';

const props = defineProps<{
  modelValue: boolean;
  /** 为空 = 新增；有值 = 编辑/查看 */
  employeeId?: string | null;
  mode?: 'create' | 'edit' | 'view';
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean]; saved: [] }>();

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const formRef = ref<FormInstance>();
const loading = ref(false);
const saving = ref(false);
const detail = ref<EmployeeDetail | null>(null);
const deptTree = ref<DeptNode[]>([]);

const statusOptions: EmploymentStatus[] = ['PROBATION', 'ACTIVE', 'SUSPENDED', 'RESIGNED'];

/** M6-28：国籍 / 婚姻状况 / 班次走后台字典，值存 code，标签按界面语言渲染 */
const { options: nationalityOptions } = useDictOptions('nationality');
const { options: maritalOptions } = useDictOptions('marital_status');
const { options: shiftOptions } = useDictOptions('shift');

const readonly = computed(() => props.mode === 'view');
const isEdit = computed(() => !!props.employeeId);
const title = computed(() =>
  readonly.value
    ? t('employee.viewTitle')
    : isEdit.value
      ? t('employee.editTitle')
      : t('employee.createTitle'),
);

/** 组织树显示当前界面语言的名称 */
const treeProps = computed(() => ({
  label: appStore.locale.toLowerCase().startsWith('vi') ? 'nameVi' : 'nameZh',
  children: 'children',
}));

const canEditIdCard = computed(() => authStore.hasPermission('employee:sensitive:read'));
const idCardPlaceholder = computed(() =>
  canEditIdCard.value ? t('employee.placeholder.idCard') : t('employee.noSensitive'),
);

function today(): string {
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function blankForm(): EmployeePayload {
  return {
    employeeNo: '',
    nameVi: '',
    nameZh: '',
    nameEn: '',
    gender: 'UNKNOWN',
    birthDate: '',
    nationality: '',
    idCardNo: '',
    idIssueDate: '',
    idIssuePlace: '',
    maritalStatus: '',
    deptId: '',
    positionName: '',
    employeeType: 'STAFF' as EmployeeType,
    employmentStatus: 'ACTIVE' as EmploymentStatus,
    hireDate: today(),
    leaveDate: '',
    resignReason: '',
    currentTask: '',
    currentStation: '',
    currentShift: '',
    phone: '',
    mobile: '',
    email: '',
    homeAddress: '',
    permanentAddress: '',
    hobbies: '',
    habits: '',
    note: '',
    photoFileId: '',
  };
}

const form = ref<EmployeePayload>(blankForm());

const rules = computed<FormRules>(() => ({
  employeeNo: [
    { required: true, message: t('employee.rule.employeeNo'), trigger: 'blur' },
    { pattern: /^[A-Za-z0-9_-]+$/, message: t('employee.rule.employeeNoPattern'), trigger: 'blur' },
  ],
  nameVi: [{ required: true, message: t('employee.rule.nameVi'), trigger: 'blur' }],
  deptId: [{ required: true, message: t('employee.rule.dept'), trigger: 'change' }],
  hireDate: [{ required: true, message: t('employee.rule.hireDate'), trigger: 'change' }],
  email: [{ type: 'email', message: t('employee.rule.email'), trigger: 'blur' }],
}));

async function loadDeptTree(): Promise<void> {
  if (deptTree.value.length > 0) return;
  try {
    deptTree.value = await deptApi.tree();
  } catch {
    // 错误提示已由 http 拦截器统一处理
  }
}

async function loadDetail(id: string): Promise<void> {
  loading.value = true;
  try {
    const data = await employeeApi.detail(id);
    detail.value = data;
    form.value = {
      ...blankForm(),
      ...(Object.fromEntries(
        Object.entries(data).map(([key, value]) => [key, value === null ? '' : value]),
      ) as Partial<EmployeePayload>),
      // 无敏感权限时后端只返回掩码，输入框里保持空，避免把掩码回写
      idCardNo: canEditIdCard.value ? (data.idCardNo ?? '') : '',
      deptId: data.deptId,
      version: data.version,
      // M6-28：历史自由文本（`白班`、`已婚`、`越南`）先规范成字典 code 再回填，认不出的值原样保留
      nationality: normalizeDictCode('nationality', data.nationality) ?? '',
      maritalStatus: normalizeDictCode('marital_status', data.maritalStatus) ?? '',
      currentShift: normalizeDictCode('shift', data.currentShift) ?? '',
    } as EmployeePayload;
  } catch {
    emit('update:modelValue', false);
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.modelValue,
  async (visible) => {
    if (!visible) return;
    detail.value = null;
    form.value = blankForm();
    formRef.value?.clearValidate();
    await loadDeptTree();
    if (props.employeeId) await loadDetail(props.employeeId);
  },
);

/** 空字符串一律不下发，避免把可选字段写成空值 */
function clean(payload: EmployeePayload): EmployeePayload {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value === '' || value === undefined) continue;
    // 照片：null 是「显式清空」，必须下发；空串只是尚未上传
    if (value === null && key !== 'photoFileId') continue;
    if (key === 'idCardNo' && !canEditIdCard.value) continue;
    result[key] = value;
  }
  return result as unknown as EmployeePayload;
}

async function submit(): Promise<void> {
  if (!formRef.value) return;
  const valid = await formRef.value.validate().catch(() => false);
  if (!valid) return;

  saving.value = true;
  try {
    const payload = clean(form.value);
    if (isEdit.value && props.employeeId) {
      await employeeApi.update(props.employeeId, payload);
      ElMessage.success(t('employee.saved'));
    } else {
      const created = await employeeApi.create(payload);
      ElMessage.success(t('employee.created', { no: created.employeeNo }));
      if (created.idCardNo && canEditIdCard.value) {
        ElMessage.info(t('employee.idCardTip'));
      }
    }
    emit('saved');
    emit('update:modelValue', false);
  } catch {
    // 错误提示已由拦截器统一处理，保持弹窗打开便于修改
  } finally {
    saving.value = false;
  }
}

</script>

<style scoped>
.emp-form {
  max-height: 68vh;
  overflow-y: auto;
  padding-right: 8px;
}

.w-full {
  width: 100%;
}

:deep(.el-divider__text) {
  font-size: 13px;
  font-weight: 600;
  color: var(--fk-text-strong, #303133);
}
</style>