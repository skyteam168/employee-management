<script setup lang="ts">
/**
 * 登录页（M6-25 重做）
 * 布局参考猎聘：柔和背景 + 居中双栏卡片（左品牌/卖点，右表单），
 * 右上角保留语言切换与明暗主题切换；暗色下整体跟随主题变量。
 */
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { ChatLineSquare, DocumentChecked, Lock, Moon, Sunny, User } from '@element-plus/icons-vue';
import type { AppLocale } from '@em/shared';
import { SUPPORTED_LOCALES } from '@/locales';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';
import { getRememberedUsername, setRememberedUsername } from '@/utils/token';

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const app = useAppStore();
const auth = useAuthStore();
const theme = useThemeStore();

const formRef = ref<FormInstance>();
const loading = ref(false);
const remembered = getRememberedUsername();
const form = reactive({
  username: remembered,
  password: '',
  remember: !!remembered,
});

const rules = computed<FormRules>(() => ({
  username: [{ required: true, message: t('login.required'), trigger: 'blur' }],
  password: [{ required: true, message: t('login.required'), trigger: 'blur' }],
}));

const year = new Date().getFullYear();

/** 卖点：标题 + 描述，均走三语词条 */
const features = computed(() => [
  { key: 'scope', icon: Lock, title: t('login.featuresTitle.scope'), desc: t('login.features.scope') },
  { key: 'lang', icon: ChatLineSquare, title: t('login.featuresTitle.lang'), desc: t('login.features.lang') },
  { key: 'audit', icon: DocumentChecked, title: t('login.featuresTitle.audit'), desc: t('login.features.audit') },
]);

const themeTitle = computed(() => (theme.isDark ? t('theme.switchToLight') : t('theme.switchToDark')));

function changeLocale(locale: AppLocale): void {
  app.setLocale(locale);
}

async function submit(): Promise<void> {
  if (!formRef.value) return;
  const valid = await formRef.value.validate().catch(() => false);
  if (!valid) return;
  loading.value = true;
  try {
    await auth.login(form.username.trim(), form.password);
    setRememberedUsername(form.remember ? form.username.trim() : '');
    ElMessage.success(t('login.success'));
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
    await router.replace(redirect.startsWith('/') ? redirect : '/');
  } catch (error) {
    ElMessage.error((error as Error).message || t('common.unknownError'));
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="login-page">
    <!-- 背景：柔光 + 细网格，暗色下自动降亮度 -->
    <div class="bg-glow bg-glow-a" aria-hidden="true" />
    <div class="bg-glow bg-glow-b" aria-hidden="true" />
    <div class="bg-grid" aria-hidden="true" />

    <div class="login-toolbar">
      <button class="tool-btn" type="button" :title="themeTitle" @click="theme.toggleDark()">
        <el-icon :size="16">
          <Sunny v-if="theme.isDark" />
          <Moon v-else />
        </el-icon>
      </button>
      <el-dropdown trigger="click" @command="changeLocale">
        <button class="tool-btn tool-btn-text" type="button">
          {{ SUPPORTED_LOCALES.find((item) => item.value === app.locale)?.label }}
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
    </div>

    <main class="login-shell">
      <!-- 左：品牌与卖点 -->
      <section class="login-intro">
        <div class="intro-brand">
          <div class="brand-mark">FK</div>
          <div class="brand-name">
            <strong>{{ t('login.brand') }}</strong>
            <span>{{ t('login.title') }}</span>
          </div>
        </div>

        <p class="intro-sub">{{ t('login.subtitle') }}</p>

        <ul class="feature-list">
          <li v-for="item in features" :key="item.key">
            <span class="feature-icon">
              <el-icon :size="16"><component :is="item.icon" /></el-icon>
            </span>
            <div class="feature-text">
              <strong>{{ item.title }}</strong>
              <span>{{ item.desc }}</span>
            </div>
          </li>
        </ul>

        <p class="intro-slogan">{{ t('login.slogan') }}</p>
      </section>

      <!-- 右：登录表单 -->
      <section class="login-form-panel">
        <header class="form-head">
          <h1>{{ t('login.welcomeTitle') }}</h1>
          <p>{{ t('login.welcome') }}</p>
        </header>

        <el-form
          ref="formRef"
          :model="form"
          :rules="rules"
          :validate-on-rule-change="false"
          label-position="top"
          size="large"
          class="login-form"
          @keyup.enter="submit"
        >
          <el-form-item :label="t('login.username')" prop="username">
            <el-input
              v-model="form.username"
              :placeholder="t('login.usernamePlaceholder')"
              :prefix-icon="User"
              autocomplete="username"
              clearable
            />
          </el-form-item>
          <el-form-item :label="t('login.password')" prop="password">
            <el-input
              v-model="form.password"
              type="password"
              :placeholder="t('login.passwordPlaceholder')"
              :prefix-icon="Lock"
              autocomplete="current-password"
              show-password
            />
          </el-form-item>

          <div class="form-row">
            <el-checkbox v-model="form.remember">{{ t('login.remember') }}</el-checkbox>
            <span class="build-tag">{{ t('login.helpHint') }}</span>
          </div>

          <el-button type="primary" class="submit-btn" :loading="loading" @click="submit">
            {{ loading ? t('login.submitting') : t('login.submit') }}
          </el-button>
        </el-form>

        <p class="form-foot">{{ t('login.footer', { year }) }}</p>
      </section>
    </main>
  </div>
</template>

<style scoped>
.login-page {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  padding: 48px 24px;
  overflow: hidden;
  background: var(--fk-bg);
  transition: background-color 0.2s ease;
}

/* 背景柔光：主色跟随主题（猎聘式浅灰底上的两团柔光） */
.bg-glow {
  position: absolute;
  border-radius: 50%;
  filter: blur(90px);
  pointer-events: none;
  background: var(--fk-blue);
  opacity: 0.16;
  transition: opacity 0.3s ease;
}

html.dark .bg-glow {
  opacity: 0.26;
}

.bg-glow-a {
  top: -160px;
  right: -120px;
  width: 520px;
  height: 520px;
}

.bg-glow-b {
  bottom: -220px;
  left: -140px;
  width: 560px;
  height: 560px;
  opacity: 0.1;
}

html.dark .bg-glow-b {
  opacity: 0.18;
}

.bg-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(to right, rgba(120, 140, 180, 0.08) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(120, 140, 180, 0.08) 1px, transparent 1px);
  background-size: 44px 44px;
  mask-image: radial-gradient(70% 60% at 50% 45%, #000 20%, transparent 78%);
}

.login-toolbar {
  position: absolute;
  top: 20px;
  right: 24px;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 4px;
}

.tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  min-width: 32px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--fk-text-muted);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.tool-btn:hover {
  background: var(--fk-surface);
  border-color: var(--fk-border);
  color: var(--fk-blue);
}

.tool-btn-text {
  font-size: 12px;
}

/* 主卡片：左灰白品牌区 + 右表单区 */
.login-shell {
  position: relative;
  z-index: 2;
  display: grid;
  grid-template-columns: 360px minmax(0, 1fr);
  width: 100%;
  max-width: 880px;
  min-height: 540px;
  overflow: hidden;
  background: var(--fk-surface);
  border: 1px solid var(--fk-border);
  border-radius: 20px;
  box-shadow: var(--fk-shadow-md);
}

.login-intro {
  display: flex;
  flex-direction: column;
  padding: 44px 36px 36px;
  background: var(--fk-bg-soft);
  border-right: 1px solid var(--fk-border);
}

.intro-brand {
  display: flex;
  align-items: center;
  gap: 12px;
}

.brand-mark {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--fk-blue);
  color: var(--fk-on-primary);
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.6px;
  box-shadow: 0 6px 16px rgba(6, 63, 142, 0.24);
}

.brand-name {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.brand-name strong {
  font-size: 17px;
  font-weight: 700;
  color: var(--fk-text);
}

.brand-name span {
  font-size: 12px;
  color: var(--fk-text-muted);
}

.intro-sub {
  margin: 18px 0 30px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--fk-text-muted);
}

.feature-list {
  display: flex;
  flex-direction: column;
  gap: 22px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.feature-list li {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.feature-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  border-radius: 10px;
  background: var(--fk-primary-soft);
  color: var(--fk-blue);
}

.feature-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-top: 1px;
}

.feature-text strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--fk-text);
}

.feature-text span {
  font-size: 12px;
  line-height: 1.6;
  color: var(--fk-text-muted);
}

.intro-slogan {
  margin: auto 0 0;
  padding-top: 28px;
  font-size: 12px;
  letter-spacing: 1.5px;
  color: var(--fk-text-muted);
  opacity: 0.8;
}

.login-form-panel {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 52px 56px 36px;
}

.form-head h1 {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  color: var(--fk-text);
}

.form-head p {
  margin: 8px 0 30px;
  font-size: 13px;
  color: var(--fk-text-muted);
}

.login-form :deep(.el-form-item) {
  margin-bottom: 20px;
}

.login-form :deep(.el-form-item__label) {
  padding-bottom: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--fk-text);
}

.login-form :deep(.el-input__wrapper) {
  height: 46px;
  border-radius: 10px;
}

.form-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0 0 22px;
}

.build-tag {
  font-size: 11px;
  color: var(--fk-text-muted);
}

.submit-btn {
  width: 100%;
  height: 46px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 1px;
  border-radius: 10px;
  background: var(--fk-blue);
  border-color: var(--fk-blue);
}

.submit-btn:hover,
.submit-btn:focus {
  background: var(--fk-blue-deep);
  border-color: var(--fk-blue-deep);
}

.form-foot {
  margin: 26px 0 0;
  font-size: 11px;
  text-align: center;
  color: var(--fk-text-muted);
  opacity: 0.85;
}

@media (max-width: 900px) {
  .login-page {
    padding: 32px 16px;
  }

  .login-shell {
    grid-template-columns: 1fr;
    min-height: 0;
    max-width: 440px;
  }

  .login-intro {
    padding: 28px 28px 8px;
    border-right: none;
    border-bottom: 1px solid var(--fk-border);
  }

  .feature-list,
  .intro-slogan {
    display: none;
  }

  .intro-sub {
    margin: 12px 0 16px;
  }

  .login-form-panel {
    padding: 28px 28px 24px;
  }

  .form-head p {
    margin-bottom: 22px;
  }
}
</style>