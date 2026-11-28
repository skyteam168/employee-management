/**
 * 字典下拉选项（M6-28：国籍 / 婚姻状况 / 班次）。
 *
 * - 首选后端字典（`/dicts/:code/items`），HR 可在「系统管理 → 字典」自行增改（如新增 F 班）；
 * - 接口失败或字典尚未落库时回退 `@em/shared` 内置枚举，保证下拉不空白；
 * - 中文 / 越南语 / 英语标签按当前界面语言渲染，字典项缺英文时回退中文；
 * - `normalize()` / `labelOf()` 兼容历史自由文本（如 `白班`、`已婚`），只做展示层映射，不改库。
 */
import { computed, ref, type ComputedRef, type Ref } from 'vue';
import { DICT_ENUM_SEEDS, dictLabelOf, normalizeDictCode } from '@em/shared';
import { dictApi, type DictItemOption } from '@/api/dict';
import { useAppStore } from '@/stores';

export interface DictOption {
  value: string;
  label: string;
}

type Locale = string;

/** 模块级缓存：同一字典在一次会话内只请求一次（失败也缓存空数组，避免反复打接口） */
const cache = new Map<string, Promise<DictItemOption[]>>();

function loadDictItems(code: string): Promise<DictItemOption[]> {
  let pending = cache.get(code);
  if (!pending) {
    pending = dictApi
      .items(code)
      .then((res) => res.items)
      .catch(() => [] as DictItemOption[]);
    cache.set(code, pending);
  }
  return pending;
}

function pickByLocale(zh: string, vi: string, en: string | null | undefined, locale: Locale): string {
  if (locale.startsWith('vi')) return vi || zh;
  if (locale.startsWith('en')) return en || zh;
  return zh;
}

export interface DictOptionsApi {
  options: ComputedRef<DictOption[]>;
  loading: Ref<boolean>;
  /** 任意写法 → 当前语言的标签（认不出时原样返回） */
  labelOf: (value: string | null | undefined) => string;
  /** 任意写法 → 枚举 code（历史文本可映射则映射，认不出原样返回） */
  normalize: (value: string | null | undefined) => string | null;
  reload: () => Promise<void>;
}

export function useDictOptions(dictCode: string): DictOptionsApi {
  const appStore = useAppStore();
  const items = ref<DictItemOption[]>([]);
  const loading = ref(false);
  const fallback = DICT_ENUM_SEEDS.find((d) => d.code === dictCode)?.items ?? [];

  async function reload(): Promise<void> {
    loading.value = true;
    try {
      items.value = await loadDictItems(dictCode);
    } finally {
      loading.value = false;
    }
  }

  void reload();

  const options = computed<DictOption[]>(() => {
    const locale = appStore.locale;
    if (items.value.length > 0) {
      return items.value.map((item) => ({
        value: item.itemKey,
        label: pickByLocale(item.labelZh, item.labelVi, item.labelEn, locale),
      }));
    }
    return fallback.map((item) => ({
      value: item.code,
      label: pickByLocale(item.zh, item.vi, item.en, locale),
    }));
  });

  function labelOf(value: string | null | undefined): string {
    if (value === null || value === undefined || value === '') return '';
    const code = normalizeDictCode(dictCode, value) ?? '';
    const hit = options.value.find((o) => o.value === code);
    if (hit) return hit.label;
    return dictLabelOf(dictCode, value, appStore.locale);
  }

  function normalize(value: string | null | undefined): string | null {
    return normalizeDictCode(dictCode, value);
  }

  return { options, loading, labelOf, normalize, reload };
}