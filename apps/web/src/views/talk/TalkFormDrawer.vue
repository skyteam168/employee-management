<template>
  <el-drawer
    :model-value="modelValue"
    :title="isEdit ? t('talk.form.editTitle') : t('talk.form.createTitle')"
    size="620px"
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px" v-loading="loading" @submit.prevent>
      <el-form-item :label="t('talk.form.employee')" prop="employeeId">
        <el-select
          v-model="form.employeeId"
          filterable
          remote
          clearable
          :remote-method="searchEmployees"
          :loading="employeeLoading"
          :placeholder="t('talk.form.employeePlaceholder')"
          style="width: 100%"
        >
          <el-option
            v-for="item in employeeOptions"
            :key="item.id"
            :label="`${item.employeeNo} ${item.displayName}`"
            :value="item.id"
          />
        </el-select>
      </el-form-item>

      <el-form-item :label="t('talk.form.talkAt')" prop="talkAt">
        <el-date-picker
          v-model="form.talkAt"
          type="date"
          value-format="YYYY-MM-DD"
          format="YYYY-MM-DD"
          style="width: 100%"
        />
      </el-form-item>

      <el-form-item :label="t('talk.form.type')" prop="type">
        <el-select v-model="form.type" style="width: 100%">
          <el-option
            v-for="item in typeOptions"
            :key="item.itemKey"
            :label="dictLabel(item)"
            :value="item.itemKey"
          />
        </el-select>
      </el-form-item>

      <el-form-item :label="t('talk.form.secrecy')" prop="secrecy">
        <el-radio-group v-model="form.secrecy">
          <el-radio-button value="NORMAL">{{ t('talk.secrecy.NORMAL') }}</el-radio-button>
          <el-radio-button value="INTERNAL">{{ t('talk.secrecy.INTERNAL') }}</el-radio-button>
          <el-radio-button value="CONFIDENTIAL">{{ t('talk.secrecy.CONFIDENTIAL') }}</el-radio-button>
        </el-radio-group>
        <div class="hint">{{ t('talk.form.secrecyTip') }}</div>
      </el-form-item>

      <el-form-item :label="t('talk.form.topic')" prop="topic">
        <el-input v-model="form.topic" maxlength="255" show-word-limit />
      </el-form-item>

      <el-form-item :label="t('talk.form.talker')">
        <el-input v-model="form.talkerName" maxlength="64" />
      </el-form-item>

      <el-form-item :label="t('talk.form.content')">
        <el-input v-model="form.content" type="textarea" :rows="6" maxlength="20000" show-word-limit />
      </el-form-item>

      <el-form-item :label="t('talk.form.participants')">
        <div class="participants">
          <div v-for="(item, index) in form.participants" :key="index" class="participants__row">
            <el-select v-model="item.role" style="width: 130px">
              <el-option v-for="role in ROLE_OPTIONS" :key="role" :label="t(`talk.role.${role}`)" :value="role" />
            </el-select>
            <el-input v-model="item.name" :placeholder="t('talk.form.participantName')" maxlength="64" />
            <el-button link type="danger" @click="removeParticipant(index)">
              <el-icon><Delete /></el-icon>
            </el-button>
          </div>
          <el-button link type="primary" @click="addParticipant">
            <el-icon><Plus /></el-icon>
            {{ t('talk.form.addParticipant') }}
          </el-button>
        </div>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">{{ t('common.save') }}</el-button>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 谈话记录新建/编辑抽屉（M2-01）。
 * - 员工选择走远端搜索，后端仍会按数据范围校验（越权写返回 404）
 * - 编辑时带 version 提交，服务端乐观锁冲突返回 409
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { Delete, Plus } from '@element-plus/icons-vue';
import type { EmployeeDetail, TalkDetail, TalkParticipantRole, TalkSecrecy } from '@em/shared';
import employeeApi from '@/api/employee';
import { dictApi, type DictItemOption } from '@/api/dict';
import { talkApi, type TalkPayload } from '@/api/talk';
import { useAppStore, useAuthStore } from '@/stores';

const props = defineProps<{ modelValue: boolean; talkId: string | null }>();
const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  saved: [detail: TalkDetail];
}>();

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const ROLE_OPTIONS: TalkParticipantRole[] = ['TALKER', 'PARTICIPANT', 'RECORDER'];
const SECRECIES: TalkSecrecy[] = ['NORMAL', 'INTERNAL', 'CONFIDENTIAL'];

const formRef = ref<FormInstance>();
const loading = ref(false);
const saving = ref(false);
const employeeLoading = ref(false);
const employeeOptions = ref<EmployeeDetail[]>([]);
const typeOptions = ref<DictItemOption[]>([]);
const version = ref<number | undefined>(undefined);

const isEdit = computed(() => !!props.talkId);

const form = reactive({
  employeeId: '',
  talkAt: '',
  type: '',
  secrecy: 'NORMAL' as TalkSecrecy,
  topic: '',
  content: '',
  talkerName: '',
  participants: [] as Array<{ role: TalkParticipantRole; name: string }>,
});

const rules = computed<FormRules>(() => ({
  employeeId: [{ required: true, message: t('talk.form.required'), trigger: 'change' }],
  talkAt: [{ required: true, message: t('talk.form.required'), trigger: 'change' }],
  type: [{ required: true, message: t('talk.form.required'), trigger: 'change' }],
  topic: [{ required: true, message: t('talk.form.required'), trigger: 'blur' }],
}));

function dictLabel(item: DictItemOption): string {
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return item.labelVi || item.labelZh;
  if (locale.startsWith('en')) return item.labelEn || item.labelZh;
  return item.labelZh;
}

async function loadTypes(): Promise<void> {
  if (typeOptions.value.length > 0) return;
  try {
    const result = await dictApi.items('talk_type');
    typeOptions.value = result.items;
  } catch {
    typeOptions.value = [];
  }
}

async function searchEmployees(keyword: string): Promise<void> {
  employeeLoading.value = true;
  try {
    const result = await employeeApi.list({ page: 1, pageSize: 20, keyword: keyword.trim() });
    employeeOptions.value = result.items;
  } catch {
    employeeOptions.value = [];
  } finally {
    employeeLoading.value = false;
  }
}

function addParticipant(): void {
  form.participants.push({ role: 'PARTICIPANT', name: '' });
}

function removeParticipant(index: number): void {
  form.participants.splice(index, 1);
}

function resetForm(): void {
  form.employeeId = '';
  form.talkAt = '';
  form.type = '';
  form.secrecy = 'NORMAL';
  form.topic = '';
  form.content = '';
  form.talkerName = authStore.displayName;
  form.participants = [{ role: 'TALKER', name: authStore.displayName }];
  version.value = undefined;
  employeeOptions.value = [];
}

async function loadDetail(id: string): Promise<void> {
  loading.value = true;
  try {
    const detail = await talkApi.detail(id);
    form.employeeId = detail.employeeId;
    form.talkAt = detail.talkAt;
    form.type = detail.type;
    form.secrecy = detail.secrecy;
    form.topic = detail.topic;
    form.content = detail.content ?? '';
    form.talkerName = detail.talkerName ?? '';
    form.participants = detail.participants.map((p) => ({ role: p.role, name: p.name }));
    version.value = detail.version;
    employeeOptions.value = [
      {
        id: detail.employeeId,
        employeeNo: detail.employeeNo,
        displayName: detail.employeeName,
      } as EmployeeDetail,
    ];
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  } finally {
    loading.value = false;
  }
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;
  const participants = form.participants.filter((p) => p.name.trim());
  if (participants.length !== form.participants.length) {
    ElMessage.warning(t('talk.form.required'));
    return;
  }
  const payload: TalkPayload = {
    employeeId: form.employeeId,
    talkAt: form.talkAt,
    type: form.type,
    secrecy: form.secrecy,
    topic: form.topic.trim(),
    content: form.content,
    talkerName: form.talkerName.trim() || undefined,
    participants: participants.map((p, index) => ({
      role: p.role,
      name: p.name.trim(),
      sortOrder: index,
    })),
    version: version.value,
  };
  saving.value = true;
  try {
    const detail = props.talkId
      ? await talkApi.update(props.talkId, payload)
      : await talkApi.create(payload);
    ElMessage.success(t('talk.form.saved'));
    emit('saved', detail);
    emit('update:modelValue', false);
  } catch (error) {
    const message = error instanceof Error ? error.message : t('common.unknownError');
    ElMessage.error(message.includes('409') ? t('talk.form.versionConflict') : message);
  } finally {
    saving.value = false;
  }
}

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return;
    void loadTypes();
    if (props.talkId) {
      void loadDetail(props.talkId);
    } else {
      resetForm();
      void searchEmployees('');
    }
  },
);

// SECRECIES 保留给模板扩展（当前用固定三档单选）
void SECRECIES;
</script>

<style scoped>
.hint {
  width: 100%;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
  margin-top: 4px;
}
.participants {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.participants__row {
  display: flex;
  gap: 8px;
  align-items: center;
}
</style>