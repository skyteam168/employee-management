<!--
  作答端独立外壳（M3-05）：无侧边栏、无后台导航，平板竖屏也够用。
  只保留品牌、界面语言、当前用户与退出；倒计时与交卷在作答页自己的吸顶栏里。
-->
<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { ArrowLeft, SwitchButton } from '@element-plus/icons-vue';
import type { AppLocale } from '@em/shared';
import { SUPPORTED_LOCALES } from '@/locales';
import { resetMenuRoutes } from '@/router';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';

const { t } = useI18n();
const router = useRouter();
const app = useAppStore();
const auth = useAuthStore();

const localeLabel = computed(
  () => SUPPORTED_LOCALES.find((item) => item.value === app.locale)?.short ?? '',
);

function changeLocale(locale: AppLocale): void {
  app.setLocale(locale);
}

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
  resetMenuRoutes();
  ElMessage.success(t('layout.logoutDone'));
  await router.replace('/login');
}
</script>

<template>
  <div class="exam-shell">
    <header class="exam-shell__header">
      <div class="exam-shell__brand">
        <span class="exam-shell__logo">F</span>
        <div>
          <strong>Flyknit</strong>
          <span>{{ t('examAttempt.shell.tagline') }}</span>
        </div>
      </div>
      <div class="exam-shell__actions">
        <el-button link :icon="ArrowLeft" @click="router.push('/dashboard')">
          {{ t('examAttempt.shell.back') }}
        </el-button>
        <el-dropdown trigger="click" @command="changeLocale">
          <el-button link>{{ localeLabel }}</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-for="item in SUPPORTED_LOCALES" :key="item.value" :command="item.value">
                {{ item.label }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <span class="exam-shell__user">{{ auth.displayName }}</span>
        <el-button link :icon="SwitchButton" @click="handleLogout">{{ t('common.logout') }}</el-button>
      </div>
    </header>
    <main class="exam-shell__main">
      <router-view />
    </main>
  </div>
</template>

<style scoped>
.exam-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: #f5f7fa;
}

.exam-shell__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 18px;
  background: var(--fk-surface);
  border-bottom: 1px solid var(--el-border-color-light);
}

.exam-shell__brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.exam-shell__logo {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: var(--el-color-primary);
  color: #fff;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.exam-shell__brand div {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.exam-shell__brand strong {
  font-size: 15px;
}

.exam-shell__brand span {
  font-size: 12px;
  color: #909399;
}

.exam-shell__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.exam-shell__user {
  font-size: 13px;
  color: #606266;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.exam-shell__main {
  flex: 1;
  width: 100%;
  max-width: 1180px;
  margin: 0 auto;
  padding: 16px;
  box-sizing: border-box;
}

@media (max-width: 768px) {
  .exam-shell__main {
    padding: 10px;
  }

  .exam-shell__brand span,
  .exam-shell__user {
    display: none;
  }
}
</style>