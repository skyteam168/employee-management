<template>
  <el-drawer
    :model-value="modelValue"
    :title="t('talk.form.detailTitle')"
    size="640px"
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading">
      <template v-if="detail">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item :label="t('talk.column.employee')">
            {{ detail.employeeNo }} {{ detail.employeeName }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('talk.column.dept')">{{ deptName }}</el-descriptions-item>
          <el-descriptions-item :label="t('talk.column.talkAt')">{{ detail.talkAt }}</el-descriptions-item>
          <el-descriptions-item :label="t('talk.column.type')">{{ typeLabel }}</el-descriptions-item>
          <el-descriptions-item :label="t('talk.column.secrecy')">
            <el-tag :type="secrecyTagType(detail.secrecy)" size="small">
              {{ t(`talk.secrecy.${detail.secrecy}`) }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item :label="t('talk.column.talker')">
            {{ detail.talkerName || '—' }}
          </el-descriptions-item>
          <el-descriptions-item :label="t('talk.column.topic')" :span="2">
            {{ detail.topic }}
          </el-descriptions-item>
        </el-descriptions>

        <h4 class="section-title">{{ t('talk.form.content') }}</h4>
        <el-alert
          v-if="detail.contentRestricted"
          type="warning"
          :closable="false"
          show-icon
          :title="t('talk.detail.restricted')"
        />
        <pre v-else class="content-block">{{ detail.content || t('talk.detail.noContent') }}</pre>

        <h4 class="section-title">{{ t('talk.form.participants') }}</h4>
        <div v-if="detail.participants.length === 0" class="empty-text">
          {{ t('talk.detail.noParticipants') }}
        </div>
        <el-tag
          v-for="p in detail.participants"
          :key="p.id"
          class="participant-tag"
          :type="p.role === 'TALKER' ? 'primary' : 'info'"
          effect="plain"
        >
          {{ t(`talk.role.${p.role}`) }}：{{ p.name }}
        </el-tag>

        <h4 class="section-title">
          {{ t('talk.form.attachments') }}
          <el-upload
            v-if="!detail.contentRestricted && canUpdate"
            :show-file-list="false"
            :auto-upload="false"
            :on-change="handleFileChange"
            class="upload-inline"
          >
            <el-button link type="primary" :loading="uploading">
              <el-icon><Upload /></el-icon>
              {{ t('talk.action.upload') }}
            </el-button>
          </el-upload>
        </h4>
        <div v-if="detail.attachments.length === 0" class="empty-text">
          {{ t('talk.detail.noAttachments') }}
        </div>
        <ul class="attachment-list">
          <li v-for="file in detail.attachments" :key="file.id" class="attachment-list__item">
            <span class="attachment-list__name">{{ file.fileName }}</span>
            <span class="attachment-list__meta">{{ formatSize(file.size) }}</span>
            <el-button link type="primary" @click="download(file.id, file.fileName)">
              {{ t('talk.action.download') }}
            </el-button>
            <el-button
              v-if="canUpdate"
              link
              type="danger"
              @click="removeAttachment(file.id)"
            >
              {{ t('talk.action.removeAttachment') }}
            </el-button>
          </li>
        </ul>

        <h4 class="section-title">
          {{ t('talk.followUp.title') }}
          <el-button
            v-if="!detail.contentRestricted && canFollowUpEdit"
            link
            type="primary"
            @click="openFollowUpDialog()"
          >
            <el-icon><Plus /></el-icon>
            {{ t('talk.followUp.add') }}
          </el-button>
        </h4>
        <div v-if="followUps.length === 0" class="empty-text">
          {{ t('talk.followUp.empty') }}
        </div>
        <el-table v-else v-loading="followUpLoading" :data="followUps" size="small" border>
          <el-table-column
            prop="title"
            :label="t('talk.followUp.item')"
            min-width="150"
            show-overflow-tooltip
          />
          <el-table-column :label="t('talk.followUp.owner')" width="100">
            <template #default="{ row }">{{ row.ownerName || '—' }}</template>
          </el-table-column>
          <el-table-column prop="dueDate" :label="t('talk.followUp.dueDate')" width="110" />
          <el-table-column :label="t('talk.followUp.status')" width="110">
            <template #default="{ row }">
              <el-tag v-if="row.status === 'DONE'" type="success" size="small">
                {{ t('talk.followUp.done') }}
              </el-tag>
              <el-tag
                v-else-if="row.overdueDays > 0"
                type="danger"
                size="small"
                :title="t('talk.followUp.overdueTag', { days: row.overdueDays })"
              >
                {{ t('talk.followUp.overdueTag', { days: row.overdueDays }) }}
              </el-tag>
              <el-tag v-else type="warning" size="small">{{ t('talk.followUp.pending') }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column
            v-if="canFollowUpEdit && !detail.contentRestricted"
            :label="t('talk.followUp.action')"
            width="136"
          >
            <template #default="{ row }">
              <el-button link type="primary" @click="openFollowUpDialog(row)">
                {{ t('talk.action.edit') }}
              </el-button>
              <el-button
                link
                :type="row.status === 'DONE' ? 'warning' : 'success'"
                @click="toggleFollowUp(row)"
              >
                {{ row.status === 'DONE' ? t('talk.followUp.reopen') : t('talk.followUp.finish') }}
              </el-button>
              <el-button link type="danger" @click="removeFollowUp(row)">
                {{ t('talk.action.delete') }}
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </template>
    </div>

    <el-dialog
      v-model="followUpDialog.visible"
      :title="followUpDialog.id ? t('talk.followUp.editTitle') : t('talk.followUp.createTitle')"
      width="480px"
      append-to-body
      destroy-on-close
    >
      <el-form
        ref="followUpFormRef"
        :model="followUpForm"
        :rules="followUpRules"
        label-width="92px"
        @submit.prevent
      >
        <el-form-item :label="t('talk.followUp.item')" prop="title">
          <el-input
            v-model="followUpForm.title"
            maxlength="255"
            show-word-limit
            :placeholder="t('talk.followUp.itemPlaceholder')"
          />
        </el-form-item>
        <el-form-item :label="t('talk.followUp.owner')" prop="ownerId">
          <el-select
            v-model="followUpForm.ownerId"
            filterable
            remote
            clearable
            :remote-method="searchOwners"
            :loading="ownerLoading"
            :placeholder="t('talk.followUp.ownerPlaceholder')"
            style="width: 100%"
          >
            <el-option
              v-for="item in ownerOptions"
              :key="item.id"
              :label="`${item.employeeNo} ${item.displayName}`"
              :value="item.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('talk.followUp.dueDate')" prop="dueDate">
          <el-date-picker
            v-model="followUpForm.dueDate"
            type="date"
            value-format="YYYY-MM-DD"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item :label="t('talk.followUp.remark')" prop="remark">
          <el-input v-model="followUpForm.remark" type="textarea" :rows="2" maxlength="1000" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="followUpDialog.visible = false">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="followUpDialog.saving" @click="saveFollowUp">
          {{ t('common.save') }}
        </el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 谈话记录详情抽屉（M2-01），含附件上传/下载/删除与跟进事项（M2-02）。
 * 机密记录在无权限时后端返回 content=null、attachments=[]、contentRestricted=true，这里按此渲染提示。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules, type UploadFile } from 'element-plus';
import { Plus, Upload } from '@element-plus/icons-vue';
import type { TalkDetail, TalkFollowUpItem, TalkSecrecy } from '@em/shared';
import { talkApi } from '@/api/talk';
import { employeeApi } from '@/api/employee';
import { useAppStore, useAuthStore } from '@/stores';
import { saveBlob } from '@/utils/download';

const props = defineProps<{ modelValue: boolean; talkId: string | null }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; changed: [] }>();

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const detail = ref<TalkDetail | null>(null);
const loading = ref(false);
const uploading = ref(false);

const canUpdate = computed(() => authStore.hasPermission('talk:record:update'));
const canFollowUpEdit = computed(() => authStore.hasPermission('talk:followup:update'));

// ---------- 跟进事项（M2-02） ----------
const followUps = ref<TalkFollowUpItem[]>([]);
const followUpLoading = ref(false);
const followUpDialog = reactive({ visible: false, saving: false, id: null as string | null, version: 0 });
const followUpForm = reactive({ title: '', ownerId: '', dueDate: '', remark: '' });
const followUpFormRef = ref<FormInstance>();
const ownerOptions = ref<Array<{ id: string; employeeNo: string; displayName: string }>>([]);
const ownerLoading = ref(false);

const followUpRules = computed<FormRules>(() => ({
  title: [{ required: true, message: t('talk.followUp.item'), trigger: 'blur' }],
  dueDate: [{ required: true, message: t('talk.followUp.dueDate'), trigger: 'change' }],
}));

async function loadFollowUps(talkId: string): Promise<void> {
  followUpLoading.value = true;
  try {
    followUps.value = await talkApi.followUpsByTalk(talkId);
  } catch {
    // 详情正文已能加载时，跟进事项失败不阻塞阅读，清空并保留提示
    followUps.value = [];
  } finally {
    followUpLoading.value = false;
  }
}

async function searchOwners(keyword: string): Promise<void> {
  ownerLoading.value = true;
  try {
    const result = await employeeApi.list({ keyword: keyword || undefined, page: 1, pageSize: 20 });
    ownerOptions.value = result.items.map((item) => ({
      id: item.id,
      employeeNo: item.employeeNo,
      displayName: item.displayName,
    }));
  } catch {
    ownerOptions.value = [];
  } finally {
    ownerLoading.value = false;
  }
}

function openFollowUpDialog(row?: TalkFollowUpItem): void {
  followUpDialog.id = row?.id ?? null;
  followUpDialog.version = row?.version ?? 0;
  followUpForm.title = row?.title ?? '';
  followUpForm.ownerId = row?.ownerId ?? '';
  followUpForm.dueDate = row?.dueDate ?? '';
  followUpForm.remark = row?.remark ?? '';
  followUpDialog.visible = true;
  if (row?.ownerId && row.ownerName) {
    ownerOptions.value = [
      { id: row.ownerId, employeeNo: row.ownerNo ?? '', displayName: row.ownerName },
    ];
  } else {
    ownerOptions.value = [];
    void searchOwners('');
  }
}

async function saveFollowUp(): Promise<void> {
  if (!props.talkId) return;
  const valid = await followUpFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  followUpDialog.saving = true;
  try {
    const payload = {
      title: followUpForm.title.trim(),
      ownerId: followUpForm.ownerId || null,
      dueDate: followUpForm.dueDate,
      remark: followUpForm.remark.trim(),
    };
    if (followUpDialog.id) {
      await talkApi.updateFollowUp(props.talkId, followUpDialog.id, {
        ...payload,
        version: followUpDialog.version,
      });
    } else {
      await talkApi.createFollowUp(props.talkId, payload);
    }
    ElMessage.success(t('talk.followUp.saved'));
    followUpDialog.visible = false;
    await loadFollowUps(props.talkId);
    emit('changed');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  } finally {
    followUpDialog.saving = false;
  }
}

async function toggleFollowUp(row: TalkFollowUpItem): Promise<void> {
  if (!props.talkId) return;
  const next = row.status === 'DONE' ? 'PENDING' : 'DONE';
  try {
    await talkApi.updateFollowUp(props.talkId, row.id, {
      title: row.title,
      ownerId: row.ownerId ?? null,
      dueDate: row.dueDate,
      remark: row.remark ?? '',
      status: next,
      version: row.version,
    });
    ElMessage.success(next === 'DONE' ? t('talk.followUp.finished') : t('talk.followUp.reopened'));
    await loadFollowUps(props.talkId);
    emit('changed');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  }
}

async function removeFollowUp(row: TalkFollowUpItem): Promise<void> {
  if (!props.talkId) return;
  const confirmed = await ElMessageBox.confirm(t('talk.followUp.removeConfirm'), t('common.tip'), {
    type: 'warning',
  }).catch(() => false);
  if (confirmed === false) return;
  try {
    await talkApi.deleteFollowUp(props.talkId, row.id);
    ElMessage.success(t('talk.followUp.deleted'));
    await loadFollowUps(props.talkId);
    emit('changed');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  }
}

const deptName = computed(() => {
  if (!detail.value) return '—';
  const vi = appStore.locale.toLowerCase().startsWith('vi');
  return (vi ? detail.value.deptNameVi : detail.value.deptNameZh) || '—';
});

const typeLabel = computed(() => {
  if (!detail.value) return '—';
  const locale = appStore.locale.toLowerCase();
  if (locale.startsWith('vi')) return detail.value.typeLabelVi || detail.value.typeLabelZh;
  if (locale.startsWith('en')) return detail.value.typeLabelEn || detail.value.typeLabelZh;
  return detail.value.typeLabelZh;
});

function secrecyTagType(secrecy: TalkSecrecy): 'info' | 'warning' | 'danger' {
  if (secrecy === 'CONFIDENTIAL') return 'danger';
  if (secrecy === 'INTERNAL') return 'warning';
  return 'info';
}

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

async function loadDetail(id: string): Promise<void> {
  loading.value = true;
  try {
    detail.value = await talkApi.detail(id);
  } catch (error) {
    detail.value = null;
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  } finally {
    loading.value = false;
  }
}

async function handleFileChange(file: UploadFile): Promise<void> {
  if (!props.talkId || !file.raw) return;
  uploading.value = true;
  try {
    await talkApi.uploadAttachment(props.talkId, file.raw);
    ElMessage.success(t('talk.form.attachmentUploaded'));
    await loadDetail(props.talkId);
    emit('changed');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('talk.form.attachmentFailed'));
  } finally {
    uploading.value = false;
  }
}

async function download(attachmentId: string, fileName: string): Promise<void> {
  if (!props.talkId) return;
  try {
    const blob = await talkApi.downloadAttachment(props.talkId, attachmentId);
    saveBlob(blob, fileName);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('common.unknownError'));
  }
}

async function removeAttachment(attachmentId: string): Promise<void> {
  if (!props.talkId) return;
  const confirmed = await ElMessageBox.confirm(
    t('talk.action.removeAttachment'),
    t('common.tip'),
    { type: 'warning' },
  ).catch(() => false);
  if (confirmed === false) return;
  try {
    await talkApi.deleteAttachment(props.talkId, attachmentId);
    ElMessage.success(t('talk.form.attachmentDeleted'));
    await loadDetail(props.talkId);
    emit('changed');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('talk.form.attachmentFailed'));
  }
}

watch(
  () => props.modelValue,
  (visible) => {
    if (visible && props.talkId) {
      void loadDetail(props.talkId);
      void loadFollowUps(props.talkId);
    } else if (!visible) {
      detail.value = null;
      followUps.value = [];
    }
  },
);
</script>

<style scoped>
.section-title {
  margin: 18px 0 8px;
  font-size: 14px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 10px;
}
.content-block {
  white-space: pre-wrap;
  word-break: break-word;
  background: var(--el-fill-color-light);
  border-radius: 4px;
  padding: 10px 12px;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  margin: 0;
}
.empty-text {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  margin-bottom: 6px;
}
.participant-tag {
  margin: 0 6px 6px 0;
}
.upload-inline {
  display: inline-block;
}
.attachment-list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.attachment-list__item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--el-border-color-lighter);
  font-size: 13px;
}
.attachment-list__name {
  flex: 1;
  word-break: break-all;
}
.attachment-list__meta {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>