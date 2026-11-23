<template>
  <el-dialog
    :model-value="modelValue"
    :title="t('employee.import.title')"
    width="760px"
    top="8vh"
    destroy-on-close
    :close-on-click-modal="false"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <el-steps :active="step" simple>
      <el-step :title="t('employee.import.stepTemplate')" />
      <el-step :title="t('employee.import.stepFile')" />
      <el-step :title="t('employee.import.stepResult')" />
    </el-steps>

    <el-alert
      class="import-tip"
      type="info"
      :closable="false"
      show-icon
      :title="t('employee.import.tip')"
      :description="t('employee.import.tipDesc')"
    />

    <div class="import-actions">
      <el-button :loading="templateLoading" @click="downloadTemplate">
        <el-icon><Download /></el-icon>{{ t('employee.import.downloadTemplate') }}
      </el-button>
      <el-upload
        v-model:file-list="fileList"
        :auto-upload="false"
        :limit="1"
        accept=".xlsx,.xls"
        :on-change="onFileChange"
        :on-exceed="onExceed"
        :on-remove="onRemove"
      >
        <el-button>
          <el-icon><FolderOpened /></el-icon>{{ t('employee.import.chooseFile') }}
        </el-button>
      </el-upload>
    </div>

    <div v-if="result" class="import-result">
      <el-descriptions :column="3" border size="small">
        <el-descriptions-item :label="t('employee.import.total')">{{ result.total }}</el-descriptions-item>
        <el-descriptions-item :label="t('employee.import.created')">
          <span class="ok">{{ result.created }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('employee.import.failed')">
          <span :class="{ fail: result.failed > 0 }">{{ result.failed }}</span>
        </el-descriptions-item>
      </el-descriptions>

      <el-table
        v-if="result.errors.length > 0"
        :data="result.errors"
        size="small"
        max-height="260"
        class="import-error-table"
      >
        <el-table-column prop="row" :label="t('employee.import.row')" width="80" />
        <el-table-column prop="employeeNo" :label="t('employee.field.employeeNo')" width="140" />
        <el-table-column prop="message" :label="t('employee.import.reason')" />
      </el-table>
      <el-empty v-else :description="t('employee.import.allOk')" :image-size="70" />
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">{{ t('common.close') }}</el-button>
      <el-button type="primary" :disabled="!file" :loading="importing" @click="doImport">
        {{ t('employee.import.start') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
/** Excel 导入弹窗：下载模板 → 选文件 → 上传并逐行展示失败原因 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, type UploadFile, type UploadUserFile } from 'element-plus';
import { Download, FolderOpened } from '@element-plus/icons-vue';
import type { EmployeeImportResult } from '@em/shared';
import employeeApi from '@/api/employee';
import { readBlobError, saveBlob } from '@/utils/download';

const props = defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [boolean]; imported: [] }>();

const { t } = useI18n();
const fileList = ref<UploadUserFile[]>([]);
const file = ref<File | null>(null);
const templateLoading = ref(false);
const importing = ref(false);
const result = ref<EmployeeImportResult | null>(null);

const step = computed(() => (result.value ? 3 : file.value ? 2 : 1));

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return;
    fileList.value = [];
    file.value = null;
    result.value = null;
  },
);

async function downloadTemplate(): Promise<void> {
  templateLoading.value = true;
  try {
    const blob = await employeeApi.importTemplate();
    saveBlob(blob, '员工导入模板.xlsx');
  } catch (error) {
    const blob = (error as { response?: { data?: Blob } }).response?.data;
    const message = blob instanceof Blob ? await readBlobError(blob) : '';
    if (message) ElMessage.error(message);
  } finally {
    templateLoading.value = false;
  }
}

function onFileChange(uploadFile: UploadFile): void {
  const raw = uploadFile.raw;
  if (!raw) return;
  if (!/\.xlsx?$/i.test(raw.name)) {
    ElMessage.error(t('employee.import.onlyExcel'));
    fileList.value = [];
    file.value = null;
    return;
  }
  if (raw.size > 5 * 1024 * 1024) {
    ElMessage.error(t('employee.import.tooLarge'));
    fileList.value = [];
    file.value = null;
    return;
  }
  file.value = raw;
  result.value = null;
}

function onExceed(files: File[]): void {
  fileList.value = [];
  const raw = files[0];
  if (!raw) return;
  fileList.value = [{ name: raw.name, size: raw.size, raw } as UploadUserFile];
  onFileChange(fileList.value[0] as UploadFile);
}

function onRemove(): void {
  file.value = null;
  result.value = null;
}

async function doImport(): Promise<void> {
  if (!file.value) return;
  importing.value = true;
  try {
    result.value = await employeeApi.importExcel(file.value);
    if (result.value.created > 0) {
      ElMessage.success(t('employee.import.done', { count: result.value.created }));
      emit('imported');
    }
  } catch {
    // 拦截器已提示（表头不符、文件损坏、无权限等）
  } finally {
    importing.value = false;
  }
}
</script>

<style scoped>
.import-tip {
  margin: 14px 0;
}

.import-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.import-actions :deep(.el-upload__tip) {
  display: none;
}

.import-result {
  margin-top: 16px;
}

.import-error-table {
  margin-top: 12px;
}

.ok {
  color: var(--el-color-success);
  font-weight: 600;
}

.fail {
  color: var(--el-color-danger);
  font-weight: 600;
}
</style>