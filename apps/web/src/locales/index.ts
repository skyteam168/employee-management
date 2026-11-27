/** 语言与国家列表 + vue-i18n 实例（rule.md §7.5 / §8）。 */
import { createI18n } from 'vue-i18n';
import type { AppLocale } from '@em/shared';
import elementEn from 'element-plus/es/locale/lang/en';
import elementVi from 'element-plus/es/locale/lang/vi';
import elementZh from 'element-plus/es/locale/lang/zh-cn';
import enUS from './en-US';
import viVN from './vi-VN';
import zhCN from './zh-CN';
import employeeMessages from './employee';
import deptMessages from './dept';
import userMessages from './user';
import roleMessages from './role';
import auditMessages from './audit';
import skillMessages from './skill';
import employeeSkillMessages from './employeeSkill';
import employee360Messages from './employee360';
import talkMessages from './talk';
import appraisalMessages from './appraisal';
import examMessages from './exam';
import examAttemptMessages from './examAttempt';
import examGradingMessages from './examGrading';
import examResultMessages from './examResult';
import analyticsMessages from './analytics';
import electionMessages from './election';
import dictMessages from './dict';
import agentMessages from './agent';
import webhookMessages from './webhook';

export const LOCALE_STORAGE_KEY = 'em.locale';

export const SUPPORTED_LOCALES: { value: AppLocale; label: string; short: string }[] = [
  { value: 'zh-CN', label: '简体中文', short: '中' },
  { value: 'vi-VN', label: 'Tiếng Việt', short: 'VI' },
  { value: 'en-US', label: 'English', short: 'EN' },
];

/** 默认取浏览器语言，其次中文（rule.md §8） */
export function detectLocale(): AppLocale {
  const saved = localStorage.getItem(LOCALE_STORAGE_KEY) as AppLocale | null;
  if (saved && SUPPORTED_LOCALES.some((item) => item.value === saved)) return saved;
  const nav = (navigator.language || 'zh-CN').toLowerCase();
  if (nav.startsWith('vi')) return 'vi-VN';
  if (nav.startsWith('en')) return 'en-US';
  return 'zh-CN';
}

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: detectLocale(),
  fallbackLocale: 'zh-CN',
  messages: {
    'zh-CN': {
      ...zhCN,
      ...employeeMessages['zh-CN'],
      ...deptMessages['zh-CN'],
      ...roleMessages['zh-CN'],
      ...userMessages['zh-CN'],
      ...auditMessages['zh-CN'],
      ...skillMessages['zh-CN'],
      ...employeeSkillMessages['zh-CN'],
      ...employee360Messages['zh-CN'],
      ...talkMessages['zh-CN'],
      ...appraisalMessages['zh-CN'],
      ...examMessages['zh-CN'],
      ...examAttemptMessages['zh-CN'],
      ...examGradingMessages['zh-CN'],
      ...examResultMessages['zh-CN'],
      ...analyticsMessages['zh-CN'],
      ...electionMessages['zh-CN'],
      ...dictMessages['zh-CN'],
      ...agentMessages['zh-CN'],
      ...webhookMessages['zh-CN'],
    },
    'vi-VN': {
      ...viVN,
      ...employeeMessages['vi-VN'],
      ...deptMessages['vi-VN'],
      ...roleMessages['vi-VN'],
      ...userMessages['vi-VN'],
      ...auditMessages['vi-VN'],
      ...skillMessages['vi-VN'],
      ...employeeSkillMessages['vi-VN'],
      ...employee360Messages['vi-VN'],
      ...talkMessages['vi-VN'],
      ...appraisalMessages['vi-VN'],
      ...examMessages['vi-VN'],
      ...examAttemptMessages['vi-VN'],
      ...examGradingMessages['vi-VN'],
      ...examResultMessages['vi-VN'],
      ...analyticsMessages['vi-VN'],
      ...electionMessages['vi-VN'],
      ...dictMessages['vi-VN'],
      ...agentMessages['vi-VN'],
      ...webhookMessages['vi-VN'],
    },
    'en-US': {
      ...enUS,
      ...employeeMessages['en-US'],
      ...deptMessages['en-US'],
      ...roleMessages['en-US'],
      ...userMessages['en-US'],
      ...auditMessages['en-US'],
      ...skillMessages['en-US'],
      ...employeeSkillMessages['en-US'],
      ...employee360Messages['en-US'],
      ...talkMessages['en-US'],
      ...appraisalMessages['en-US'],
      ...examMessages['en-US'],
      ...examAttemptMessages['en-US'],
      ...examGradingMessages['en-US'],
      ...examResultMessages['en-US'],
      ...analyticsMessages['en-US'],
      ...electionMessages['en-US'],
      ...dictMessages['en-US'],
      ...agentMessages['en-US'],
      ...webhookMessages['en-US'],
    },
  },
});

/** Element Plus 组件自带文案（分页、日期、空态等）跟随界面语言 */
export const elementLocales = {
  'zh-CN': elementZh,
  'vi-VN': elementVi,
  'en-US': elementEn,
} as const;

/** 当前语言（供非组件文件使用） */
export function currentLocale(): AppLocale {
  return i18n.global.locale.value as AppLocale;
}

/** 组件外取词条 */
export function translate(key: string, params?: Record<string, unknown>): string {
  // 词条表已经很大，直接调 i18n.global.t 会触发 TS2589（类型展开过深），这里收窄签名
  const t = i18n.global.t as unknown as (k: string, p?: Record<string, unknown>) => string;
  return params ? t(key, params) : t(key);
}

export default i18n;