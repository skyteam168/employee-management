<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus';
import { ArrowDown, Brush, Document, Expand, Fold, Moon, Sunny } from '@element-plus/icons-vue';
import type { AppLocale } from '@em/shared';
import authApi from '@/api/auth';
import { SUPPORTED_LOCALES } from '@/locales';
import { resetMenuRoutes } from '@/router';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { useTagsStore } from '@/stores/tags';
import { PRIMARY_PRESETS, useThemeStore } from '@/stores/theme';
import { groupMenus } from '@/utils/menu';

const app = useAppStore();
const auth = useAuthStore();
const tabs = useTagsStore();
const theme = useThemeStore();
const router = useRouter();
const { t } = useI18n();

const collapsed = computed(() => app.sidebarCollapsed);

/* 主题（M6-25） */
const themeTitle = computed(() => (theme.isDark ? t('theme.switchToLight') : t('theme.switchToDark')));

function pickPrimary(value: string | null): void {
  if (value) theme.setPrimary(value);
}

function changeMode(value: string | number | boolean | undefined): void {
  if (value === 'light' || value === 'dark' || value === 'system') theme.setMode(value);
}

const scopeLabel = computed(() => {
  if (auth.dataScope === 'ALL') return t('layout.allData');
  if (auth.dataScope === 'DEPT') return t('layout.deptScope');
  return t('layout.selfScope');
});

const roleNames = computed(() =>
  auth.roles.map((role) => {
    if (app.locale === 'vi-VN') return role.nameVi || role.nameZh;
    if (app.locale === 'en-US') return role.nameEn || role.nameZh;
    return role.nameZh;
  }),
);

const currentMenuLabel = computed(() => {
  const name = String(router.currentRoute.value.name ?? '');
  if (!name || name === 'Dashboard') return '';
  const group = groupMenus(auth.menus).find((item) => item.items.some((menu) => menu.code === name));
  return group?.label ?? '';
});

const profileVisible = ref(false);
const passwordVisible = ref(false);
const passwordFormRef = ref<FormInstance>();
const passwordSubmitting = ref(false);
const passwordForm = reactive({ oldPassword: '', newPassword: '', confirmPassword: '' });

const passwordRules = computed<FormRules>(() => ({
  oldPassword: [{ required: true, message: t('login.password'), trigger: 'blur' }],
  newPassword: [
    { required: true, message: t('login.password'), trigger: 'blur' },
    { min: 8, message: t('common.passwordRule'), trigger: 'blur' },
  ],
  confirmPassword: [
    { required: true, message: t('login.password'), trigger: 'blur' },
    {
      validator: (_rule, value: string, callback: (error?: Error) => void) => {
        if (value !== passwordForm.newPassword) callback(new Error(t('common.passwordMismatch')));
        else callback();
      },
      trigger: 'blur',
    },
  ],
}));

function changeLocale(locale: AppLocale): void {
  app.setLocale(locale);
}

const elLocaleLabel = computed(
  () => SUPPORTED_LOCALES.find((item) => item.value === app.locale)?.label ?? '',
);

async function handleLogout(): Promise<void> {
  try {
    await ElMessageBox.confirm(t('layout.logoutConfirmText'), t('layout.logoutConfirmTitle'), {
      confirmButtonText: t('common.ok'),
      cancelButtonText: t('common.cancel'),
      type: 'warning',
    });
  } catch {
    return;
  }
  await auth.logout();
  tabs.reset();
  resetMenuRoutes();
  ElMessage.success(t('layout.logoutDone'));
  await router.replace('/login');
}

async function submitPassword(): Promise<void> {
  if (!passwordFormRef.value) return;
  const valid = await passwordFormRef.value.validate().catch(() => false);
  if (!valid) return;
  passwordSubmitting.value = true;
  try {
    await authApi.changePassword({
      oldPassword: passwordForm.oldPassword,
      newPassword: passwordForm.newPassword,
    });
    ElMessage.success(t('common.passwordChanged'));
    passwordVisible.value = false;
    await auth.logout();
    tabs.reset();
    await router.replace('/login');
  } catch {
    // 错误提示由 http 拦截器统一处理
  } finally {
    passwordSubmitting.value = false;
  }
}
</script>

<template>
  <header class="app-header">
    <button class="header-icon-btn" type="button" :title="t('common.tip')" @click="app.toggleSidebar()">
      <el-icon v-if="!collapsed"><Fold /></el-icon>
      <el-icon v-else><Expand /></el-icon>
    </button>

    <el-breadcrumb separator="/">
      <el-breadcrumb-item :to="{ path: '/dashboard' }">{{ t('layout.home') }}</el-breadcrumb-item>
      <el-breadcrumb-item v-if="currentMenuLabel">{{ currentMenuLabel }}</el-breadcrumb-item>
    </el-breadcrumb>

    <div class="header-spacer" />

    <!-- 作答端入口（M3-05）：不出菜单，任何登录用户都可点进「我的考试」 -->
    <el-button link type="primary" :icon="Document" @click="router.push('/exam/my')">
      {{ t('examAttempt.mine.title') }}
    </el-button>

    <!-- 主题：明暗切换 + 主色（M6-25） -->
    <button class="header-icon-btn" type="button" :title="themeTitle" @click="theme.toggleDark()">
      <el-icon>
        <Sunny v-if="theme.isDark" />
        <Moon v-else />
      </el-icon>
    </button>

    <el-popover placement="bottom-end" :width="236" trigger="click" popper-class="theme-popper">
      <template #reference>
        <button class="header-icon-btn" type="button" :title="t('theme.primary')">
          <el-icon><Brush /></el-icon>
        </button>
      </template>
      <div class="theme-panel">
        <p class="theme-panel-title">{{ t('theme.mode') }}</p>
        <el-radio-group :model-value="theme.mode" size="small" @change="changeMode">
          <el-radio-button value="light">{{ t('theme.light') }}</el-radio-button>
          <el-radio-button value="dark">{{ t('theme.dark') }}</el-radio-button>
          <el-radio-button value="system">{{ t('theme.system') }}</el-radio-button>
        </el-radio-group>

        <p class="theme-panel-title">{{ t('theme.primary') }}</p>
        <div class="swatch-grid">
          <button
            v-for="preset in PRIMARY_PRESETS"
            :key="preset.value"
            class="swatch"
            :class="{ active: theme.primary === preset.value }"
            :style="{ background: preset.value }"
            :title="t(`theme.presets.${preset.key}`)"
            type="button"
            @click="theme.setPrimary(preset.value)"
          />
        </div>

        <div class="theme-custom">
          <span>{{ t('theme.custom') }}</span>
          <el-color-picker :model-value="theme.primary" size="small" @change="pickPrimary" />
        </div>
      </div>
    </el-popover>

    <!-- 语言切换：三语持久化（rule.md §8） -->
    <el-dropdown trigger="click" @command="changeLocale">
      <button class="header-icon-btn header-locale-btn" type="button" :title="t('layout.language')">
        <span>{{ elLocaleLabel }}</span>
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item
            v-for="item in SUPPORTED_LOCALES"
            :key="item.value"
            :command="item.value"
            :disabled="item.value === app.locale"
          >
            {{ item.label }}
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>

    <!-- 用户菜单 -->
    <el-dropdown trigger="click">
      <div class="header-user">
        <div class="avatar">{{ (auth.displayName || '?').slice(0, 1).toUpperCase() }}</div>
        <div class="meta">
          <strong>{{ auth.displayName }}</strong>
          <span>{{ roleNames.join(' / ') || '-' }}</span>
        </div>
        <el-icon style="color: var(--fk-text-muted)"><ArrowDown /></el-icon>
      </div>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item @click="profileVisible = true">{{ t('layout.profile') }}</el-dropdown-item>
          <el-dropdown-item @click="passwordVisible = true">
            {{ t('layout.changePassword') }}
          </el-dropdown-item>
          <el-dropdown-item divided @click="handleLogout">{{ t('common.logout') }}</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </header>

  <!-- 个人信息 -->
  <el-dialog v-model="profileVisible" :title="t('layout.profile')" width="420px">
    <el-descriptions :column="1" border size="small">
      <el-descriptions-item :label="t('login.username')">{{ auth.user?.username }}</el-descriptions-item>
      <el-descriptions-item :label="t('layout.profile')">{{ auth.displayName }}</el-descriptions-item>
      <el-descriptions-item :label="t('layout.roles')">
        <el-tag v-for="name in roleNames" :key="name" size="small" style="margin-right: 6px">
          {{ name }}
        </el-tag>
      </el-descriptions-item>
      <el-descriptions-item :label="t('layout.scope')">{{ scopeLabel }}</el-descriptions-item>
      <el-descriptions-item :label="t('layout.permissions')">
        {{ auth.permissions.size }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('layout.scopedDepts')">
        {{ auth.user?.scopedDeptIds?.length ?? '-' }}
      </el-descriptions-item>
    </el-descriptions>
    <template #footer>
      <el-button @click="profileVisible = false">{{ t('common.close') }}</el-button>
    </template>
  </el-dialog>

  <!-- 修改密码 -->
  <el-dialog v-model="passwordVisible" :title="t('layout.changePassword')" width="420px">
    <el-form
      ref="passwordFormRef"
      :model="passwordForm"
      :rules="passwordRules"
      :validate-on-rule-change="false"
      label-width="110px"
    >
      <el-form-item :label="t('common.oldPassword')" prop="oldPassword">
        <el-input v-model="passwordForm.oldPassword" type="password" show-password autocomplete="current-password" />
      </el-form-item>
      <el-form-item :label="t('common.newPassword')" prop="newPassword">
        <el-input v-model="passwordForm.newPassword" type="password" show-password autocomplete="new-password" />
      </el-form-item>
      <el-form-item :label="t('common.confirmPassword')" prop="confirmPassword">
        <el-input v-model="passwordForm.confirmPassword" type="password" show-password autocomplete="new-password" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="passwordVisible = false">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="passwordSubmitting" @click="submitPassword">
        {{ t('common.save') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.theme-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.theme-panel-title {
  margin: 4px 0 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--fk-text-muted);
}

.swatch-grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 6px;
}

.swatch {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 7px;
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.swatch:hover {
  transform: translateY(-1px);
  box-shadow: 0 3px 8px rgba(0, 0, 0, 0.18);
}

.swatch.active {
  border-color: var(--fk-surface);
  box-shadow: 0 0 0 2px var(--fk-blue);
}

.theme-custom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 4px;
  font-size: 12px;
  color: var(--fk-text-muted);
  border-top: 1px solid var(--fk-border);
}
</style>