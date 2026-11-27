<script setup lang="ts">
/**
 * 顶栏多页签导航（M6-09）
 * 打开过的菜单页自动生成页签：点击切换、× 关闭、右键菜单（刷新 / 关闭 / 关闭其它 / 关闭全部）、
 * 左右滚动、刷新当前页；首页固定不可关闭；按会话持久化，整页刷新后恢复。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationNormalizedLoaded } from 'vue-router';
import { ElMessage } from 'element-plus';
import { ArrowLeft, ArrowRight, Close, Refresh } from '@element-plus/icons-vue';
import { useI18n } from 'vue-i18n';
import { useAppStore } from '@/stores/app';
import { MAX_TAGS, useTagsStore, type TagView } from '@/stores/tags';

/** 让父级（layout）重建当前路由组件，实现「刷新本页」 */
const emit = defineEmits<{ refresh: [path: string] }>();

const HOME_TAG: TagView = { path: '/dashboard', name: 'Dashboard', titleKey: 'menu.home', affix: true };

const route = useRoute();
const router = useRouter();
const app = useAppStore();
const tags = useTagsStore();
const { t } = useI18n();

const activePath = computed(() => route.path);

/** 恢复的页签可能因权限变化失效：只展示当前账号仍可进入的路由 */
const visibleTags = computed(() => tags.tags.filter((tag) => tag.affix || router.hasRoute(tag.name)));

/** 页签标题：固定页取 i18n 键，菜单页按当前界面语言取三语名 */
function label(tag: TagView): string {
  if (tag.titleKey) return t(tag.titleKey);
  if (app.locale === 'vi-VN') return tag.nameVi || tag.nameZh || tag.path;
  if (app.locale === 'en-US') return tag.nameEn || tag.nameZh || tag.path;
  return tag.nameZh || tag.path;
}

/** 当前路由 -> 页签；非菜单页（403/404/登录/作答端）不进页签 */
function toTag(current: RouteLocationNormalizedLoaded): TagView | null {
  const name = String(current.name ?? '');
  if (!name || name === 'NotFound' || name === 'Forbidden' || current.meta.public) return null;
  if (name === HOME_TAG.name) return HOME_TAG;
  if (!current.meta.menuNameZh) return null;
  return {
    path: current.path,
    name,
    nameZh: current.meta.menuNameZh,
    nameVi: current.meta.menuNameVi,
    nameEn: current.meta.menuNameEn,
  };
}

function syncTags(current: RouteLocationNormalizedLoaded): void {
  const overflow: TagView[] = [];
  if (!tags.tags.some((tag) => tag.path === HOME_TAG.path)) overflow.push(...tags.add(HOME_TAG));
  const tag = toTag(current);
  if (tag) overflow.push(...tags.add(tag));
  if (overflow.length > 0) {
    ElMessage.warning(t('layout.tabLimit', { max: MAX_TAGS, count: overflow.length }));
  }
  scrollActiveIntoView();
}

watch(() => route.fullPath, () => syncTags(route), { immediate: true });

function goTag(tag: TagView): void {
  if (tag.path !== activePath.value) void router.push(tag.path);
}

function closeTag(tag: TagView): void {
  if (tag.affix) return;
  const index = visibleTags.value.findIndex((item) => item.path === tag.path);
  const wasActive = activePath.value === tag.path;
  tags.remove(tag.path);
  if (!wasActive) return;
  // 关闭当前页：优先右侧页签，其次左侧，最后回首页
  const next = visibleTags.value[index] ?? visibleTags.value[index - 1] ?? HOME_TAG;
  void router.push(next.path);
}

function refreshCurrent(): void {
  emit('refresh', route.path);
}

/* ---------- 横向滚动 ---------- */
const barRef = ref<HTMLElement | null>(null);
const overflow = ref(false);
const canLeft = ref(false);
const canRight = ref(false);

function updateOverflow(): void {
  const el = barRef.value;
  if (!el) return;
  overflow.value = el.scrollWidth - el.clientWidth > 2;
  canLeft.value = el.scrollLeft > 1;
  canRight.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
}

function scrollByStep(direction: 1 | -1): void {
  barRef.value?.scrollBy({ left: direction * 180, behavior: 'smooth' });
}

function scrollActiveIntoView(): void {
  void nextTick(() => {
    barRef.value?.querySelector<HTMLElement>('.tags-view__item.is-active')?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'smooth',
    });
    updateOverflow();
  });
}

/* ---------- 右键菜单 ---------- */
const menuVisible = ref(false);
const menuTag = ref<TagView | null>(null);
const menuPos = reactive({ x: 0, y: 0 });

function openMenu(event: MouseEvent, tag: TagView): void {
  // 菜单宽约 160px：贴近右边界时向左偏移，避免出界
  menuPos.x = Math.min(event.clientX, window.innerWidth - 172);
  menuPos.y = Math.min(event.clientY, window.innerHeight - 168);
  menuTag.value = tag;
  menuVisible.value = true;
}

function hideMenu(): void {
  menuVisible.value = false;
}

function menuRefresh(): void {
  const tag = menuTag.value;
  hideMenu();
  if (!tag) return;
  if (tag.path === activePath.value) {
    refreshCurrent();
    return;
  }
  void router.push(tag.path).then(() => emit('refresh', tag.path));
}

function menuClose(): void {
  const tag = menuTag.value;
  hideMenu();
  if (tag) closeTag(tag);
}

function menuCloseOthers(): void {
  const tag = menuTag.value;
  hideMenu();
  if (!tag) return;
  tags.removeOthers(tag.path);
  if (activePath.value !== tag.path) void router.push(tag.path);
}

function menuCloseAll(): void {
  hideMenu();
  tags.removeAll();
  if (!visibleTags.value.some((item) => item.path === activePath.value)) void router.push(HOME_TAG.path);
}

/* ---------- 组件外点击 / 尺寸变化 ---------- */
let observer: ResizeObserver | null = null;

onMounted(() => {
  document.addEventListener('click', hideMenu);
  window.addEventListener('resize', updateOverflow);
  if (barRef.value && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(updateOverflow);
    observer.observe(barRef.value);
  }
  updateOverflow();
});

onBeforeUnmount(() => {
  document.removeEventListener('click', hideMenu);
  window.removeEventListener('resize', updateOverflow);
  observer?.disconnect();
  observer = null;
});
</script>

<template>
  <div class="tags-view">
    <button
      v-show="overflow"
      class="tags-view__icon"
      type="button"
      :disabled="!canLeft"
      :title="t('layout.tabScrollLeft')"
      @click="scrollByStep(-1)"
    >
      <el-icon><ArrowLeft /></el-icon>
    </button>

    <div ref="barRef" class="tags-view__bar" @scroll="updateOverflow">
      <button
        v-for="tag in visibleTags"
        :key="tag.path"
        type="button"
        class="tags-view__item"
        :class="{ 'is-active': tag.path === activePath }"
        :title="tag.path"
        @click="goTag(tag)"
        @contextmenu.prevent.stop="openMenu($event, tag)"
      >
        <span class="tags-view__dot" />
        <span class="tags-view__label">{{ label(tag) }}</span>
        <el-icon v-if="!tag.affix" class="tags-view__close" @click.stop="closeTag(tag)">
          <Close />
        </el-icon>
      </button>
    </div>

    <button
      v-show="overflow"
      class="tags-view__icon"
      type="button"
      :disabled="!canRight"
      :title="t('layout.tabScrollRight')"
      @click="scrollByStep(1)"
    >
      <el-icon><ArrowRight /></el-icon>
    </button>

    <span class="tags-view__divider" />

    <button class="tags-view__icon" type="button" :title="t('layout.tabRefresh')" @click="refreshCurrent">
      <el-icon><Refresh /></el-icon>
    </button>

    <ul
      v-if="menuVisible && menuTag"
      class="tags-view__menu"
      :style="{ left: `${menuPos.x}px`, top: `${menuPos.y}px` }"
      @click.stop
      @contextmenu.prevent
    >
      <li @click="menuRefresh">{{ t('layout.tabRefresh') }}</li>
      <li v-if="!menuTag.affix" @click="menuClose">{{ t('layout.tabClose') }}</li>
      <li v-if="!menuTag.affix" @click="menuCloseOthers">{{ t('layout.tabCloseOthers') }}</li>
      <li @click="menuCloseAll">{{ t('layout.tabCloseAll') }}</li>
    </ul>
  </div>
</template>

<style scoped>
.tags-view {
  position: sticky;
  top: var(--fk-header-height);
  z-index: 9;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 42px;
  padding: 0 12px;
  background: var(--fk-bg-soft);
  border-bottom: 1px solid var(--fk-border);
}

.tags-view__bar {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.tags-view__bar::-webkit-scrollbar {
  display: none;
}

.tags-view__item {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  height: 27px;
  padding: 0 10px;
  border: 1px solid var(--fk-border);
  border-radius: 6px;
  background: var(--fk-surface);
  color: var(--fk-text-muted);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
}

.tags-view__item:hover {
  color: var(--fk-blue);
  border-color: #c9d6ec;
}

.tags-view__item.is-active {
  background: #eef3fb;
  border-color: var(--fk-blue);
  color: var(--fk-blue);
  font-weight: 600;
}

.tags-view__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.4;
}

.tags-view__item.is-active .tags-view__dot {
  background: var(--fk-blue);
  opacity: 1;
}

.tags-view__label {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tags-view__close {
  padding: 1px;
  border-radius: 50%;
  font-size: 11px;
  opacity: 0.55;
  transition: background 0.15s ease, opacity 0.15s ease;
}

.tags-view__close:hover {
  background: rgba(11, 32, 74, 0.1);
  opacity: 1;
}

.tags-view__icon {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--fk-text-muted);
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.tags-view__icon:hover:not(:disabled) {
  background: #e7ecf6;
  color: var(--fk-blue);
}

.tags-view__icon:disabled {
  cursor: not-allowed;
  opacity: 0.35;
}

.tags-view__divider {
  flex: 0 0 auto;
  width: 1px;
  height: 16px;
  background: var(--fk-border);
}

.tags-view__menu {
  position: fixed;
  z-index: 3000;
  min-width: 148px;
  margin: 0;
  padding: 6px;
  border: 1px solid var(--fk-border);
  border-radius: 8px;
  background: var(--fk-surface);
  box-shadow: var(--fk-shadow-md);
  list-style: none;
}

.tags-view__menu li {
  padding: 6px 10px;
  border-radius: 6px;
  color: var(--fk-text);
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.tags-view__menu li:hover {
  background: var(--fk-bg-soft);
  color: var(--fk-blue);
}
</style>