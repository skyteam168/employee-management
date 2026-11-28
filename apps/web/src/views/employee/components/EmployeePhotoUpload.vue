<!--
  员工照片上传（M6-27）
  - 基于 Element Plus el-upload：http-request 自定义走后端 `POST /employees/photo`，绕开组件默认 XHR；
  - 图片受登录保护（img 带不了 Authorization），已保存的照片统一取 blob 再转 objectURL；
  - 上传成功只回抛 fileId（update:modelValue），真正的落库由表单保存时一起提交；
  - 删除照片回抛 null，由后端 PATCH 时清空 photoFileId。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  ElMessage,
  type UploadInstance,
  type UploadRawFile,
  type UploadRequestOptions,
} from 'element-plus';
import employeeApi from '@/api/employee';

const PHOTO_MAX_SIZE = 5 * 1024 * 1024;
const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp';

const props = withDefaults(
  defineProps<{
    /** 员工档案 photoFileId；null / 空串表示没有照片 */
    modelValue?: string | null;
    /** 已保存的员工 id；新增员工时为空，只显示本地预览 */
    employeeId?: string | null;
    readonly?: boolean;
    /** 头像直径（px） */
    size?: number;
    /** 无照片时的首字母（姓名首字） */
    fallback?: string;
  }>(),
  { modelValue: null, employeeId: null, readonly: false, size: 72, fallback: '?' },
);

const emit = defineEmits<{ 'update:modelValue': [string | null] }>();

const { t } = useI18n();

const uploadRef = ref<UploadInstance>();
const previewUrl = ref('');
const uploading = ref(false);
/** 本次会话内刚上传的 fileId：本地已有 objectURL，不必再向服务端拉一遍 */
let localFileId: string | null = null;
let objectUrl = '';
/** 已保存照片的拉取序号，防止快速切换员工时旧响应覆盖新预览 */
let fetchSeq = 0;

const initial = computed(() => (props.fallback || '?').trim().slice(0, 1).toUpperCase());

function revokeObjectUrl(): void {
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = '';
  }
}

async function loadPersistedPhoto(employeeId: string): Promise<void> {
  const seq = ++fetchSeq;
  try {
    const blob = await employeeApi.photoBlob(employeeId);
    if (seq !== fetchSeq) return;
    revokeObjectUrl();
    objectUrl = URL.createObjectURL(blob);
    previewUrl.value = objectUrl;
  } catch {
    // 没有照片 / 加载失败：保留首字母占位
    if (seq === fetchSeq) {
      revokeObjectUrl();
      previewUrl.value = '';
    }
  }
}

watch(
  () => [props.modelValue, props.employeeId] as const,
  ([fileId, employeeId]) => {
    if (!fileId) {
      fetchSeq += 1;
      localFileId = null;
      revokeObjectUrl();
      previewUrl.value = '';
      return;
    }
    if (fileId === localFileId && previewUrl.value) return;
    if (employeeId) void loadPersistedPhoto(employeeId);
  },
  { immediate: true },
);

onBeforeUnmount(revokeObjectUrl);

function beforeUpload(rawFile: UploadRawFile): boolean {
  if (!PHOTO_ACCEPT.split(',').includes(rawFile.type)) {
    ElMessage.error(t('employee.photo.typeInvalid'));
    return false;
  }
  if (rawFile.size > PHOTO_MAX_SIZE) {
    ElMessage.error(t('employee.photo.sizeExceed'));
    return false;
  }
  return true;
}

async function customUpload(options: UploadRequestOptions): Promise<void> {
  uploading.value = true;
  try {
    const result = await employeeApi.uploadPhoto(options.file);
    localFileId = result.fileId;
    revokeObjectUrl();
    objectUrl = URL.createObjectURL(options.file);
    previewUrl.value = objectUrl;
    emit('update:modelValue', result.fileId);
    options.onSuccess(result);
    ElMessage.success(t('employee.photo.uploaded'));
  } catch (error) {
    // onError 形参是 UploadAjaxError（带 status/method/url），业务错误直接透传，不额外伪造网络错误
    options.onError(error as unknown as Parameters<typeof options.onError>[0]);
    // 错误提示已由 http 拦截器统一处理，这里不再重复弹
  } finally {
    uploading.value = false;
  }
}

/** 侧栏「上传 / 更换」按钮：触发 el-upload 内部的文件选择框 */
function pickFile(): void {
  if (props.readonly || uploading.value) return;
  const input = (uploadRef.value?.$el as HTMLElement | undefined)?.querySelector<HTMLInputElement>(
    'input[type=file]',
  );
  input?.click();
}

function removePhoto(): void {
  if (props.readonly || uploading.value) return;
  fetchSeq += 1;
  localFileId = null;
  revokeObjectUrl();
  previewUrl.value = '';
  emit('update:modelValue', null);
  ElMessage.success(t('employee.photo.removed'));
}
</script>

<template>
  <div class="emp-photo">
    <el-upload
      ref="uploadRef"
      class="emp-photo__upload"
      action="#"
      :accept="PHOTO_ACCEPT"
      :show-file-list="false"
      :disabled="readonly || uploading"
      :before-upload="beforeUpload"
      :http-request="customUpload"
    >
      <div
        class="emp-photo__avatar"
        :class="{ 'is-readonly': readonly, 'is-empty': !previewUrl }"
        :style="{ width: `${size}px`, height: `${size}px` }"
      >
        <img v-if="previewUrl" :src="previewUrl" :alt="t('employee.field.photo')" />
        <span v-else class="emp-photo__initial">{{ initial }}</span>
        <div v-if="uploading" class="emp-photo__mask is-loading">
          <el-icon class="is-loading"><Loading /></el-icon>
        </div>
        <div v-else-if="!readonly" class="emp-photo__mask">
          <el-icon><Camera /></el-icon>
          <span>{{ previewUrl ? t('employee.photo.change') : t('employee.photo.upload') }}</span>
        </div>
      </div>
    </el-upload>

    <div v-if="!readonly" class="emp-photo__side">
      <div class="emp-photo__actions">
        <el-button size="small" :disabled="uploading" @click="pickFile">
          {{ previewUrl ? t('employee.photo.change') : t('employee.photo.upload') }}
        </el-button>
        <el-button v-if="previewUrl" size="small" type="danger" plain :disabled="uploading" @click="removePhoto">
          {{ t('employee.photo.remove') }}
        </el-button>
      </div>
      <p class="emp-photo__tip">{{ t('employee.photo.tip') }}</p>
    </div>
  </div>
</template>

<style scoped>
.emp-photo {
  display: flex;
  align-items: center;
  gap: 12px;
}

.emp-photo__upload :deep(.el-upload) {
  border-radius: 50%;
}

.emp-photo__avatar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid var(--fk-border, #e3e7f0);
  background: var(--fk-primary-soft, #eef2fb);
  color: var(--el-color-primary, #063f8e);
  font-size: 22px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.emp-photo__avatar.is-readonly {
  cursor: default;
}

.emp-photo__avatar:hover:not(.is-readonly) {
  border-color: var(--el-color-primary, #063f8e);
  box-shadow: 0 0 0 3px var(--fk-primary-soft, #eef2fb);
}

.emp-photo__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.emp-photo__initial {
  user-select: none;
}

.emp-photo__mask {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-size: 11px;
  font-weight: 400;
  line-height: 1.2;
  color: #fff;
  background: rgba(0, 0, 0, 0.45);
  opacity: 0;
  transition: opacity 0.2s ease;
}

.emp-photo__avatar:hover .emp-photo__mask,
.emp-photo__mask.is-loading {
  opacity: 1;
}

.emp-photo__mask .el-icon {
  font-size: 18px;
}

.emp-photo__side {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.emp-photo__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.emp-photo__tip {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--fk-text-muted, #909399);
}
</style>