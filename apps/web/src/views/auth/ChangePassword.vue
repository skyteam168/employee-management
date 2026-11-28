<script setup lang="ts">
/**
 * 首次登录强制改密页（M6-30-6）
 *
 * 触发：登录/刷新后 store.pwdPending 为 true（后端 principal.mustChangePassword），
 *      全局路由守卫把除本页外的所有地址都拦回这里。
 * 后端同时硬拦：待改密状态下除 change-password / logout / me 外一律 403，
 * 所以直接调接口也绕不过。
 *
 * 布局：独立外壳（不挂后台侧边栏），避免进主布局时触发大量业务请求。
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { Key, Lock, SwitchButton, User } from '@element-plus/icons-vue';
import { useAuthStore } from '@/stores/auth';

const { t } = useI18n();
const router = useRouter();
const auth = useAuthStore();

const formRef = ref<FormInstance>();
const loading = ref(false);
const loggingOut = ref(false);
const form = reactive({
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
});

const account = computed(() => auth.user?.username ?? '');
const displayName = computed(() => auth.displayName);

/** 与后端 ChangePasswordDto + isWeakPassword 对齐的前端预校验（后端仍会再校验一次） */
const rules = computed<FormRules>(() => ({
  oldPassword: [{ required: true, message: t('changePassword.required'), trigger: 'blur' }],
  newPassword: [
    { required: true, message: t('changePassword.required'), trigger: 'blur' },
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
        if (!value) return callback();
        if (value.length < 8) return callback(new Error(t('changePassword.ruleLength')));
        if (!/^(?=.*[A-Za-z])(?=.*\d)/.test(value)) return callback(new Error(t('changePassword.ruleMix')));
        if (value === form.oldPassword) return callback(new Error(t('changePassword.ruleSame')));
        if (formRef.value) void formRef.value.validateField('confirmPassword').catch(() => undefined);
        return callback();
      },
      trigger: 'blur',
    },
  ],
  confirmPassword: [
    { required: true, message: t('changePassword.required'), trigger: 'blur' },
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
        if (value && value !== form.newPassword) return callback(new Error(t('changePassword.ruleMismatch')));
        return callback();
      },
      trigger: 'blur',
    },
  ],
}));

onMounted(() => {
  // 直接访问本页但会话已失效：回登录页（正常情况下路由守卫已拦）
  if (!auth.isLoggedIn) void router.replace({ path: '/login' });
});

async function submit(): Promise<void> {
  if (!formRef.value) return;
  const valid = await formRef.value.validate().catch(() => false);
  if (!valid) return;
  loading.value = true;
  try {
    await auth.changePassword(form.oldPassword, form.newPassword);
    ElMessage.success(t('changePassword.success'));
    await router.replace('/');
  } catch (error) {
    ElMessage.error((error as Error).message || t('common.unknownError'));
  } finally {
    loading.value = false;
  }
}

async function logout(): Promise<void> {
  loggingOut.value = true;
  try {
    await auth.logout();
  } finally {
    loggingOut.value = false;
    await router.replace({ path: '/login' });
  }
}
</script>

<template>
  <div class="pwd-page">
    <el-card class="pwd-card" shadow="always">
      <div class="pwd-head">
        <div class="pwd-icon"><el-icon :size="26"><Key /></el-icon></div>
        <h1 class="pwd-title">{{ t('changePassword.title') }}</h1>
        <p class="pwd-subtitle">{{ t('changePassword.subtitle') }}</p>
      </div>

      <el-alert
        :title="t('changePassword.forcedTip')"
        type="warning"
        :closable="false"
        show-icon
        class="pwd-alert"
      />

      <div class="pwd-account">
        <el-icon><User /></el-icon>
        <span class="pwd-account-name">{{ displayName || account }}</span>
        <span class="pwd-account-username">@{{ account }}</span>
      </div>

      <el-form ref="formRef" :model="form" :rules="rules" label-position="top" @submit.prevent="submit">
        <el-form-item :label="t('changePassword.old')" prop="oldPassword">
          <el-input
            v-model="form.oldPassword"
            type="password"
            show-password
            autocomplete="current-password"
            :placeholder="t('changePassword.oldPlaceholder')"
            :prefix-icon="Lock"
          />
        </el-form-item>
        <el-form-item :label="t('changePassword.new')" prop="newPassword">
          <el-input
            v-model="form.newPassword"
            type="password"
            show-password
            autocomplete="new-password"
            :placeholder="t('changePassword.newPlaceholder')"
            :prefix-icon="Key"
          />
        </el-form-item>
        <el-form-item :label="t('changePassword.confirm')" prop="confirmPassword">
          <el-input
            v-model="form.confirmPassword"
            type="password"
            show-password
            autocomplete="new-password"
            :placeholder="t('changePassword.confirmPlaceholder')"
            :prefix-icon="Key"
            @keyup.enter="submit"
          />
        </el-form-item>

        <p class="pwd-rules">{{ t('changePassword.rules') }}</p>

        <el-button type="primary" class="pwd-submit" :loading="loading" @click="submit">
          {{ loading ? t('changePassword.submitting') : t('changePassword.submit') }}
        </el-button>
        <el-button text class="pwd-logout" :loading="loggingOut" @click="logout">
          <el-icon><SwitchButton /></el-icon>
          <span>{{ t('changePassword.logout') }}</span>
        </el-button>
      </el-form>
    </el-card>
  </div>
</template>

<style scoped>
.pwd-page {
  display: flex;
  min-height: 100vh;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--el-bg-color-page);
}
.pwd-card {
  width: 100%;
  max-width: 460px;
}
.pwd-head {
  text-align: center;
  margin-bottom: 24px;
}
.pwd-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  margin-bottom: 12px;
  border-radius: 14px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.pwd-title {
  margin: 0 0 6px;
  font-size: 20px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.pwd-subtitle {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.pwd-alert {
  margin-bottom: 16px;
}
.pwd-account {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 16px;
  padding: 8px 12px;
  font-size: 13px;
  border-radius: 8px;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
}
.pwd-account-name {
  font-weight: 600;
}
.pwd-account-username {
  color: var(--el-text-color-secondary);
}
.pwd-rules {
  margin: 0 0 16px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}
.pwd-submit {
  width: 100%;
}
.pwd-logout {
  width: 100%;
  margin-top: 4px;
  margin-left: 0;
}
.pwd-logout span {
  margin-left: 4px;
}
</style>