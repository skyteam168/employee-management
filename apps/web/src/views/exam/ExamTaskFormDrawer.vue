<!--
  考试下发抽屉（M3-04）
  - 一张表单完成：选已发布试卷 → 写名称 → 定作答时间窗与作答次数上限 → 加下发目标（车间/岗位/指定人，可混用）；
  - 目标可叠加：先指定人、再岗位、最后部门，同一人只保留一次（先到先得），与后端圈人口径一致；
  - 每次目标变化都调 /exam-tasks/preview-participants 试算覆盖人数，让 HR 下发前就知道会考到多少人；
  - 保存草稿或保存并发布；编辑仅限草稿，整体覆盖提交并带 version 做乐观锁。
-->
<template>
  <el-drawer
    :model-value="modelValue"
    :title="isEdit ? t('exam.task.form.editTitle') : t('exam.task.form.createTitle')"
    size="900px"
    destroy-on-close
    @update:model-value="(value: boolean) => emit('update:modelValue', value)"
  >
    <div v-loading="loading" class="task-form">
      <el-form ref="formRef" :model="form" label-width="140px" label-position="top" @submit.prevent>
        <el-row :gutter="12">
          <el-col :span="9">
            <el-form-item
              :label="t('exam.task.form.code')"
              prop="code"
              :rules="[{ required: true, message: t('exam.task.form.code'), trigger: 'blur' }]"
            >
              <el-input v-model="form.code" maxlength="32" placeholder="T-2026-0001" />
            </el-form-item>
          </el-col>
          <el-col :span="15">
            <el-form-item
              :label="t('exam.task.form.paper')"
              prop="paperId"
              :rules="[{ required: true, message: t('exam.task.form.paper'), trigger: 'change' }]"
            >
              <el-select v-model="form.paperId" filterable style="width: 100%" @change="onPaperChange">
                <el-option v-for="paper in papers" :key="paper.id" :label="paperLabel(paper)" :value="paper.id" />
              </el-select>
              <div class="field-hint">{{ t('exam.task.form.paperHint') }}</div>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="12">
          <el-col :span="8">
            <el-form-item
              :label="t('exam.task.form.titleZh')"
              prop="titleZh"
              :rules="[{ required: true, message: t('exam.task.form.titleZh'), trigger: 'blur' }]"
            >
              <el-input v-model="form.titleZh" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item
              :label="t('exam.task.form.titleVi')"
              prop="titleVi"
              :rules="[{ required: true, message: t('exam.task.form.titleVi'), trigger: 'blur' }]"
            >
              <el-input v-model="form.titleVi" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item :label="t('exam.task.form.titleEn')">
              <el-input v-model="form.titleEn" maxlength="120" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="12">
          <el-col :span="14">
            <el-form-item
              :label="t('exam.task.form.window')"
              prop="windowRange"
              :rules="[{ required: true, message: t('exam.task.form.window'), trigger: 'change' }]"
            >
              <el-date-picker
                v-model="form.windowRange"
                type="datetimerange"
                :start-placeholder="t('exam.task.form.window')"
                :end-placeholder="t('exam.task.form.window')"
                style="width: 100%"
              />
              <div class="field-hint">
                <el-button link type="primary" size="small" @click="applyWindowPreset(7)">
                  {{ t('exam.task.form.windowNext7') }}
                </el-button>
                <el-button link type="primary" size="small" @click="applyWindowPreset(30)">
                  {{ t('exam.task.form.windowNext30') }}
                </el-button>
              </div>
            </el-form-item>
          </el-col>
          <el-col :span="10">
            <el-form-item :label="t('exam.task.form.attempts')">
              <el-input-number v-model="form.maxAttempts" :min="1" :max="10" :step="1" />
              <div class="field-hint">{{ t('exam.task.form.retakeHint', { count: form.maxAttempts - 1 }) }}</div>
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item :label="t('exam.task.form.antiCheat')">
          <div class="anti-cheat">
            <el-switch v-model="form.shuffleQuestions" :active-text="t('exam.task.form.shuffleQuestions')" />
            <el-switch v-model="form.shuffleOptions" :active-text="t('exam.task.form.shuffleOptions')" />
          </div>
          <div class="field-hint">{{ t('exam.task.form.antiCheatHint') }}</div>
        </el-form-item>

        <el-form-item :label="t('exam.task.form.remark')">
          <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="255" show-word-limit />
        </el-form-item>

        <el-divider content-position="left">{{ t('exam.task.form.targets') }}</el-divider>

        <div class="target-picker">
          <el-radio-group v-model="targetKind">
            <el-radio-button value="DEPT">{{ t('exam.task.form.targetDept') }}</el-radio-button>
            <el-radio-button value="POSITION">{{ t('exam.task.form.targetPosition') }}</el-radio-button>
            <el-radio-button value="EMPLOYEE">{{ t('exam.task.form.targetEmployee') }}</el-radio-button>
          </el-radio-group>

          <div class="target-picker__editor">
            <template v-if="targetKind === 'DEPT'">
              <el-select
                v-model="pendingDeptIds"
                multiple
                filterable
                collapse-tags
                collapse-tags-tooltip
                :placeholder="t('exam.task.form.pickDept')"
                style="width: 100%"
                @change="onAddDept"
              >
                <el-option v-for="dept in depts" :key="dept.id" :label="deptLabel(dept)" :value="dept.id" />
              </el-select>
              <div class="field-hint">{{ t('exam.task.form.deptHint') }}</div>
            </template>
            <template v-else-if="targetKind === 'POSITION'">
              <el-select
                v-model="pendingPositionIds"
                multiple
                filterable
                collapse-tags
                collapse-tags-tooltip
                :placeholder="t('exam.task.form.pickPosition')"
                style="width: 100%"
                @change="onAddPosition"
              >
                <el-option
                  v-for="position in positions"
                  :key="position.id"
                  :label="`${position.code} ${position.nameZh}`"
                  :value="position.id"
                />
              </el-select>
            </template>
            <template v-else>
              <el-select
                v-model="pendingEmployeeIds"
                multiple
                filterable
                remote
                reserve-keyword
                :remote-method="searchEmployees"
                :loading="employeeLoading"
                collapse-tags
                collapse-tags-tooltip
                :placeholder="t('exam.task.form.pickEmployee')"
                style="width: 100%"
                @change="onAddEmployee"
              >
                <el-option
                  v-for="employee in employeeOptions"
                  :key="employee.id"
                  :label="`${employee.employeeNo} ${employee.displayName}`"
                  :value="employee.id"
                />
              </el-select>
            </template>
          </div>
        </div>

        <div class="target-chips">
          <el-tag
            v-for="(item, index) in form.targets"
            :key="`${item.targetType}-${targetKey(item)}`"
            :type="item.targetType === 'DEPT' ? 'success' : item.targetType === 'POSITION' ? 'warning' : 'info'"
            closable
            class="target-chip"
            @close="removeTarget(index)"
          >
            {{ targetLabel(item) }}
          </el-tag>
          <span v-if="form.targets.length === 0" class="field-hint">{{ t('exam.task.form.emptyTargets') }}</span>
        </div>

        <el-alert
          v-if="preview"
          :type="preview.total > 0 ? 'success' : 'warning'"
          :closable="false"
          show-icon
          class="preview-alert"
        >
          <template #title>
            {{
              preview.total > 0
                ? t('exam.task.form.preview', { count: preview.total })
                : t('exam.task.form.previewEmpty')
            }}
          </template>
          <div v-if="preview.total > 0" class="preview-detail">
            <span>{{ t('exam.task.form.previewDept', { count: preview.bySource.dept }) }}</span>
            <span>{{ t('exam.task.form.previewPosition', { count: preview.bySource.position }) }}</span>
            <span>{{ t('exam.task.form.previewEmployee', { count: preview.bySource.employee }) }}</span>
          </div>
          <div v-if="preview.total > 0" class="preview-detail">
            {{ preview.samples.map((item) => `${item.employeeNo} ${item.displayName}`).join('、') }}
          </div>
        </el-alert>
      </el-form>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">{{ t('exam.task.form.cancel') }}</el-button>
      <el-button :loading="saving" @click="submit(false)">{{ t('exam.task.form.save') }}</el-button>
      <el-button type="primary" :loading="saving" @click="submit(true)">{{ t('exam.task.form.savePublish') }}</el-button>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 下发表单：试卷/名称/时间窗/作答次数 + 目标（部门、岗位、指定人可叠加）。
 * 试算人数只在目标变化时请求一次（400ms 防抖），不做实时轮询。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, type FormInstance } from 'element-plus';
import type { ExamPaperListItem, ExamTaskTargetPreviewResult, ExamTaskTargetType, PositionOption } from '@em/shared';
import { examPaperApi } from '@/api/exam';
import { examTaskApi, type ExamTaskTargetPayload } from '@/api/examTask';
import { deptApi, type DeptItem } from '@/api/dept';
import { skillApi } from '@/api/skill';
import { employeeApi } from '@/api/employee';

const props = defineProps<{ modelValue: boolean; taskId: string | null }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; saved: [string] }>();

const { t } = useI18n();

const formRef = ref<FormInstance>();
const loading = ref(false);
const saving = ref(false);
const papers = ref<ExamPaperListItem[]>([]);
const depts = ref<DeptItem[]>([]);
const positions = ref<PositionOption[]>([]);
const employeeOptions = ref<Array<{ id: string; employeeNo: string; displayName: string }>>([]);
const employeeLoading = ref(false);
const targetKind = ref<ExamTaskTargetType>('DEPT');
const pendingDeptIds = ref<string[]>([]);
const pendingPositionIds = ref<string[]>([]);
const pendingEmployeeIds = ref<string[]>([]);
const preview = ref<ExamTaskTargetPreviewResult | null>(null);
const version = ref(0);

const isEdit = computed(() => Boolean(props.taskId));

const form = reactive({
  code: '',
  paperId: '',
  titleZh: '',
  titleVi: '',
  titleEn: '',
  windowRange: null as [Date, Date] | null,
  maxAttempts: 1,
  shuffleQuestions: true,
  shuffleOptions: true,
  remark: '',
  targets: [] as ExamTaskTargetPayload[],
});

/** 时间窗预设：从今天 0 点起 N 天（含今天），结束当天 23:59 */
function applyWindowPreset(days: number): void {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + days - 1);
  end.setHours(23, 59, 0, 0);
  form.windowRange = [start, end];
  void formRef.value?.validateField('windowRange').catch(() => undefined);
}

/** 部门 id → 名称，供目标标签展示 */
const deptName = (id?: string): string => depts.value.find((d) => d.id === id)?.nameZh ?? id ?? '';
const positionName = (id?: string): string => {
  const found = positions.value.find((p) => p.id === id);
  return found ? `${found.code} ${found.nameZh}` : id ?? '';
};
const employeeName = (id?: string): string => {
  const found = employeeOptions.value.find((e) => e.id === id);
  return found ? `${found.employeeNo} ${found.displayName}` : id ?? '';
};

const deptLabel = (dept: DeptItem): string => dept.nameZh;
const paperLabel = (paper: ExamPaperListItem): string =>
  `${paper.code} ${paper.titleZh}（${paper.totalScore} 分 / ${paper.questionCount} 题）`;

const targetKey = (item: ExamTaskTargetPayload): string => item.deptId ?? item.positionId ?? item.employeeId ?? '';
const targetLabel = (item: ExamTaskTargetPayload): string => {
  if (item.targetType === 'DEPT') return `${t('exam.task.form.targetDept')}：${deptName(item.deptId)}`;
  if (item.targetType === 'POSITION') return `${t('exam.task.form.targetPosition')}：${positionName(item.positionId)}`;
  return `${t('exam.task.form.targetEmployee')}：${employeeName(item.employeeId)}`;
};

// ===================== 加载 =====================

async function loadOptions(): Promise<void> {
  const [paperPage, deptList, positionList] = await Promise.all([
    examPaperApi.list({ page: 1, pageSize: 100, status: 'PUBLISHED' }),
    deptApi.flat(),
    skillApi.positions(),
  ]);
  papers.value = paperPage.items;
  depts.value = deptList;
  positions.value = positionList;
}

async function loadTask(id: string): Promise<void> {
  const detail = await examTaskApi.detail(id);
  version.value = detail.version;
  form.code = detail.code;
  form.paperId = detail.paperId;
  form.titleZh = detail.titleZh;
  form.titleVi = detail.titleVi;
  form.titleEn = detail.titleEn ?? '';
  form.windowRange = [new Date(detail.startAt), new Date(detail.endAt)];
  form.maxAttempts = detail.maxAttempts;
  form.shuffleQuestions = detail.shuffleQuestions;
  form.shuffleOptions = detail.shuffleOptions;
  form.remark = detail.remark ?? '';
  form.targets = detail.targets.map((target) => ({
    targetType: target.targetType,
    deptId: target.deptId ?? undefined,
    positionId: target.positionId ?? undefined,
    employeeId: target.employeeId ?? undefined,
  }));
  // 让标签能显示指定人姓名：把目标里的人补进候选
  detail.targets
    .filter((target) => target.employeeId)
    .forEach((target) => {
      if (!employeeOptions.value.some((e) => e.id === target.employeeId)) {
        employeeOptions.value.push({
          id: target.employeeId!,
          employeeNo: target.employeeNo ?? '',
          displayName: target.employeeName ?? '',
        });
      }
    });
}

async function init(): Promise<void> {
  loading.value = true;
  try {
    await loadOptions();
    if (props.taskId) {
      await loadTask(props.taskId);
    } else {
      form.code = await examTaskApi.nextCode().catch(() => '');
    }
    await runPreview();
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    Object.assign(form, {
      code: '',
      paperId: '',
      titleZh: '',
      titleVi: '',
      titleEn: '',
      windowRange: null,
      maxAttempts: 1,
      shuffleQuestions: true,
      shuffleOptions: true,
      remark: '',
      targets: [],
    });
    preview.value = null;
    version.value = 0;
    pendingDeptIds.value = [];
    pendingPositionIds.value = [];
    pendingEmployeeIds.value = [];
    void init();
  },
);

// ===================== 目标操作 =====================

function pushTarget(item: ExamTaskTargetPayload): void {
  const exists = form.targets.some(
    (target) => target.targetType === item.targetType && targetKey(target) === targetKey(item),
  );
  if (!exists) form.targets.push(item);
}

function onAddDept(ids: string[]): void {
  ids.forEach((deptId) => pushTarget({ targetType: 'DEPT', deptId }));
  pendingDeptIds.value = [];
}

function onAddPosition(ids: string[]): void {
  ids.forEach((positionId) => pushTarget({ targetType: 'POSITION', positionId }));
  pendingPositionIds.value = [];
}

function onAddEmployee(ids: string[]): void {
  ids.forEach((employeeId) => pushTarget({ targetType: 'EMPLOYEE', employeeId }));
  pendingEmployeeIds.value = [];
}

function removeTarget(index: number): void {
  form.targets.splice(index, 1);
}

async function searchEmployees(keyword: string): Promise<void> {
  if (!keyword) return;
  employeeLoading.value = true;
  try {
    const page = await employeeApi.list({ page: 1, pageSize: 20, keyword });
    employeeOptions.value = page.items.map((item) => ({
      id: item.id,
      employeeNo: item.employeeNo,
      displayName: item.displayName,
    }));
  } finally {
    employeeLoading.value = false;
  }
}

// ===================== 试算 =====================

let previewTimer: ReturnType<typeof setTimeout> | null = null;

async function runPreview(): Promise<void> {
  if (form.targets.length === 0) {
    preview.value = null;
    return;
  }
  try {
    preview.value = await examTaskApi.preview(form.targets);
  } catch {
    preview.value = null;
  }
}

watch(
  () => form.targets.map((item) => `${item.targetType}:${targetKey(item)}`).join(','),
  () => {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      void runPreview();
    }, 400);
  },
);

function onPaperChange(paperId: string): void {
  const paper = papers.value.find((p) => p.id === paperId);
  if (!paper) return;
  if (!form.titleZh) form.titleZh = paper.titleZh;
  if (!form.titleVi) form.titleVi = paper.titleVi ?? paper.titleZh;
}

// ===================== 提交 =====================

async function submit(publish: boolean): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false);
  if (valid === false) return;
  if (form.targets.length === 0) {
    ElMessage.warning(t('exam.task.form.targetRequired'));
    return;
  }
  if (!form.windowRange || form.windowRange.length !== 2) {
    ElMessage.warning(t('exam.task.form.window'));
    return;
  }
  const payload = {
    code: form.code.trim(),
    paperId: form.paperId,
    titleZh: form.titleZh.trim(),
    titleVi: form.titleVi.trim(),
    titleEn: form.titleEn.trim() || undefined,
    remark: form.remark.trim() || undefined,
    startAt: form.windowRange[0].toISOString(),
    endAt: form.windowRange[1].toISOString(),
    maxAttempts: form.maxAttempts,
    shuffleQuestions: form.shuffleQuestions,
    shuffleOptions: form.shuffleOptions,
    targets: form.targets,
  };
  saving.value = true;
  try {
    const saved = isEdit.value && props.taskId
      ? await examTaskApi.update(props.taskId, { ...payload, version: version.value })
      : await examTaskApi.create(payload);
    let result = saved;
    if (publish) {
      result = await examTaskApi.publish(saved.id, saved.version);
    }
    ElMessage.success(publish ? t('exam.task.message.published') : t(isEdit.value ? 'exam.task.message.updated' : 'exam.task.message.created'));
    emit('saved', result.id);
    emit('update:modelValue', false);
  } catch (err) {
    ElMessage.error((err as Error).message);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.task-form {
  padding: 4px 8px 8px;
}
.anti-cheat {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}

.field-hint {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.4;
}
.target-picker {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.target-chip {
  margin: 0 6px 6px 0;
}
.target-chips {
  margin: 10px 0 4px;
  min-height: 24px;
}
.preview-alert {
  margin-top: 8px;
}
.preview-detail {
  margin-top: 4px;
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 12px;
}
</style>