<template>
  <div class="page">
    <el-card shadow="never" class="page__card">
      <template #header>
        <div class="page__header">
          <div>
            <h2 class="page__title">{{ t('webhook.title') }}</h2>
            <p class="page__subtitle">{{ t('webhook.subtitle') }}</p>
          </div>
          <el-tag type="info" effect="plain">
            {{ t('webhook.countHint', { total: rows.length, enabled: enabledCount }) }}
          </el-tag>
        </div>
      </template>

      <div class="action-bar">
        <el-input
          v-model="keyword"
          clearable
          :prefix-icon="Search"
          :placeholder="t('webhook.searchPlaceholder')"
          class="action-bar__search"
          @keyup.enter="reload()"
          @clear="reload()"
        />
        <el-select
          v-model="filterStatus"
          clearable
          :placeholder="t('webhook.filter.status')"
          class="action-bar__select"
          @change="reload()"
        >
          <el-option :label="t('webhook.filter.enabled')" :value="1" />
          <el-option :label="t('webhook.filter.disabled')" :value="0" />
        </el-select>
        <el-select
          v-model="filterEvent"
          clearable
          :placeholder="t('webhook.filter.eventType')"
          class="action-bar__select"
          @change="reload()"
        >
          <el-option v-for="opt in eventOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
        <el-button type="primary" :icon="Search" @click="reload()">{{ t('webhook.action.search') }}</el-button>
        <el-button v-if="canManage" type="primary" :icon="Plus" @click="openForm()">
          {{ t('webhook.action.create') }}
        </el-button>
        <el-button :icon="Refresh" :loading="loading" @click="loadList()">
          {{ t('webhook.action.refresh') }}
        </el-button>
      </div>

      <el-alert v-if="loadError" :title="loadError" type="error" show-icon :closable="false" class="page__alert" />

      <el-table v-loading="loading" :data="rows" size="small" row-key="id" class="grid-table">
        <el-table-column prop="name" :label="t('webhook.column.name')" min-width="150">
          <template #default="{ row }">
            <div class="name-cell">
              <span class="name-cell__text">{{ row.name }}</span>
              <span v-if="row.description" class="name-cell__desc">{{ row.description }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="url" :label="t('webhook.column.url')" min-width="240">
          <template #default="{ row }">
            <code class="mono">{{ row.url }}</code>
          </template>
        </el-table-column>
        <el-table-column :label="t('webhook.column.eventTypes')" min-width="190">
          <template #default="{ row }">
            <el-tag v-for="type in row.eventTypes" :key="type" size="small" effect="plain" class="event-tag">
              {{ eventLabel(type) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('webhook.column.secretLast4')" width="120" align="center">
          <template #default="{ row }">
            <code class="mono">••••{{ row.secretLast4 }}</code>
          </template>
        </el-table-column>
        <el-table-column :label="t('webhook.column.status')" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small" effect="plain">
              {{ row.status === 1 ? t('webhook.status.enabled') : t('webhook.status.disabled') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('webhook.column.createdAt')" width="150">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column :label="t('webhook.column.actions')" width="290" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDeliveries(row)">
              {{ t('webhook.action.deliveries') }}
            </el-button>
            <el-button v-if="canManage" link type="primary" :loading="testingId === row.id" @click="handleTest(row)">
              {{ t('webhook.action.test') }}
            </el-button>
            <el-button v-if="canManage" link type="primary" @click="openForm(row)">
              {{ t('webhook.action.edit') }}
            </el-button>
            <el-button v-if="canManage" link type="warning" @click="handleRotate(row)">
              {{ t('webhook.action.rotate') }}
            </el-button>
            <el-button
              v-if="canManage"
              link
              :type="row.status === 1 ? 'danger' : 'success'"
              @click="handleToggleStatus(row)"
            >
              {{ row.status === 1 ? t('webhook.action.disable') : t('webhook.action.enable') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="pager">
        <el-pagination
          v-model:current-page="page"
          :page-size="pageSize"
          :total="total"
          layout="total, prev, pager, next"
          background
          @current-change="loadList()"
        />
      </div>
    </el-card>

    <!-- 新建 / 编辑 -->
    <el-dialog
      v-model="formVisible"
      :title="formEditingId ? t('webhook.form.editTitle') : t('webhook.form.createTitle')"
      width="640px"
    >
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="110px">
        <el-form-item :label="t('webhook.form.name')" prop="name">
          <el-input
            v-model="form.name"
            :placeholder="t('webhook.form.namePlaceholder')"
            maxlength="120"
            show-word-limit
          />
        </el-form-item>
        <el-form-item :label="t('webhook.form.url')" prop="url">
          <el-input v-model="form.url" :placeholder="t('webhook.form.urlPlaceholder')" maxlength="512" />
          <p class="form-tip">{{ t('webhook.form.urlHint') }}</p>
        </el-form-item>
        <el-form-item :label="t('webhook.form.eventTypes')" prop="eventTypes">
          <div class="event-picker">
            <el-check-tag
              v-for="opt in eventOptions"
              :key="opt.value"
              :checked="form.eventTypes.includes(opt.value)"
              class="event-picker__item"
              @change="toggleEvent(opt.value)"
            >
              {{ opt.label }}
            </el-check-tag>
          </div>
        </el-form-item>
        <el-form-item v-if="formEditingId" :label="t('webhook.form.status')" prop="status">
          <el-switch v-model="form.status" :active-value="1" :inactive-value="0" />
        </el-form-item>
        <el-form-item :label="t('webhook.form.description')" prop="description">
          <el-input
            v-model="form.description"
            type="textarea"
            :rows="2"
            maxlength="255"
            show-word-limit
            :placeholder="t('webhook.form.descriptionPlaceholder')"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="formVisible = false">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="submitForm">{{ t('common.confirm') }}</el-button>
      </template>
    </el-dialog>

    <!-- 一次性密钥 -->
    <el-dialog v-model="secretVisible" :title="secretTitle" width="600px">
      <el-alert :title="t('webhook.secret.tip')" type="warning" show-icon :closable="false" class="secret__alert" />
      <el-form label-width="110px" class="secret__form">
        <el-form-item :label="t('webhook.secret.name')">
          <span>{{ secretData.name }}</span>
        </el-form-item>
        <el-form-item :label="t('webhook.secret.secret')">
          <div class="secret__row">
            <span class="mono secret__value">{{ secretData.secret }}</span>
            <el-button size="small" @click="copySecret">{{ t('webhook.action.copy') }}</el-button>
          </div>
        </el-form-item>
        <el-form-item :label="t('webhook.secret.last4')">
          <code class="mono">{{ secretData.secretLast4 }}</code>
        </el-form-item>
      </el-form>
      <p class="secret__warning">{{ t('webhook.secret.warning') }}</p>
      <template #footer>
        <el-button type="primary" @click="secretVisible = false">{{ t('webhook.action.close') }}</el-button>
      </template>
    </el-dialog>

    <!-- 投递日志 / 事件流水 -->
    <el-drawer v-model="drawerVisible" :title="drawerTitle" size="960px" destroy-on-close>
      <p class="drawer__tip">{{ t('webhook.drawer.eventHint') }}</p>
      <el-tabs v-model="drawerTab" @tab-change="onTabChange">
        <el-tab-pane :label="t('webhook.drawer.tabDeliveries')" name="deliveries">
          <div class="drawer__filters">
            <el-select
              v-model="deliveryQuery.status"
              clearable
              :placeholder="t('webhook.drawer.filterStatus')"
              class="drawer__select"
              @change="reloadDeliveries()"
            >
              <el-option
                v-for="status in DELIVERY_STATUS_OPTIONS"
                :key="status"
                :label="t(`webhook.deliveryStatus.${status}`)"
                :value="status"
              />
            </el-select>
            <el-select
              v-model="deliveryQuery.eventType"
              clearable
              :placeholder="t('webhook.drawer.filterEvent')"
              class="drawer__select"
              @change="reloadDeliveries()"
            >
              <el-option v-for="opt in eventOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
            </el-select>
            <el-button :icon="Refresh" :loading="deliveryLoading" @click="loadDeliveries()">
              {{ t('webhook.action.refresh') }}
            </el-button>
          </div>

          <el-table v-loading="deliveryLoading" :data="deliveryRows" size="small" row-key="id" class="grid-table">
            <el-table-column :label="t('webhook.drawer.col.eventType')" min-width="150">
              <template #default="{ row }">{{ eventLabel(row.eventType) }}</template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.status')" width="110" align="center">
              <template #default="{ row }">
                <el-tag :type="deliveryTagType(row.status)" size="small" effect="plain">
                  {{ t(`webhook.deliveryStatus.${row.status}`) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.aggregate')" min-width="180">
              <template #default="{ row }">
                <div class="aggregate-cell">
                  <span>{{ row.aggregateType ?? '—' }}</span>
                  <code v-if="row.aggregateId" class="mono">{{ row.aggregateId }}</code>
                </div>
              </template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.attempt')" width="90" align="center">
              <template #default="{ row }">{{ row.attemptCount }}</template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.responseStatus')" width="100" align="center">
              <template #default="{ row }">{{ row.responseStatus ?? '—' }}</template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.latency')" width="100" align="center">
              <template #default="{ row }">{{ row.latencyMs ?? '—' }}</template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.nextRetryAt')" width="150">
              <template #default="{ row }">{{ formatDateTime(row.nextRetryAt) }}</template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.createdAt')" width="150">
              <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.lastError')" min-width="200">
              <template #default="{ row }">
                <span class="error-cell">{{ row.lastError || '—' }}</span>
              </template>
            </el-table-column>
            <el-table-column :label="t('webhook.column.actions')" width="90" fixed="right">
              <template #default="{ row }">
                <el-button
                  v-if="canManage && row.status !== 'SUCCESS'"
                  link
                  type="primary"
                  :loading="retryingId === row.id"
                  @click="handleRetry(row)"
                >
                  {{ t('webhook.action.retry') }}
                </el-button>
                <span v-else class="muted">—</span>
              </template>
            </el-table-column>
          </el-table>

          <div class="pager">
            <el-pagination
              v-model:current-page="deliveryQuery.page"
              :page-size="deliveryQuery.pageSize"
              :total="deliveryTotal"
              layout="total, prev, pager, next"
              background
              @current-change="loadDeliveries()"
            />
          </div>
        </el-tab-pane>

        <el-tab-pane :label="t('webhook.drawer.tabEvents')" name="events">
          <div class="drawer__filters">
            <el-select
              v-model="eventQuery.eventType"
              clearable
              :placeholder="t('webhook.drawer.filterEvent')"
              class="drawer__select"
              @change="reloadEvents()"
            >
              <el-option v-for="opt in eventOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
            </el-select>
            <el-input
              v-model="eventQuery.aggregateType"
              clearable
              placeholder="aggregateType"
              class="drawer__select"
              @keyup.enter="reloadEvents()"
              @clear="reloadEvents()"
            />
            <el-input
              v-model="eventQuery.aggregateId"
              clearable
              placeholder="aggregateId (UUID)"
              class="drawer__select"
              @keyup.enter="reloadEvents()"
              @clear="reloadEvents()"
            />
            <el-button type="primary" :icon="Search" @click="reloadEvents()">
              {{ t('webhook.action.search') }}
            </el-button>
            <el-button :icon="Refresh" :loading="eventLoading" @click="loadEvents()">
              {{ t('webhook.action.refresh') }}
            </el-button>
          </div>

          <el-table v-loading="eventLoading" :data="eventRows" size="small" row-key="id" class="grid-table">
            <el-table-column :label="t('webhook.drawer.col.eventType')" min-width="160">
              <template #default="{ row }">{{ eventLabel(row.eventType) }}</template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.aggregate')" min-width="180">
              <template #default="{ row }">
                <div class="aggregate-cell">
                  <span>{{ row.aggregateType }}</span>
                  <code class="mono">{{ row.aggregateId }}</code>
                </div>
              </template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.deliveryCount')" width="100" align="center">
              <template #default="{ row }">{{ row.deliveryCount }}</template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.occurredAt')" width="160">
              <template #default="{ row }">{{ formatDateTime(row.occurredAt, true) }}</template>
            </el-table-column>
            <el-table-column :label="t('webhook.drawer.col.eventId')" min-width="290">
              <template #default="{ row }">
                <code class="mono">{{ row.id }}</code>
              </template>
            </el-table-column>
          </el-table>

          <div class="pager">
            <el-pagination
              v-model:current-page="eventQuery.page"
              :page-size="eventQuery.pageSize"
              :total="eventTotal"
              layout="total, prev, pager, next"
              background
              @current-change="loadEvents()"
            />
          </div>
        </el-tab-pane>
      </el-tabs>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus';
import { Plus, Refresh, Search } from '@element-plus/icons-vue';
import {
  WEBHOOK_DELIVERY_STATUSES,
  WEBHOOK_EVENT_LABELS,
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_SUBSCRIBABLE_EVENT_TYPES,
  type WebhookDeliveryStatus,
  type WebhookSubscribableEventType,
} from '@em/shared';
import { webhookApi } from '@/api/webhook';
import type {
  OutboxEventView,
  WebhookDeliveryView,
  WebhookSubscriptionView,
} from '@/api/webhook';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { formatDateTime } from '@/utils/datetime';

/** 投递状态筛选顺序（与后端枚举一致） */
const DELIVERY_STATUS_OPTIONS: readonly WebhookDeliveryStatus[] = WEBHOOK_DELIVERY_STATUSES;

const { t } = useI18n();
const appStore = useAppStore();
const authStore = useAuthStore();

const canManage = computed(() => authStore.hasPermission('system:webhook:manage'));

const rows = ref<WebhookSubscriptionView[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(10);
const keyword = ref('');
const filterStatus = ref<number | undefined>();
const filterEvent = ref<string | undefined>();
const loading = ref(false);
const loadError = ref('');
const enabledCount = computed(() => rows.value.filter((row) => row.status === 1).length);

/** 事件名按界面语言取（口径同 shared 的三语标签） */
function eventLabel(type: string): string {
  const def = WEBHOOK_EVENT_LABELS[type as WebhookSubscribableEventType];
  if (!def) return type;
  const lang = String(appStore.locale ?? 'zh-CN');
  if (lang.startsWith('vi')) return def.vi;
  if (lang.startsWith('en')) return def.en;
  return def.zh;
}

const eventOptions = computed(() =>
  WEBHOOK_SUBSCRIBABLE_EVENT_TYPES.map((type) => ({ value: type, label: eventLabel(type) })),
);

function deliveryTagType(status: WebhookDeliveryStatus): 'success' | 'warning' | 'danger' | 'info' | 'primary' {
  if (status === 'SUCCESS') return 'success';
  if (status === 'FAILED') return 'warning';
  if (status === 'DEAD') return 'danger';
  if (status === 'SENDING') return 'primary';
  return 'info';
}

async function loadList(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await webhookApi.list({
      keyword: keyword.value.trim() || undefined,
      status: filterStatus.value,
      eventType: filterEvent.value || undefined,
      page: page.value,
      pageSize: pageSize.value,
    });
    rows.value = result.items;
    total.value = result.total;
  } catch (error) {
    rows.value = [];
    total.value = 0;
    loadError.value = (error as Error).message || t('common.unknownError');
  } finally {
    loading.value = false;
  }
}

function reload(): void {
  page.value = 1;
  void loadList();
}

/* ------------------------------ 新建 / 编辑 ------------------------------ */

const formVisible = ref(false);
const formEditingId = ref<string | null>(null);
const saving = ref(false);
const formRef = ref<FormInstance>();
const form = reactive({
  name: '',
  url: '',
  eventTypes: [] as string[],
  status: 1,
  description: '',
});

const formRules = computed<FormRules>(() => ({
  name: [
    { required: true, message: t('webhook.validation.nameRequired'), trigger: 'blur' },
    { min: 2, max: 120, message: t('webhook.validation.nameRequired'), trigger: 'blur' },
  ],
  url: [
    { required: true, message: t('webhook.validation.urlRequired'), trigger: 'blur' },
    {
      pattern: /^https?:\/\//i,
      message: t('webhook.validation.urlInvalid'),
      trigger: 'blur',
    },
  ],
  eventTypes: [
    {
      required: true,
      type: 'array' as const,
      min: 1,
      message: t('webhook.validation.eventRequired'),
      trigger: 'change',
    },
  ],
}));

function openForm(row?: WebhookSubscriptionView): void {
  formEditingId.value = row?.id ?? null;
  form.name = row?.name ?? '';
  form.url = row?.url ?? '';
  form.eventTypes = row?.eventTypes ? [...row.eventTypes] : [...WEBHOOK_EVENT_TYPES];
  form.status = row?.status ?? 1;
  form.description = row?.description ?? '';
  formVisible.value = true;
}

function toggleEvent(value: string): void {
  const index = form.eventTypes.indexOf(value);
  if (index >= 0) form.eventTypes.splice(index, 1);
  else form.eventTypes.push(value);
}

async function submitForm(): Promise<void> {
  const instance = formRef.value;
  if (!instance) return;
  const valid = await instance.validate().catch(() => false);
  if (!valid) return;
  saving.value = true;
  try {
    if (formEditingId.value) {
      await webhookApi.update(formEditingId.value, {
        name: form.name.trim(),
        url: form.url.trim(),
        eventTypes: form.eventTypes,
        status: form.status,
        description: form.description.trim() || undefined,
      });
      ElMessage.success(t('common.save') + ' ✓');
    } else {
      const created = await webhookApi.create({
        name: form.name.trim(),
        url: form.url.trim(),
        eventTypes: form.eventTypes,
        description: form.description.trim() || undefined,
      });
      secretData.value = {
        name: created.name,
        secret: created.secret,
        secretLast4: created.secretLast4,
      };
      secretMode.value = 'create';
      secretVisible.value = true;
    }
    formVisible.value = false;
    await loadList();
  } finally {
    saving.value = false;
  }
}

/* ------------------------------ 一次性密钥 ------------------------------ */

const secretVisible = ref(false);
const secretMode = ref<'create' | 'rotate'>('create');
const secretData = ref({ name: '', secret: '', secretLast4: '' });
const secretTitle = computed(() =>
  secretMode.value === 'create'
    ? t('webhook.secret.createTitle')
    : t('webhook.secret.rotateTitle'),
);

async function copySecret(): Promise<void> {
  try {
    await navigator.clipboard.writeText(secretData.value.secret);
    ElMessage.success(t('webhook.copied'));
  } catch {
    ElMessage.warning(t('webhook.secret.copyFailed'));
  }
}

async function handleRotate(row: WebhookSubscriptionView): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    t('webhook.rotate.confirm', { name: row.name }),
    t('common.tip'),
    { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
  ).catch(() => false);
  if (!confirmed) return;
  const rotated = await webhookApi.rotateSecret(row.id);
  secretData.value = { name: rotated.name, secret: rotated.secret, secretLast4: rotated.secretLast4 };
  secretMode.value = 'rotate';
  secretVisible.value = true;
  await loadList();
}

/* ------------------------------ 状态与测试 ------------------------------ */

async function handleToggleStatus(row: WebhookSubscriptionView): Promise<void> {
  const nextStatus = row.status === 1 ? 0 : 1;
  const confirmed = await ElMessageBox.confirm(
    nextStatus === 0
      ? t('webhook.disable.confirm', { name: row.name })
      : t('webhook.enable.confirm', { name: row.name }),
    t('common.tip'),
    { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
  ).catch(() => false);
  if (!confirmed) return;
  if (nextStatus === 0) {
    await webhookApi.disable(row.id);
  } else {
    await webhookApi.update(row.id, { status: 1 });
  }
  ElMessage.success(nextStatus === 0 ? t('webhook.disable.success') : t('webhook.enable.success'));
  await loadList();
}

const testingId = ref<string | null>(null);

async function handleTest(row: WebhookSubscriptionView): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    t('webhook.test.confirm', { name: row.name }),
    t('common.tip'),
    { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
  ).catch(() => false);
  if (!confirmed) return;
  testingId.value = row.id;
  try {
    const result = await webhookApi.sendTest(row.id);
    const ok = result.responseStatus !== null && result.responseStatus >= 200 && result.responseStatus < 300;
    if (ok) {
      ElMessage.success(
        t('webhook.test.success', {
          status: result.responseStatus,
          latency: result.latencyMs ?? '—',
        }),
      );
    } else {
      ElMessage.error(
        t('webhook.test.failed', {
          reason: result.responseStatus
            ? `HTTP ${result.responseStatus}${result.lastError ? ` · ${result.lastError}` : ''}`
            : t('webhook.test.noResponse'),
        }),
      );
    }
  } finally {
    testingId.value = null;
  }
}

/* --------------------------- 投递日志 / 事件流水 --------------------------- */

const drawerVisible = ref(false);
const drawerTab = ref<'deliveries' | 'events'>('deliveries');
const drawerRow = ref<WebhookSubscriptionView | null>(null);
const drawerTitle = computed(() =>
  drawerRow.value ? t('webhook.drawer.title', { name: drawerRow.value.name }) : '',
);

const deliveryRows = ref<WebhookDeliveryView[]>([]);
const deliveryTotal = ref(0);
const deliveryLoading = ref(false);
const retryingId = ref<string | null>(null);
const deliveryQuery = reactive({
  status: '' as WebhookDeliveryStatus | '',
  eventType: '',
  page: 1,
  pageSize: 10,
});

const eventRows = ref<OutboxEventView[]>([]);
const eventTotal = ref(0);
const eventLoading = ref(false);
const eventQuery = reactive({
  eventType: '',
  aggregateType: '',
  aggregateId: '',
  page: 1,
  pageSize: 10,
});

function openDeliveries(row: WebhookSubscriptionView): void {
  drawerRow.value = row;
  drawerTab.value = 'deliveries';
  deliveryQuery.status = '';
  deliveryQuery.eventType = '';
  deliveryQuery.page = 1;
  eventQuery.eventType = '';
  eventQuery.aggregateType = '';
  eventQuery.aggregateId = '';
  eventQuery.page = 1;
  drawerVisible.value = true;
  void loadDeliveries();
}

function onTabChange(): void {
  if (drawerTab.value === 'events' && eventRows.value.length === 0) void loadEvents();
}

async function loadDeliveries(): Promise<void> {
  const row = drawerRow.value;
  if (!row) return;
  deliveryLoading.value = true;
  try {
    const result = await webhookApi.deliveries(row.id, {
      status: deliveryQuery.status || undefined,
      eventType: deliveryQuery.eventType || undefined,
      page: deliveryQuery.page,
      pageSize: deliveryQuery.pageSize,
    });
    deliveryRows.value = result.items;
    deliveryTotal.value = result.total;
  } catch {
    deliveryRows.value = [];
    deliveryTotal.value = 0;
  } finally {
    deliveryLoading.value = false;
  }
}

function reloadDeliveries(): void {
  deliveryQuery.page = 1;
  void loadDeliveries();
}

async function loadEvents(): Promise<void> {
  eventLoading.value = true;
  try {
    const result = await webhookApi.events({
      eventType: eventQuery.eventType || undefined,
      aggregateType: eventQuery.aggregateType.trim() || undefined,
      aggregateId: eventQuery.aggregateId.trim() || undefined,
      page: eventQuery.page,
      pageSize: eventQuery.pageSize,
    });
    eventRows.value = result.items;
    eventTotal.value = result.total;
  } catch {
    eventRows.value = [];
    eventTotal.value = 0;
  } finally {
    eventLoading.value = false;
  }
}

function reloadEvents(): void {
  eventQuery.page = 1;
  void loadEvents();
}

async function handleRetry(row: WebhookDeliveryView): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    t('webhook.drawer.retryConfirm'),
    t('common.tip'),
    { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') },
  ).catch(() => false);
  if (!confirmed) return;
  retryingId.value = row.id;
  try {
    const result = await webhookApi.retryDelivery(row.id);
    if (result.status === 'SUCCESS') {
      ElMessage.success(t('webhook.drawer.retrySuccess'));
    } else {
      ElMessage.warning(
        t('webhook.drawer.retryFailed', { status: t(`webhook.deliveryStatus.${result.status}`) }),
      );
    }
    await loadDeliveries();
  } finally {
    retryingId.value = null;
  }
}

onMounted(() => {
  void loadList();
});
</script>

<style scoped>
.page__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.page__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--fk-text-strong, #1f2d3d);
}

.page__subtitle {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--fk-text-muted, #8492a6);
}

.page__alert {
  margin-bottom: 12px;
}

.action-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.action-bar__search {
  width: 260px;
}

.action-bar__select {
  width: 168px;
}

.grid-table {
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
}

.mono {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  color: #475669;
  word-break: break-all;
}

.name-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.name-cell__text {
  font-weight: 600;
  color: #1f2d3d;
}

.name-cell__desc {
  font-size: 12px;
  color: #8492a6;
}

.event-tag {
  margin: 2px 4px 2px 0;
}

.event-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.event-picker__item {
  margin-right: 0;
}

.form-tip {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--fk-text-muted, #8492a6);
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.secret__alert {
  margin-bottom: 12px;
}

.secret__form {
  margin-top: 4px;
}

.secret__row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.secret__value {
  padding: 4px 8px;
  background: #f5f7fa;
  border-radius: 4px;
  word-break: break-all;
}

.secret__warning {
  margin: 0;
  font-size: 12px;
  color: #e6a23c;
}

.drawer__tip {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--fk-text-muted, #8492a6);
}

.drawer__filters {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.drawer__select {
  width: 190px;
}

.aggregate-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.error-cell {
  font-size: 12px;
  color: #f56c6c;
  word-break: break-all;
}

.muted {
  color: #c0c4cc;
}
</style>