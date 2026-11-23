<script setup lang="ts">
/**
 * 员工子档案抽屉（M1-01）
 * - 四个页签：教育经历 / 合同 / 厂内调动 / 紧急联系人
 * - 数据范围与主档一致：后端按 employee:profile:read 放行，越权 403 由拦截器提示
 * - 写操作需要 employee:profile:update，无权限时按钮不渲染
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Plus } from '@element-plus/icons-vue';
import type {
  ContractStatus,
  DeptOption,
  EmployeeContractItem,
  EmployeeDetail,
  EmployeeEducationItem,
  EmployeeEmergencyItem,
  EmployeeTransferItem,
} from '@em/shared';
import employeeProfileApi, { type ProfileKind } from '@/api/employeeProfile';
import { useAuthStore } from '@/stores';

const props = defineProps<{
  modelValue: boolean;
  employee: EmployeeDetail | null;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: boolean]; changed: [] }>();

const { t } = useI18n();
const authStore = useAuthStore();

const canWrite = computed(() => authStore.hasPermission('employee:profile:update'));

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const title = computed(() =>
  props.employee ? `${t('employee.profile.title')} · ${props.employee.nameVi}（${props.employee.employeeNo}）` : t('employee.profile.title'),
);

const activeTab = ref<ProfileKind>('educations');
const loading = reactive<Record<ProfileKind, boolean>>({
  educations: false,
  contracts: false,
  transfers: false,
  emergencies: false,
});
const loaded = reactive<Record<ProfileKind, boolean>>({
  educations: false,
  contracts: false,
  transfers: false,
  emergencies: false,
});

const educations = ref<EmployeeEducationItem[]>([]);
const contracts = ref<EmployeeContractItem[]>([]);
const transfers = ref<EmployeeTransferItem[]>([]);
const emergencies = ref<EmployeeEmergencyItem[]>([]);
const deptOptions = ref<DeptOption[]>([]);

const contractStatusMap: Record<ContractStatus, string> = {
  ACTIVE: t('employee.profile.contract.statusMap.ACTIVE'),
  EXPIRED: t('employee.profile.contract.statusMap.EXPIRED'),
  TERMINATED: t('employee.profile.contract.statusMap.TERMINATED'),
};

// ===== 表单 =====
const formVisible = ref(false);
const formKind = ref<ProfileKind>('educations');
const editingId = ref<string | null>(null);
const saving = ref(false);

const form = reactive({
  school: '',
  major: '',
  degree: '',
  startDate: '',
  endDate: '',
  graduated: true,
  remark: '',
  contractNo: '',
  contractType: '',
  signDate: '',
  status: 'ACTIVE' as ContractStatus,
  fromDeptId: '',
  toDeptId: '',
  transferDate: '',
  reason: '',
  contactName: '',
  relation: '',
  phone: '',
  address: '',
});

function resetForm(): void {
  Object.assign(form, {
    school: '',
    major: '',
    degree: '',
    startDate: '',
    endDate: '',
    graduated: true,
    remark: '',
    contractNo: '',
    contractType: '',
    signDate: '',
    status: 'ACTIVE',
    fromDeptId: props.employee?.deptId ?? '',
    toDeptId: '',
    transferDate: '',
    reason: '',
    contactName: '',
    relation: '',
    phone: '',
    address: '',
  });
}

const formTitle = computed(() =>
  `${t(`employee.profile.tabs.${formKind.value}`)} · ${editingId.value ? t('employee.profile.edit') : t('employee.profile.add')}`,
);

function openForm(kind: ProfileKind, row?: Record<string, unknown>): void {
  formKind.value = kind;
  editingId.value = (row?.id as string) ?? null;
  resetForm();
  if (row) {
    Object.keys(form).forEach((key) => {
      if (key in row && row[key] !== null && row[key] !== undefined) {
        (form as Record<string, unknown>)[key] = row[key];
      }
    });
  }
  formVisible.value = true;
}

// ===== 加载 =====
async function load(kind: ProfileKind): Promise<void> {
  if (!props.employee) return;
  loading[kind] = true;
  try {
    if (kind === 'educations') educations.value = await employeeProfileApi.listEducations(props.employee.id);
    if (kind === 'contracts') contracts.value = await employeeProfileApi.listContracts(props.employee.id);
    if (kind === 'transfers') transfers.value = await employeeProfileApi.listTransfers(props.employee.id);
    if (kind === 'emergencies') emergencies.value = await employeeProfileApi.listEmergencies(props.employee.id);
    loaded[kind] = true;
  } catch {
    ElMessage.error(t('employee.profile.loadFailed'));
  } finally {
    loading[kind] = false;
  }
}

async function ensureDepts(): Promise<void> {
  if (deptOptions.value.length > 0) return;
  try {
    deptOptions.value = await employeeProfileApi.transferDepts();
  } catch {
    deptOptions.value = [];
  }
}

watch(activeTab, (kind) => {
  if (!loaded[kind]) void load(kind);
  if (kind === 'transfers') void ensureDepts();
});

watch(
  () => props.modelValue,
  (open) => {
    if (!open || !props.employee) return;
    activeTab.value = 'educations';
    (Object.keys(loaded) as ProfileKind[]).forEach((kind) => {
      loaded[kind] = false;
    });
    void load('educations');
  },
);

// ===== 保存 / 删除 =====
async function submit(): Promise<void> {
  if (!props.employee) return;
  const id = props.employee.id;
  saving.value = true;
  try {
    if (formKind.value === 'educations') {
      const payload = {
        school: form.school,
        major: form.major || undefined,
        degree: form.degree || undefined,
        startDate: form.startDate || undefined,
        endDate: form.endDate || undefined,
        graduated: form.graduated,
        remark: form.remark || undefined,
      };
      if (editingId.value) await employeeProfileApi.updateEducation(id, editingId.value, payload);
      else await employeeProfileApi.createEducation(id, payload);
    } else if (formKind.value === 'contracts') {
      const payload = {
        contractNo: form.contractNo,
        contractType: form.contractType,
        startDate: form.startDate,
        endDate: form.endDate || undefined,
        signDate: form.signDate || undefined,
        status: form.status,
        remark: form.remark || undefined,
      };
      if (editingId.value) await employeeProfileApi.updateContract(id, editingId.value, payload);
      else await employeeProfileApi.createContract(id, payload);
    } else if (formKind.value === 'transfers') {
      const payload = {
        fromDeptId: form.fromDeptId || undefined,
        toDeptId: form.toDeptId,
        transferDate: form.transferDate,
        reason: form.reason || undefined,
        remark: form.remark || undefined,
      };
      if (editingId.value) await employeeProfileApi.updateTransfer(id, editingId.value, payload);
      else await employeeProfileApi.createTransfer(id, payload);
    } else {
      const payload = {
        contactName: form.contactName,
        relation: form.relation || undefined,
        phone: form.phone || undefined,
        address: form.address || undefined,
      };
      if (editingId.value) await employeeProfileApi.updateEmergency(id, editingId.value, payload);
      else await employeeProfileApi.createEmergency(id, payload);
    }
    ElMessage.success(t('employee.profile.saved'));
    formVisible.value = false;
    await load(formKind.value);
    if (formKind.value === 'transfers') emit('changed');
  } catch {
    // 拦截器已提示具体原因（400 校验 / 403 越权 / 404 不存在）
  } finally {
    saving.value = false;
  }
}

async function removeRow(kind: ProfileKind, row: { id: string }): Promise<void> {
  if (!props.employee) return;
  try {
    await ElMessageBox.confirm(t('employee.profile.deleteConfirm'), t('employee.profile.deleteTitle'), {
      type: 'warning',
    });
  } catch {
    return;
  }
  const id = props.employee.id;
  try {
    if (kind === 'educations') await employeeProfileApi.removeEducation(id, row.id);
    if (kind === 'contracts') await employeeProfileApi.removeContract(id, row.id);
    if (kind === 'transfers') await employeeProfileApi.removeTransfer(id, row.id);
    if (kind === 'emergencies') await employeeProfileApi.removeEmergency(id, row.id);
    ElMessage.success(t('employee.profile.deleted'));
    await load(kind);
  } catch {
    /* 同上 */
  }
}

defineExpose({ reload: (kind: ProfileKind) => load(kind) });
</script>

<template>
  <el-drawer v-model="visible" :title="title" size="62%" destroy-on-close>
    <p class="drawer-subtitle">{{ t('employee.profile.subtitle') }}</p>

    <el-tabs v-model="activeTab">
      <!-- 教育经历 -->
      <el-tab-pane :label="t('employee.profile.tabs.educations')" name="educations">
        <div class="tab-toolbar">
          <el-button v-if="canWrite" type="primary" :icon="Plus" @click="openForm('educations')">
            {{ t('employee.profile.add') }}
          </el-button>
        </div>
        <el-table v-loading="loading.educations" :data="educations" size="small" :empty-text="t('employee.profile.empty')">
          <el-table-column prop="school" :label="t('employee.profile.education.school')" min-width="180" />
          <el-table-column prop="major" :label="t('employee.profile.education.major')" width="130" />
          <el-table-column prop="degree" :label="t('employee.profile.education.degree')" width="100" />
          <el-table-column prop="startDate" :label="t('employee.profile.education.startDate')" width="120" />
          <el-table-column prop="endDate" :label="t('employee.profile.education.endDate')" width="120" />
          <el-table-column :label="t('employee.profile.education.graduated')" width="100">
            <template #default="{ row }">
              {{ row.graduated ? t('employee.profile.education.graduatedYes') : t('employee.profile.education.graduatedNo') }}
            </template>
          </el-table-column>
          <el-table-column v-if="canWrite" :label="t('employee.profile.edit')" width="130" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openForm('educations', row)">{{ t('employee.profile.edit') }}</el-button>
              <el-button link type="danger" @click="removeRow('educations', row)">{{ t('employee.profile.del') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 合同 -->
      <el-tab-pane :label="t('employee.profile.tabs.contracts')" name="contracts">
        <div class="tab-toolbar">
          <el-button v-if="canWrite" type="primary" :icon="Plus" @click="openForm('contracts')">
            {{ t('employee.profile.add') }}
          </el-button>
        </div>
        <el-table v-loading="loading.contracts" :data="contracts" size="small" :empty-text="t('employee.profile.empty')">
          <el-table-column prop="contractNo" :label="t('employee.profile.contract.contractNo')" width="160" />
          <el-table-column prop="contractType" :label="t('employee.profile.contract.contractType')" width="130" />
          <el-table-column prop="startDate" :label="t('employee.profile.contract.startDate')" width="120" />
          <el-table-column prop="endDate" :label="t('employee.profile.contract.endDate')" width="120" />
          <el-table-column prop="signDate" :label="t('employee.profile.contract.signDate')" width="120" />
          <el-table-column :label="t('employee.profile.contract.status')" width="100">
            <template #default="{ row }">
              <el-tag :type="row.status === 'ACTIVE' ? 'success' : row.status === 'EXPIRED' ? 'info' : 'danger'" size="small">
                {{ contractStatusMap[row.status as ContractStatus] ?? row.status }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column v-if="canWrite" :label="t('employee.profile.edit')" width="130" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openForm('contracts', row)">{{ t('employee.profile.edit') }}</el-button>
              <el-button link type="danger" @click="removeRow('contracts', row)">{{ t('employee.profile.del') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 厂内调动 -->
      <el-tab-pane :label="t('employee.profile.tabs.transfers')" name="transfers">
        <div class="tab-toolbar">
          <el-button v-if="canWrite" type="primary" :icon="Plus" @click="openForm('transfers')">
            {{ t('employee.profile.add') }}
          </el-button>
        </div>
        <el-alert :title="t('employee.profile.transfer.syncTip')" type="info" :closable="false" show-icon class="tab-tip" />
        <el-table v-loading="loading.transfers" :data="transfers" size="small" :empty-text="t('employee.profile.empty')">
          <el-table-column prop="transferDate" :label="t('employee.profile.transfer.transferDate')" width="130" />
          <el-table-column :label="t('employee.profile.transfer.fromDept')" min-width="140">
            <template #default="{ row }">{{ row.fromDeptName ?? '—' }}</template>
          </el-table-column>
          <el-table-column :label="t('employee.profile.transfer.toDept')" min-width="140">
            <template #default="{ row }">{{ row.toDeptName ?? '—' }}</template>
          </el-table-column>
          <el-table-column prop="reason" :label="t('employee.profile.transfer.reason')" min-width="160" />
          <el-table-column v-if="canWrite" :label="t('employee.profile.edit')" width="130" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openForm('transfers', row)">{{ t('employee.profile.edit') }}</el-button>
              <el-button link type="danger" @click="removeRow('transfers', row)">{{ t('employee.profile.del') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 紧急联系人 -->
      <el-tab-pane :label="t('employee.profile.tabs.emergencies')" name="emergencies">
        <div class="tab-toolbar">
          <el-button v-if="canWrite" type="primary" :icon="Plus" @click="openForm('emergencies')">
            {{ t('employee.profile.add') }}
          </el-button>
        </div>
        <el-table v-loading="loading.emergencies" :data="emergencies" size="small" :empty-text="t('employee.profile.empty')">
          <el-table-column prop="contactName" :label="t('employee.profile.emergency.contactName')" min-width="150" />
          <el-table-column prop="relation" :label="t('employee.profile.emergency.relation')" width="100" />
          <el-table-column prop="phone" :label="t('employee.profile.emergency.phone')" width="140" />
          <el-table-column prop="address" :label="t('employee.profile.emergency.address')" min-width="200" />
          <el-table-column v-if="canWrite" :label="t('employee.profile.edit')" width="130" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openForm('emergencies', row)">{{ t('employee.profile.edit') }}</el-button>
              <el-button link type="danger" @click="removeRow('emergencies', row)">{{ t('employee.profile.del') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <!-- 新增/编辑弹窗 -->
    <el-dialog v-model="formVisible" :title="formTitle" width="560px" append-to-body>
      <el-form :model="form" label-width="110px" @submit.prevent>
        <template v-if="formKind === 'educations'">
          <el-form-item :label="t('employee.profile.education.school')" required>
            <el-input v-model="form.school" maxlength="160" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.education.major')">
            <el-input v-model="form.major" maxlength="120" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.education.degree')">
            <el-input v-model="form.degree" maxlength="60" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.education.startDate')">
            <el-date-picker v-model="form.startDate" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.education.endDate')">
            <el-date-picker v-model="form.endDate" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.education.graduated')">
            <el-switch v-model="form.graduated" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.education.remark')">
            <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="255" />
          </el-form-item>
        </template>

        <template v-else-if="formKind === 'contracts'">
          <el-form-item :label="t('employee.profile.contract.contractNo')" required>
            <el-input v-model="form.contractNo" maxlength="60" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.contract.contractType')" required>
            <el-input v-model="form.contractType" maxlength="40" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.contract.startDate')" required>
            <el-date-picker v-model="form.startDate" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.contract.endDate')">
            <el-date-picker v-model="form.endDate" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.contract.signDate')">
            <el-date-picker v-model="form.signDate" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.contract.status')">
            <el-select v-model="form.status" style="width: 100%">
              <el-option :label="t('employee.profile.contract.statusMap.ACTIVE')" value="ACTIVE" />
              <el-option :label="t('employee.profile.contract.statusMap.EXPIRED')" value="EXPIRED" />
              <el-option :label="t('employee.profile.contract.statusMap.TERMINATED')" value="TERMINATED" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('employee.profile.contract.remark')">
            <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="255" />
          </el-form-item>
        </template>

        <template v-else-if="formKind === 'transfers'">
          <el-form-item :label="t('employee.profile.transfer.fromDept')">
            <el-select v-model="form.fromDeptId" filterable clearable :placeholder="t('employee.profile.transfer.deptPlaceholder')" style="width: 100%">
              <el-option v-for="dept in deptOptions" :key="dept.id" :label="dept.nameZh" :value="dept.id" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('employee.profile.transfer.toDept')" required>
            <el-select v-model="form.toDeptId" filterable :placeholder="t('employee.profile.transfer.deptPlaceholder')" style="width: 100%">
              <el-option v-for="dept in deptOptions" :key="dept.id" :label="dept.nameZh" :value="dept.id" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('employee.profile.transfer.transferDate')" required>
            <el-date-picker v-model="form.transferDate" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.transfer.reason')">
            <el-input v-model="form.reason" maxlength="255" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.transfer.remark')">
            <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="255" />
          </el-form-item>
        </template>

        <template v-else>
          <el-form-item :label="t('employee.profile.emergency.contactName')" required>
            <el-input v-model="form.contactName" maxlength="120" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.emergency.relation')">
            <el-input v-model="form.relation" maxlength="40" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.emergency.phone')">
            <el-input v-model="form.phone" maxlength="30" />
          </el-form-item>
          <el-form-item :label="t('employee.profile.emergency.address')">
            <el-input v-model="form.address" type="textarea" :rows="2" maxlength="255" />
          </el-form-item>
        </template>
      </el-form>
      <template #footer>
        <el-button @click="formVisible = false">{{ t('employee.profile.cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="submit">{{ t('employee.profile.save') }}</el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<style scoped>
.drawer-subtitle {
  margin: -4px 0 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.tab-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 10px;
}
.tab-tip {
  margin-bottom: 10px;
}
</style>