/**
 * 员工 Excel 导入：列定义、模板生成、行解析（纯函数，Service 只做校验与落库）。
 * 约定（rule.md §6）：日期列一律 YYYY-MM-DD；表头支持中文/越文/英文别名。
 */
import ExcelJS from 'exceljs';
import { normalizeDictCode } from '@em/shared';

export interface ImportColumn {
  field: string;
  /** 模板表头（中文） */
  header: string;
  /** 导入时可识别的其它表头写法 */
  aliases: string[];
  required?: boolean;
  width: number;
  /** 填写说明（第二页展示） */
  hint: string;
}

export const IMPORT_COLUMNS: ImportColumn[] = [
  { field: 'employeeNo', header: '工号', aliases: ['Mã NV', 'Mã nhân viên', 'Employee No'], required: true, width: 14, hint: '必填，全厂唯一，如 F2026009' },
  { field: 'nameVi', header: '越南姓名', aliases: ['Họ tên', 'Tên tiếng Việt', 'Name (VI)'], required: true, width: 24, hint: '必填，如 Nguyễn Văn A' },
  { field: 'nameZh', header: '中文姓名', aliases: ['姓名', 'Tên tiếng Trung', 'Name (ZH)'], width: 16, hint: '选填，中方姓名' },
  { field: 'nameEn', header: '英文姓名', aliases: ['Name (EN)'], width: 20, hint: '选填' },
  { field: 'gender', header: '性别', aliases: ['Giới tính', 'Gender'], width: 10, hint: '男 / 女（或 Nam / Nữ），留空为未知' },
  { field: 'birthDate', header: '出生日期', aliases: ['Ngày sinh', 'Birth date'], width: 13, hint: 'YYYY-MM-DD，如 1998-05-12' },
  { field: 'nationality', header: '国籍', aliases: ['Quốc tịch', 'Nationality'], width: 12, hint: '选填，默认越南；可选 越南/中国/柬埔寨/老挝/缅甸/泰国/其他（也认 VN/CN/KH/LA/MM/TH/OTHER、Việt Nam 等写法）' },
  { field: 'maritalStatus', header: '婚姻状况', aliases: ['Tình trạng hôn nhân', 'Marital status'], width: 14, hint: '选填：未婚 / 已婚 / 离异 / 丧偶 / 其他（也认 Single、Married、Đã kết hôn 等写法）' },
  { field: 'idCardNo', header: '身份证号', aliases: ['CCCD', 'CMND', 'ID card'], width: 20, hint: '选填，服务端加密存储；导出文件里的掩码号（含 *）会被忽略' },
  { field: 'workshop', header: '车间', aliases: ['Xưởng', 'Workshop'], width: 18, hint: '填组织中文名或越文名，需与组织架构一致' },
  { field: 'department', header: '部门', aliases: ['Bộ phận', 'Department'], width: 18, hint: '同上；车间/部门/班组至少填一个' },
  { field: 'team', header: '班组', aliases: ['Tổ', 'Team'], width: 18, hint: '同上' },
  { field: 'positionName', header: '职位', aliases: ['Chức vụ', 'Position'], width: 16, hint: '选填，文本' },
  { field: 'employeeType', header: '员工/干部', aliases: ['Loại nhân viên', 'Type'], width: 12, hint: '员工 / 干部，留空为员工' },
  { field: 'employmentStatus', header: '在职状态', aliases: ['Trạng thái', 'Status'], width: 12, hint: '试用 / 在职 / 停职 / 离职，留空为在职' },
  { field: 'hireDate', header: '入厂日期', aliases: ['Ngày vào', 'Hire date'], required: true, width: 13, hint: '必填，YYYY-MM-DD' },
  { field: 'leaveDate', header: '离职日期', aliases: ['Ngày nghỉ', 'Leave date'], width: 13, hint: '离职时填写，YYYY-MM-DD' },
  { field: 'mobile', header: '手机号', aliases: ['Di động', 'Mobile'], width: 16, hint: '选填' },
  { field: 'phone', header: '电话', aliases: ['Điện thoại', 'Phone'], width: 16, hint: '选填' },
  { field: 'email', header: '邮箱', aliases: ['Email'], width: 24, hint: '选填，需合法邮箱' },
  { field: 'homeAddress', header: '家庭住址', aliases: ['Địa chỉ', 'Address'], width: 30, hint: '选填' },
  { field: 'permanentAddress', header: '常住地址', aliases: ['Địa chỉ thường trú'], width: 30, hint: '选填' },
  { field: 'currentTask', header: '目前做什么', aliases: ['Công việc hiện tại', 'Current task'], width: 24, hint: '选填' },
  { field: 'currentStation', header: '工位', aliases: ['Vị trí', 'Station'], width: 16, hint: '选填' },
  { field: 'currentShift', header: '班次', aliases: ['Ca làm', 'Shift'], width: 12, hint: '选填，A / B / C / D / E 班（也认 Ca A、Shift A、A 班）' },
  { field: 'hobbies', header: '兴趣爱好', aliases: ['Sở thích', 'Hobbies'], width: 24, hint: '选填' },
  { field: 'habits', header: '习惯', aliases: ['Thói quen', 'Habits'], width: 24, hint: '选填' },
  { field: 'note', header: '备注', aliases: ['Ghi chú', 'Note'], width: 24, hint: '选填' },
];

/** 表头归一化：去空格、去 *、全角转半角、小写 */
function normalizeHeader(text: string): string {
  return text
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[*＊\s:：]/g, '')
    .toLowerCase();
}

const HEADER_INDEX = new Map<string, string>();
for (const col of IMPORT_COLUMNS) {
  for (const alias of [col.header, ...col.aliases]) HEADER_INDEX.set(normalizeHeader(alias), col.field);
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function formatDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 单元格转文本；日期统一成 YYYY-MM-DD，公式取计算结果 */
function cellText(cell: ExcelJS.Cell): string {
  const value = cell.value;
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDate(value);
  if (typeof value === 'object') {
    const rich = value as { richText?: Array<{ text: string }>; text?: string; result?: unknown };
    if (Array.isArray(rich.richText)) return rich.richText.map((p) => p.text).join('').trim();
    if (typeof rich.text === 'string') return rich.text.trim();
    if (rich.result !== undefined && rich.result !== null) return String(rich.result).trim();
    return '';
  }
  const text = String(value).trim();
  // Excel 里以字符串存的日期：2026/1/5、2026.1.5、2026-01-05
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (match) return `${match[1]}-${pad2(Number(match[2]))}-${pad2(Number(match[3]))}`;
  return text;
}

export interface ParsedImportRow {
  /** Excel 行号（含表头行），用于错误定位 */
  rowNumber: number;
  values: Record<string, string>;
}

/** M6-28：这三个列落库前统一规范成字典 code（中/越/英文写法都认，认不出保留原文） */
const DICT_COLUMN: Record<string, string> = {
  nationality: 'nationality',
  maritalStatus: 'marital_status',
  currentShift: 'shift',
};

export interface ParsedImportSheet {
  rows: ParsedImportRow[];
  /** 缺少的必填表头（中文名） */
  missingHeaders: string[];
}

/**
 * 解析第一个工作表：第 1 行为表头，按别名映射列，忽略整行空白。
 * 表头不符时不抛异常，由 Service 决定错误码。
 */
export function parseEmployeeSheet(sheet: ExcelJS.Worksheet): ParsedImportSheet {
  const columnIndex = new Map<number, string>();
  const headerRow = sheet.getRow(1);
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const field = HEADER_INDEX.get(normalizeHeader(cellText(cell)));
    if (field) columnIndex.set(colNumber, field);
  });

  const matchedFields = new Set(columnIndex.values());
  const missingHeaders = IMPORT_COLUMNS.filter(
    (col) => col.required && !matchedFields.has(col.field),
  ).map((col) => col.header);

  const rows: ParsedImportRow[] = [];
  const lastRow = sheet.rowCount;
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const values: Record<string, string> = {};
    let hasValue = false;
    for (const [colNumber, field] of columnIndex) {
      const text = cellText(row.getCell(colNumber));
      if (text) hasValue = true;
      const dictCode = DICT_COLUMN[field];
      values[field] = dictCode ? (normalizeDictCode(dictCode, text) ?? '') : text;
    }
    if (!hasValue) continue;
    rows.push({ rowNumber, values });
  }
  return { rows, missingHeaders };
}

/** 导入模板：第 1 页表头 + 第 2 页填写说明（不预置示例行，避免被误导入） */
export async function buildEmployeeImportTemplate(): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FlyknitBuddy';

  const sheet = workbook.addWorksheet('员工导入');
  sheet.columns = IMPORT_COLUMNS.map((col) => ({
    header: col.required ? `${col.header} *` : col.header,
    key: col.field,
    width: col.width,
  }));
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F6FB2' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 22;
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: IMPORT_COLUMNS.length } };

  const help = workbook.addWorksheet('填写说明');
  help.columns = [
    { header: '列名', key: 'header', width: 18 },
    { header: '必填', key: 'required', width: 8 },
    { header: '说明', key: 'hint', width: 70 },
  ];
  help.getRow(1).font = { bold: true };
  for (const col of IMPORT_COLUMNS) {
    help.addRow({ header: col.header, required: col.required ? '是' : '', hint: col.hint });
  }
  help.addRow({});
  help.addRow({ header: '注意', hint: '表头顺序可调整，但名称必须与本页「列名」一致；不要改动第 1 行。' });
  help.addRow({ header: '注意', hint: '单次建议不超过 1000 行；导入结果会逐行返回，失败的行业务数据不会落库。' });

  const buffer = await workbook.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}