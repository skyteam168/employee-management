<script setup lang="ts">
/**
 * 员工技能评定与证书抽屉（M1-06）。
 * 技能按「员工 + 技能」保存，后端返回该员工最新清单，前端整表替换；
 * 证书到期状态与剩余天数由后端统一判定（rule.md §6：日期口径只在服务端算）。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { FormInstance, FormRules } from 'element-plus';
import type { CertificateItem, EmployeeSkillItem, SkillItem } from '@em/shared';
import { employeeSkillApi, type CertificatePayload } from '@/api/employeeSkill';
import { skillApi } from '@/api/skill';
import { useAppStore, useAuthStore } from '@/stores';

interface EmployeeBrief {
  id: string;
  employeeNo: string;
  nameZh?: string | null;
  nameVi: string;
  nameEn?: string | null;
}

const props = defineProps<{ modelValue: boolean; employee: EmployeeBrief | null }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; changed: [] }>();

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const activeTab = ref<'skills' | 'certificates'>('skills');
const loading = reactive({ skills: false, certificates: false });
const skills = ref<EmployeeSkillItem[]>([]);
const certificates = ref<CertificateItem[]>([]);
const skillOptions = ref<SkillItem[]>([]);

const canUpdateSkill = computed(() => authStore.hasPermission('employee:skill:update'));
const canUpdateCert = computed(() => authStore.hasPermission('employee:certificate:update'));

const pickName = (zh?: string | null, vi?: string | null, en?: string | null): string => {
  if (appStore.locale === 'vi-VN') return vi || zh || en || '';
  if (appStore.locale === 'en-US') return en || zh || vi || '';
  return zh || vi || en || '';
};

const employeeTitle = computed(() => {
  const e = props.employee;
  if (!e) return '';
  return `${e.employeeNo} ${pickName(e.nameZh, e.nameVi, e.nameEn)}`;
});

const statusTagType = (status: CertificateItem['status']): 'danger' | 'warning' | 'success' | 'info' => {
  if (status === 'EXPIRED') return 'danger';
  if (status === 'EXPIRING') return 'warning';
  if (status === 'VALID') return 'success';
  return 'info';
};

const daysLeftLabel = (row: { status: CertificateItem['status']; daysLeft?: number | null }): string => {
  if (row.status === 'PERMANENT' || row.daysLeft === null || row.daysLeft === undefined) {
    return t('empSkill.noExpire');
  }
  return row.daysLeft < 0
    ? t('empSkill.days.expired', { days: Math.abs(row.daysLeft) })
    : t('empSkill.days.left', { days: row.daysLeft });
};

async function loadSkills(): Promise<void> {
  if (!props.employee) return;
  loading.skills = true;
  try {
    skills.value = await employeeSkillApi.listSkills(props.employee.id);
  } finally {
    loading.skills = false;
  }
}

async function loadCertificates(): Promise<void> {
  if (!props.employee) return;
  loading.certificates = true;
  try {
    certificates.value = await employeeSkillApi.listCertificates(props.employee.id);
  } finally {
    loading.certificates = false;
  }
}

async function loadSkillOptions(): Promise<void> {
  if (skillOptions.value.length > 0) return;
  skillOptions.value = await skillApi.list({ status: 1 });
}

watch(
  () => [props.modelValue, props.employee?.id] as const,
  ([open]) => {
    if (!open) return;
    activeTab.value = 'skills';
    void loadSkills();
    void loadCertificates();
    void loadSkillOptions();
  },
  { immediate: true },
);

// ---------------- 技能表单 ----------------

const skillDialog = reactive({ visible: false });
const skillFormRef = ref<FormInstance>();
const skillForm = reactive<{ skillId: string; level: number; assessedAt: string; remark: string }>({
  skillId: '',
  level: 3,
  assessedAt: '',
  remark: '',
});
const skillRules: FormRules = {
  skillId: [{ required: true, message: t('empSkill.form.skill'), trigger: 'change' }],
  level: [{ required: true, message: t('empSkill.form.level'), trigger: 'change' }],
};
const editingSkill = ref<EmployeeSkillItem | null>(null);

function openSkillForm(row?: EmployeeSkillItem): void {
  editingSkill.value = row ?? null;
  skillForm.skillId = row?.skillId ?? '';
  skillForm.level = row?.level ?? 3;
  skillForm.assessedAt = row?.assessedAt ?? '';
  skillForm.remark = row?.remark ?? '';
  skillDialog.visible = true;
}

async function submitSkill(): Promise<void> {
  if (!props.employee) return;
  const valid = await skillFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  skills.value = await employeeSkillApi.saveSkill(props.employee.id, {
    skillId: skillForm.skillId,
    level: skillForm.level,
    assessedAt: skillForm.assessedAt || undefined,
    remark: skillForm.remark || undefined,
  });
  skillDialog.visible = false;
  ElMessage.success(t('empSkill.message.saved'));
  emit('changed');
}

async function removeSkill(row: EmployeeSkillItem): Promise<void> {
  if (!props.employee) return;
  await ElMessageBox.confirm(
    t('empSkill.message.deleteSkillConfirm', { name: pickName(row.skillNameZh, row.skillNameVi) }),
    t('empSkill.action.delete'),
    { type: 'warning' },
  );
  await employeeSkillApi.removeSkill(props.employee.id, row.id);
  await loadSkills();
  ElMessage.success(t('empSkill.message.deleted'));
  emit('changed');
}

// ---------------- 证书表单 ----------------

const certDialog = reactive({ visible: false });
const certFormRef = ref<FormInstance>();
const certForm = reactive<CertificatePayload>({
  certName: '',
  certNo: '',
  issuer: '',
  issueDate: '',
  expireDate: '',
});
const certRules: FormRules = {
  certName: [{ required: true, message: t('empSkill.form.certName'), trigger: 'blur' }],
  expireDate: [{ validator: validateExpireDate, trigger: 'change' }],
};
const editingCert = ref<CertificateItem | null>(null);

/** M1-08：发证日期晚于到期日期时本地拦截，不再等后端 400「参数校验失败」 */
function validateExpireDate(
  _rule: unknown,
  value: string,
  callback: (error?: Error) => void,
): void {
  if (!value || !certForm.issueDate) {
    callback();
    return;
  }
  // YYYY-MM-DD 字典序即时间序
  callback(value < certForm.issueDate ? new Error(t('empSkill.form.expireBeforeIssue')) : undefined);
}

/** 改发证日期后重算到期日期的校验，否则先填到期、再改发证的顺序可以绕过 */
function onIssueDateChange(): void {
  if (certForm.expireDate) void certFormRef.value?.validateField('expireDate').catch(() => undefined);
}

function openCertForm(row?: CertificateItem): void {
  editingCert.value = row ?? null;
  certForm.certName = row?.certName ?? '';
  certForm.certNo = row?.certNo ?? '';
  certForm.issuer = row?.issuer ?? '';
  certForm.issueDate = row?.issueDate ?? '';
  certForm.expireDate = row?.expireDate ?? '';
  certDialog.visible = true;
}

async function submitCert(): Promise<void> {
  if (!props.employee) return;
  const valid = await certFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  const payload: CertificatePayload = {
    certName: certForm.certName,
    certNo: certForm.certNo || undefined,
    issuer: certForm.issuer || undefined,
    issueDate: certForm.issueDate || undefined,
    expireDate: certForm.expireDate || undefined,
  };
  certificates.value = editingCert.value
    ? await employeeSkillApi.updateCertificate(props.employee.id, editingCert.value.id, payload)
    : await employeeSkillApi.createCertificate(props.employee.id, payload);
  certDialog.visible = false;
  ElMessage.success(t('empSkill.message.saved'));
  emit('changed');
}

async function removeCert(row: CertificateItem): Promise<void> {
  if (!props.employee) return;
  await ElMessageBox.confirm(t('empSkill.message.deleteCertConfirm', { name: row.certName }), t('empSkill.action.delete'), {
    type: 'warning',
  });
  await employeeSkillApi.removeCertificate(props.employee.id, row.id);
  await loadCertificates();
  ElMessage.success(t('empSkill.message.deleted'));
  emit('changed');
}
</script>

<template>
  <el-drawer v-model="visible" :title="`${t('empSkill.title')} · ${employeeTitle}`" size="62%">
    <el-tabs v-model="activeTab">
      <el-tab-pane :label="t('empSkill.tabs.skills')" name="skills">
        <div class="action-bar">
          <el-button v-if="canUpdateSkill" type="primary" @click="openSkillForm()">
            {{ t('empSkill.action.add') }}
          </el-button>
          <el-button @click="loadSkills">{{ t('empSkill.action.refresh') }}</el-button>
        </div>
        <el-table v-loading="loading.skills" :data="skills" border>
          <el-table-column prop="skillCode" :label="t('empSkill.column.code')" width="110" />
          <el-table-column :label="t('empSkill.column.name')" min-width="150">
            <template #default="{ row }">{{ pickName(row.skillNameZh, row.skillNameVi) }}</template>
          </el-table-column>
          <el-table-column :label="t('empSkill.column.level')" width="110" align="center">
            <template #default="{ row }"><el-tag effect="dark">L{{ row.level }}</el-tag></template>
          </el-table-column>
          <el-table-column :label="t('empSkill.column.required')" width="110" align="center">
            <template #default="{ row }">
              {{ row.requiredLevel ? `L${row.requiredLevel}` : t('empSkill.noRequirement') }}
            </template>
          </el-table-column>
          <el-table-column :label="t('empSkill.column.gap')" width="100" align="center">
            <template #default="{ row }">
              <el-tag v-if="row.gap" type="danger">{{ t('empSkill.column.gap') }}</el-tag>
              <span v-else>—</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('empSkill.column.levelDesc')" min-width="220" show-overflow-tooltip>
            <template #default="{ row }">{{ pickName(row.levelDescZh, row.levelDescVi) || '—' }}</template>
          </el-table-column>
          <el-table-column prop="assessedAt" :label="t('empSkill.column.assessedAt')" width="120" />
          <el-table-column prop="assessedByName" :label="t('empSkill.column.assessedBy')" width="120" />
          <el-table-column v-if="canUpdateSkill" :label="t('empSkill.column.actions')" width="140" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openSkillForm(row)">{{ t('empSkill.action.edit') }}</el-button>
              <el-button link type="danger" @click="removeSkill(row)">{{ t('empSkill.action.delete') }}</el-button>
            </template>
          </el-table-column>
          <template #empty>{{ t('empSkill.message.emptySkill') }}</template>
        </el-table>
      </el-tab-pane>

      <el-tab-pane :label="t('empSkill.tabs.certificates')" name="certificates">
        <div class="action-bar">
          <el-button v-if="canUpdateCert" type="primary" @click="openCertForm()">
            {{ t('empSkill.action.add') }}
          </el-button>
          <el-button @click="loadCertificates">{{ t('empSkill.action.refresh') }}</el-button>
        </div>
        <el-table v-loading="loading.certificates" :data="certificates" border>
          <el-table-column prop="certName" :label="t('empSkill.column.certName')" min-width="180" />
          <el-table-column prop="certNo" :label="t('empSkill.column.certNo')" width="150" />
          <el-table-column prop="issuer" :label="t('empSkill.column.issuer')" min-width="150" />
          <el-table-column prop="issueDate" :label="t('empSkill.column.issueDate')" width="120" />
          <el-table-column prop="expireDate" :label="t('empSkill.column.expireDate')" width="120" />
          <el-table-column :label="t('empSkill.column.daysLeft')" width="130">
            <template #default="{ row }">{{ daysLeftLabel(row) }}</template>
          </el-table-column>
          <el-table-column :label="t('empSkill.column.status')" width="110" align="center">
            <template #default="{ row }">
              <el-tag :type="statusTagType(row.status)">{{ t(`empSkill.status.${row.status}`) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column v-if="canUpdateCert" :label="t('empSkill.column.actions')" width="140" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openCertForm(row)">{{ t('empSkill.action.edit') }}</el-button>
              <el-button link type="danger" @click="removeCert(row)">{{ t('empSkill.action.delete') }}</el-button>
            </template>
          </el-table-column>
          <template #empty>{{ t('empSkill.message.emptyCert') }}</template>
        </el-table>
      </el-tab-pane>
    </el-tabs>
  </el-drawer>

  <el-dialog v-model="skillDialog.visible" :title="t('empSkill.form.skillTitle')" width="520px">
    <el-form ref="skillFormRef" :model="skillForm" :rules="skillRules" label-width="110px" @submit.prevent>
      <el-form-item :label="t('empSkill.form.skill')" prop="skillId">
        <el-select v-model="skillForm.skillId" filterable :disabled="!!editingSkill" style="width: 100%">
          <el-option
            v-for="option in skillOptions"
            :key="option.id"
            :value="option.id"
            :label="`${option.code} ${pickName(option.nameZh, option.nameVi, option.nameEn)}`"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('empSkill.form.level')" prop="level">
        <el-select v-model="skillForm.level" style="width: 100%">
          <el-option v-for="level in 5" :key="level" :value="level" :label="`L${level}`" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('empSkill.form.assessedAt')">
        <el-date-picker
          v-model="skillForm.assessedAt"
          type="date"
          value-format="YYYY-MM-DD"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item :label="t('empSkill.form.remark')">
        <el-input v-model="skillForm.remark" maxlength="255" show-word-limit />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="skillDialog.visible = false">{{ t('empSkill.action.cancel') }}</el-button>
      <el-button type="primary" @click="submitSkill">{{ t('empSkill.action.save') }}</el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="certDialog.visible"
    :title="editingCert ? t('empSkill.form.certEditTitle') : t('empSkill.form.certTitle')"
    width="560px"
  >
    <el-form ref="certFormRef" :model="certForm" :rules="certRules" label-width="110px" @submit.prevent>
      <el-form-item :label="t('empSkill.form.certName')" prop="certName">
        <el-input v-model="certForm.certName" maxlength="160" />
      </el-form-item>
      <el-form-item :label="t('empSkill.form.certNo')">
        <el-input v-model="certForm.certNo" maxlength="80" />
      </el-form-item>
      <el-form-item :label="t('empSkill.form.issuer')">
        <el-input v-model="certForm.issuer" maxlength="160" />
      </el-form-item>
      <el-form-item :label="t('empSkill.form.issueDate')">
        <el-date-picker
          v-model="certForm.issueDate"
          type="date"
          value-format="YYYY-MM-DD"
          style="width: 100%"
          @change="onIssueDateChange"
        />
      </el-form-item>
      <el-form-item :label="t('empSkill.form.expireDate')" prop="expireDate">
        <el-date-picker v-model="certForm.expireDate" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
        <div class="form-hint">{{ t('empSkill.form.expireHint') }}</div>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="certDialog.visible = false">{{ t('empSkill.action.cancel') }}</el-button>
      <el-button type="primary" @click="submitCert">{{ t('empSkill.action.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.action-bar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.form-hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
</style>