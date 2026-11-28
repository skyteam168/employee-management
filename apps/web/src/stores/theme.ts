/**
 * 主题状态（M6-25）：明/暗模式 + 主色可调。
 *
 * 设计：
 * - 模式 mode：light / dark / system（跟随系统），写 localStorage 持久化；
 * - 主色 primary：同时写入自定义变量 `--fk-blue*`（全站品牌色）与
 *   Element Plus 的 `--el-color-primary` 及其派生色阶（按钮、菜单、选中态自动跟随）；
 * - 首屏在 createApp 之前调用 `initTheme()`，先落样式再挂载，避免闪白。
 *
 * 说明：暗色下 Element Plus 的 light-N 色阶是「向背景混合」，因此暗色用 #141414 参与混色。
 */
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const MODE_KEY = 'em.themeMode';
const PRIMARY_KEY = 'em.themePrimary';

export const DEFAULT_PRIMARY = '#063f8e';

/** 预设主色（名称在界面里按当前语言取 theme.presets.* 词条，取不到时退化为名称本身） */
export const PRIMARY_PRESETS = [
  { value: '#063f8e', name: 'Flyknit 蓝', key: 'flyknitBlue' },
  { value: '#1e6ff2', name: '天空蓝', key: 'sky' },
  { value: '#0f9b8e', name: '青碧', key: 'teal' },
  { value: '#2f7a4f', name: '竹绿', key: 'bamboo' },
  { value: '#6d5ce7', name: '紫罗兰', key: 'violet' },
  { value: '#c2760f', name: '琥珀', key: 'amber' },
  { value: '#e65246', name: '朱红', key: 'vermilion' },
  { value: '#3b4252', name: '石墨', key: 'graphite' },
] as const;

const DARK_MIX = '#141414';

function normalizeHex(value: string | null | undefined): string | null {
  if (!value) return null;
  let hex = String(value).trim().toLowerCase();
  if (!hex.startsWith('#')) hex = `#${hex}`;
  if (/^#[0-9a-f]{3}$/.test(hex)) {
    hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  }
  return /^#[0-9a-f]{6}$/.test(hex) ? hex : null;
}

function toRgb(hex: string): [number, number, number] {
  const value = normalizeHex(hex) ?? DEFAULT_PRIMARY;
  return [
    parseInt(value.slice(1, 3), 16),
    parseInt(value.slice(3, 5), 16),
    parseInt(value.slice(5, 7), 16),
  ];
}

function toHex(channel: number): string {
  return Math.max(0, Math.min(255, Math.round(channel)))
    .toString(16)
    .padStart(2, '0');
}

/** hex 转 rgba 字符串（用于柔光这类需要透明度的场景） */
function toRgba(hex: string, alpha: number): string {
  const [r, g, b] = toRgb(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** 把 base 按 weight（0~1）混入目标色，weight 为目标色占比 */
function mix(base: string, target: string, weight: number): string {
  const a = toRgb(base);
  const b = toRgb(target);
  const w = Math.max(0, Math.min(1, weight));
  const out = a.map((channel, index) => channel * (1 - w) + b[index] * w);
  return `#${toHex(out[0])}${toHex(out[1])}${toHex(out[2])}`;
}

function readMode(): ThemeMode {
  const raw = localStorage.getItem(MODE_KEY);
  return raw === 'dark' || raw === 'light' || raw === 'system' ? raw : 'light';
}

function readPrimary(): string {
  return normalizeHex(localStorage.getItem(PRIMARY_KEY)) ?? DEFAULT_PRIMARY;
}

const prefersDark = ref(
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false,
);

function resolve(mode: ThemeMode): ResolvedTheme {
  if (mode === 'system') return prefersDark.value ? 'dark' : 'light';
  return mode;
}

/** 把主题落到 DOM 上：html.dark / color-scheme / 两套 CSS 变量 */
export function applyTheme(mode: ThemeMode, primary: string): ResolvedTheme {
  const resolved = resolve(mode);
  const dark = resolved === 'dark';
  const base = normalizeHex(primary) ?? DEFAULT_PRIMARY;
  const root = document.documentElement;
  const style = root.style;

  root.classList.toggle('dark', dark);
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;

  // 暗色下把主色整体提亮：深色主色（#063f8e 这类）直接用在暗底上文字/边框对比不够
  const accent = dark ? mix(base, '#ffffff', 0.22) : base;
  const blendTarget = dark ? DARK_MIX : '#ffffff';
  style.setProperty('--el-color-primary', accent);
  for (const level of [3, 5, 7, 8, 9]) {
    style.setProperty(`--el-color-primary-light-${level}`, mix(accent, blendTarget, level / 10));
  }
  style.setProperty('--el-color-primary-dark-2', mix(accent, dark ? '#ffffff' : '#000000', 0.2));

  // 自定义品牌色：--fk-blue 全站已有引用，替换后按钮 / 头像 / 链接自动跟随
  style.setProperty('--fk-blue', accent);
  style.setProperty('--fk-blue-deep', mix(accent, '#000000', dark ? 0.34 : 0.28));
  style.setProperty('--fk-primary-soft', dark ? mix(base, DARK_MIX, 0.82) : mix(base, '#ffffff', 0.92));
  style.setProperty('--fk-sidebar-from', dark ? mix(base, '#000000', 0.55) : base);
  style.setProperty('--fk-sidebar-to', dark ? mix(base, '#000000', 0.72) : mix(base, '#000000', 0.28));

  // 首页欢迎区（M6-26）：浅色向白淡染、暗色向深底淡染，主色 / 明暗一变即时跟随
  if (dark) {
    style.setProperty('--fk-hero-from', mix(accent, '#1c2534', 0.86));
    style.setProperty('--fk-hero-to', mix(accent, '#141c2a', 0.94));
    style.setProperty('--fk-hero-glow', toRgba(accent, 0.2));
  } else {
    style.setProperty('--fk-hero-from', mix(base, '#ffffff', 0.955));
    style.setProperty('--fk-hero-to', mix(base, '#ffffff', 0.9));
    style.setProperty('--fk-hero-glow', toRgba(base, 0.14));
  }

  return resolved;
}

let systemListenerInstalled = false;

function installSystemListener(): void {
  if (systemListenerInstalled || !window.matchMedia) return;
  systemListenerInstalled = true;
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  query.addEventListener('change', (event) => {
    prefersDark.value = event.matches;
    if (readMode() === 'system') applyTheme('system', readPrimary());
  });
}

/** 首屏初始化：在 createApp 之前调用一次 */
export function initTheme(): void {
  installSystemListener();
  applyTheme(readMode(), readPrimary());
}

export const useThemeStore = defineStore('theme', () => {
  const mode = ref<ThemeMode>(readMode());
  const primary = ref<string>(readPrimary());
  const resolved = computed<ResolvedTheme>(() => (mode.value === 'system' ? (prefersDark.value ? 'dark' : 'light') : mode.value));
  const isDark = computed(() => resolved.value === 'dark');

  function setMode(next: ThemeMode): void {
    installSystemListener();
    mode.value = next;
    localStorage.setItem(MODE_KEY, next);
    applyTheme(next, primary.value);
  }

  function setPrimary(next: string): void {
    const normalized = normalizeHex(next);
    if (!normalized) return;
    primary.value = normalized;
    localStorage.setItem(PRIMARY_KEY, normalized);
    applyTheme(mode.value, normalized);
  }

  function toggleDark(): void {
    setMode(isDark.value ? 'light' : 'dark');
  }

  return { mode, primary, resolved, isDark, setMode, setPrimary, toggleDark };
});