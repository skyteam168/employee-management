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
      </template>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
/**
 * 谈话记录详情抽屉（M2-01），含附件上传/下载/删除。
 * 机密记录在无权限时后端返回 content=null、attachments=[]、contentRestricted=true，这里按此渲染提示。
 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox, type UploadFile } from 'element-plus';
import { Upload } from '@element-plus/icons-vue';
import type { TalkDetail, TalkSecrecy } from '@em/shared';
import { talkApi } from '@/api/talk';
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
    } else if (!visible) {
      detail.value = null;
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