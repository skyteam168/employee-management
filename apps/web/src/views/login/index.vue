<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { Lock, User } from '@element-plus/icons-vue';
import type { AppLocale } from '@em/shared';
import { SUPPORTED_LOCALES } from '@/locales';
import { useAppStore } from '@/stores/app';
import { useAuthStore } from '@/stores/auth';
import { getRememberedUsername, setRememberedUsername } from '@/utils/token';

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const app = useAppStore();
const auth = useAuthStore();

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
    <div class="login-lang">
      <el-dropdown trigger="click" @command="changeLocale">
        <el-button text>
          {{ SUPPORTED_LOCALES.find((item) => item.value === app.locale)?.label }}
        </el-button>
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

    <section class="login-brand">
      <div class="weave" aria-hidden="true" />
      <div class="brand-inner">
        <div class="brand-tag">FLYKNIT · IT</div>
        <h1>
          {{ t('login.brand') }}
          <span>{{ t('login.title') }}</span>
        </h1>
        <p class="subtitle">{{ t('login.subtitle') }}</p>
        <ul class="features">
          <li>{{ t('login.features.scope') }}</li>
          <li>{{ t('login.features.lang') }}</li>
          <li>{{ t('login.features.audit') }}</li>
        </ul>
        <p class="slogan">{{ t('login.slogan') }}</p>
      </div>
    </section>

    <section class="login-panel">
      <div class="login-card">
        <div class="card-head">
          <div class="card-title">{{ t('login.title') }}</div>
          <div class="card-sub">{{ t('login.subtitle') }}</div>
        </div>

        <el-form
          ref="formRef"
          :model="form"
          :rules="rules"
          :validate-on-rule-change="false"
          label-position="top"
          size="large"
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

          <div class="card-row">
            <el-checkbox v-model="form.remember">{{ t('login.remember') }}</el-checkbox>
            <span class="build-tag">{{ t('common.buildTag') }}</span>
          </div>

          <el-button type="primary" class="submit-btn" :loading="loading" @click="submit">
            {{ loading ? t('login.submitting') : t('login.submit') }}
          </el-button>
        </el-form>

        <p class="card-foot">{{ t('login.footer', { year }) }}</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.login-page {
  position: relative;
  display: flex;
  min-height: 100vh;
  background: #f5f7fc;
}

.login-lang {
  position: absolute;
  top: 18px;
  right: 22px;
  z-index: 5;
}

/* 左侧品牌区 */
.login-brand {
  position: relative;
  flex: 1 1 52%;
  display: flex;
  align-items: center;
  padding: 56px 64px;
  overflow: hidden;
  color: #fff;
  background: radial-gradient(120% 120% at 10% 0%, #0d54b8 0%, var(--fk-blue) 45%, #03224f 100%);
}

.weave {
  position: absolute;
  inset: 0;
  opacity: 0.16;
  background-image:
    repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.55) 0 1px, transparent 1px 18px),
    repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.35) 0 1px, transparent 1px 18px);
  mask-image: radial-gradient(90% 80% at 70% 30%, #000 30%, transparent 78%);
}

.brand-inner {
  position: relative;
  max-width: 520px;
}

.brand-tag {
  display: inline-block;
  margin-bottom: 18px;
  padding: 4px 10px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 999px;
  font-size: 11px;
  letter-spacing: 1.6px;
}

.brand-inner h1 {
  margin: 0 0 14px;
  font-size: 40px;
  line-height: 1.2;
  font-weight: 700;
  letter-spacing: 0.5px;
}

.brand-inner h1 span {
  display: block;
  margin-top: 6px;
  font-size: 22px;
  font-weight: 400;
  opacity: 0.9;
}

.subtitle {
  margin: 0 0 26px;
  font-size: 14px;
  line-height: 1.7;
  opacity: 0.78;
}

.features {
  margin: 0 0 34px;
  padding: 0;
  list-style: none;
}

.features li {
  position: relative;
  margin-bottom: 10px;
  padding-left: 18px;
  font-size: 13px;
  opacity: 0.9;
}

.features li::before {
  content: '';
  position: absolute;
  left: 0;
  top: 7px;
  width: 7px;
  height: 7px;
  border-radius: 2px;
  background: var(--fk-red);
}

.slogan {
  margin: 0;
  font-size: 13px;
  letter-spacing: 2px;
  opacity: 0.6;
}

/* 右侧表单区 */
.login-panel {
  flex: 1 1 48%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 24px;
}

.login-card {
  width: 100%;
  max-width: 384px;
  padding: 34px 34px 26px;
  background: #fff;
  border-radius: 16px;
  box-shadow: 0 24px 60px rgba(11, 32, 74, 0.12);
}

.card-head {
  margin-bottom: 26px;
}

.card-title {
  font-size: 22px;
  font-weight: 700;
  color: var(--fk-text);
}

.card-sub {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--fk-text-muted);
}

.card-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: -4px 0 18px;
}

.build-tag {
  font-size: 11px;
  color: var(--fk-text-muted);
}

.submit-btn {
  width: 100%;
  height: 44px;
  font-size: 15px;
  letter-spacing: 2px;
  border-radius: 10px;
  background: var(--fk-blue);
  border-color: var(--fk-blue);
}

.submit-btn:hover {
  background: #0a4fa8;
  border-color: #0a4fa8;
}

.card-foot {
  margin: 22px 0 0;
  font-size: 11px;
  text-align: center;
  color: #9aa3b2;
}

@media (max-width: 980px) {
  .login-brand {
    display: none;
  }

  .login-panel {
    flex: 1 1 100%;
  }
}
</style>