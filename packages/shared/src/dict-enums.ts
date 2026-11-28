/**
 * 员工档案基础信息的固定枚举（M6-28：国籍 / 婚姻状况 / 班次）。
 *
 * 为什么放在 shared：
 * - `prisma/seed.ts` 与 `scripts/m6-28-dict-upsert.mjs` 用同一份数据写后台字典（DictType/DictItem）；
 * - 前端下拉在字典接口异常时用它兜底，避免选项空白；
 * - Excel 导入要把「已婚 / Married / Đã kết hôn」这类自由文本规范成同一个 code。
 *
 * 落库约定：员工表字段存 **code**（VN、MARRIED、A…），标签只在展示层按语言渲染。
 * 兼容约定：历史数据可能存的是自由文本（如 `白班`、`已婚`），用 normalizeDictCode() 按三语标签反查，
 * 反查不到就原样保留（不丢数据、不静默改写）。
 */

export interface DictEnumItem {
  /** 落库值 */
  code: string;
  zh: string;
  vi: string;
  en: string;
}

export interface DictEnumSeed {
  /** 字典类型 code（对应 DictType.code） */
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string;
  /** 字典说明，展示在字典管理页 */
  remark: string;
  items: DictEnumItem[];
}

/** 国籍 / 国别 */
export const DICT_NATIONALITY: DictEnumItem[] = [
  { code: 'VN', zh: '越南', vi: 'Việt Nam', en: 'Vietnam' },
  { code: 'CN', zh: '中国', vi: 'Trung Quốc', en: 'China' },
  { code: 'KH', zh: '柬埔寨', vi: 'Campuchia', en: 'Cambodia' },
  { code: 'LA', zh: '老挝', vi: 'Lào', en: 'Laos' },
  { code: 'MM', zh: '缅甸', vi: 'Myanmar', en: 'Myanmar' },
  { code: 'TH', zh: '泰国', vi: 'Thái Lan', en: 'Thailand' },
  { code: 'OTHER', zh: '其他', vi: 'Khác', en: 'Other' },
];

/** 婚姻状况 */
export const DICT_MARITAL_STATUS: DictEnumItem[] = [
  { code: 'SINGLE', zh: '未婚', vi: 'Độc thân', en: 'Single' },
  { code: 'MARRIED', zh: '已婚', vi: 'Đã kết hôn', en: 'Married' },
  { code: 'DIVORCED', zh: '离异', vi: 'Ly hôn', en: 'Divorced' },
  { code: 'WIDOWED', zh: '丧偶', vi: 'Góa', en: 'Widowed' },
  { code: 'OTHER', zh: '其他', vi: 'Khác', en: 'Other' },
];

/** 班次（现场用 A~E 五个班） */
export const DICT_SHIFT: DictEnumItem[] = [
  { code: 'A', zh: 'A 班', vi: 'Ca A', en: 'Shift A' },
  { code: 'B', zh: 'B 班', vi: 'Ca B', en: 'Shift B' },
  { code: 'C', zh: 'C 班', vi: 'Ca C', en: 'Shift C' },
  { code: 'D', zh: 'D 班', vi: 'Ca D', en: 'Shift D' },
  { code: 'E', zh: 'E 班', vi: 'Ca E', en: 'Shift E' },
];

/** 三组枚举的字典定义（顺序即下拉顺序） */
export const DICT_ENUM_SEEDS: DictEnumSeed[] = [
  {
    code: 'nationality',
    nameZh: '国籍',
    nameVi: 'Quốc tịch',
    nameEn: 'Nationality',
    remark: '员工档案：国籍下拉（值存 ISO 国家码）',
    items: DICT_NATIONALITY,
  },
  {
    code: 'marital_status',
    nameZh: '婚姻状况',
    nameVi: 'Tình trạng hôn nhân',
    nameEn: 'Marital status',
    remark: '员工档案：婚姻状况下拉',
    items: DICT_MARITAL_STATUS,
  },
  {
    code: 'shift',
    nameZh: '班次',
    nameVi: 'Ca làm việc',
    nameEn: 'Shift',
    remark: '员工档案：班次下拉（A~E 班）',
    items: DICT_SHIFT,
  },
];

/** 按字典 code 取枚举定义 */
export function getDictEnum(dictCode: string): DictEnumSeed | undefined {
  return DICT_ENUM_SEEDS.find((d) => d.code === dictCode);
}

/** 宽松比较键：去空格、忽略大小写（「A 班」与「a班」视为同一个） */
function looseKey(raw: string): string {
  return raw.trim().replace(/\s+/g, '').toLowerCase();
}

/**
 * 把任意写法（code / 中文 / 越南文 / 英文 / 历史自由文本）规范成枚举 code。
 * - 命中返回 code；
 * - 空值返回 null；
 * - 认不出（如旧数据的「白班」）原样返回去空格后的文本，交给调用方决定是否保留。
 */
export function normalizeDictCode(dictCode: string, raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (!text) return null;
  const def = getDictEnum(dictCode);
  if (!def) return text;
  const key = looseKey(text);
  for (const item of def.items) {
    if (looseKey(item.code) === key) return item.code;
  }
  for (const item of def.items) {
    if ([item.zh, item.vi, item.en].some((label) => looseKey(label) === key)) return item.code;
  }
  return text;
}

export type DictLocale = 'zh-CN' | 'vi-VN' | 'en-US' | string;

/** 按语言取标签；code 认不出时返回原值（历史自由文本原样展示，不吞数据） */
export function dictLabelOf(dictCode: string, value: string | null | undefined, locale: DictLocale): string {
  if (value === null || value === undefined || value === '') return '';
  const def = getDictEnum(dictCode);
  if (!def) return String(value);
  const code = normalizeDictCode(dictCode, value);
  const item = def.items.find((i) => i.code === code);
  if (!item) return String(value);
  if (locale.startsWith('vi')) return item.vi;
  if (locale.startsWith('en')) return item.en;
  return item.zh;
}