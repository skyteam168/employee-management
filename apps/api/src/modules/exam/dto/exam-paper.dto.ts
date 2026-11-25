import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { QUESTION_DIFFICULTIES, QUESTION_TYPES } from './exam-question.dto';

/** 试卷编号：字母数字与 - _，2–32 位（形如 P-2026-0001） */
const PAPER_CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PAPER_MODES = ['MANUAL', 'RANDOM'] as const;
export const PAPER_STATUSES = ['DRAFT', 'PUBLISHED'] as const;

/** 分值统一两位小数，避免浮点噪声入库 */
const toScore = ({ value }: { value: unknown }): unknown =>
  typeof value === 'number' || typeof value === 'string' ? Number(Number(value).toFixed(2)) : value;

const trimText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** 试卷内的一道题（手动组卷 / 编辑时整体覆盖） */
export class ExamPaperQuestionDto {
  @ApiProperty({ description: '题目 id' })
  @Matches(UUID, { message: '题目 id 不合法' })
  questionId!: string;

  @ApiProperty({ description: '本题在本卷的分值（> 0，最多两位小数）', example: 5 })
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: '分值最多两位小数' })
  @Min(0.01, { message: '分值必须大于 0' })
  @Max(100, { message: '单题分值不能超过 100' })
  score!: number;

  @ApiPropertyOptional({ description: '卷内顺序（不传按数组顺序）' })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

/** 随机组卷规则项：三项范围条件都可空（空即不限） */
export class ExamPaperRuleDto {
  @ApiPropertyOptional({ description: '题型（空=不限）', enum: QUESTION_TYPES })
  @IsOptional()
  @IsIn(QUESTION_TYPES)
  type?: (typeof QUESTION_TYPES)[number];

  @ApiPropertyOptional({ description: '难度（空=不限）', enum: QUESTION_DIFFICULTIES })
  @IsOptional()
  @IsIn(QUESTION_DIFFICULTIES)
  difficulty?: (typeof QUESTION_DIFFICULTIES)[number];

  @ApiPropertyOptional({ description: '知识点 id（空=不限）' })
  @IsOptional()
  @Matches(UUID, { message: '知识点 id 不合法' })
  knowledgePointId?: string;

  @ApiProperty({ description: '抽取数量（1–200）', example: 10 })
  @IsInt()
  @Min(1, { message: '抽取数量至少 1' })
  @Max(200, { message: '单条规则最多抽 200 道' })
  count!: number;

  @ApiProperty({ description: '每题分值（> 0，最多两位小数）', example: 5 })
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: '分值最多两位小数' })
  @Min(0.01, { message: '每题分值必须大于 0' })
  @Max(100, { message: '单题分值不能超过 100' })
  score!: number;

  @ApiPropertyOptional({ description: '规则顺序' })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class CreateExamPaperDto {
  @ApiProperty({ description: '试卷编号（唯一，形如 P-2026-0001）', example: 'P-2026-0001' })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '试卷编号不能为空' })
  @Matches(PAPER_CODE, { message: '试卷编号只能是 2–32 位字母、数字、- 或 _' })
  code!: string;

  @ApiProperty({ description: '试卷名称（中文）', maxLength: 200 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '中文名称不能为空' })
  @MaxLength(200)
  titleZh!: string;

  @ApiProperty({ description: '试卷名称（越南语）', maxLength: 200 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '越南语名称不能为空' })
  @MaxLength(200)
  titleVi!: string;

  @ApiPropertyOptional({ description: '试卷名称（英语）', maxLength: 200 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(200)
  titleEn?: string;

  @ApiPropertyOptional({ description: '备注', maxLength: 2000 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(2000)
  remark?: string;

  @ApiProperty({ description: '组卷方式', enum: PAPER_MODES })
  @IsIn(PAPER_MODES, { message: '组卷方式只能是 MANUAL 或 RANDOM' })
  mode!: (typeof PAPER_MODES)[number];

  @ApiProperty({ description: '及格线（> 0 且不超过总分）', example: 60 })
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: '及格线最多两位小数' })
  @Min(0.01, { message: '及格线必须大于 0' })
  passScore!: number;

  @ApiPropertyOptional({ description: '考试时长（分钟，5–480，默认 60）', example: 60 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(480)
  durationMinutes?: number;

  @ApiPropertyOptional({ description: '手动组卷的题目列表', type: [ExamPaperQuestionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200, { message: '一份试卷最多 200 道题' })
  @ValidateNested({ each: true })
  @Type(() => ExamPaperQuestionDto)
  questions?: ExamPaperQuestionDto[];

  @ApiPropertyOptional({ description: '随机组卷规则', type: [ExamPaperRuleDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30, { message: '随机规则最多 30 条' })
  @ValidateNested({ each: true })
  @Type(() => ExamPaperRuleDto)
  rules?: ExamPaperRuleDto[];
}

export class UpdateExamPaperDto extends CreateExamPaperDto {
  @ApiProperty({ description: '乐观锁版本号' })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ExamPaperQueryDto {
  @ApiPropertyOptional({ description: '页码，默认 1' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: '每页条数，默认 20', maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @ApiPropertyOptional({ description: '编号 / 名称关键字' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @ApiPropertyOptional({ description: '组卷方式', enum: PAPER_MODES })
  @IsOptional()
  @IsIn(PAPER_MODES)
  mode?: (typeof PAPER_MODES)[number];

  @ApiPropertyOptional({ description: '试卷状态', enum: PAPER_STATUSES })
  @IsOptional()
  @IsIn(PAPER_STATUSES)
  status?: (typeof PAPER_STATUSES)[number];
}

export class ExamPaperVersionDto {
  @ApiProperty({ description: '乐观锁版本号' })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ExamPaperDeleteQueryDto {
  @ApiProperty({ description: '乐观锁版本号' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

/** 随机规则试算：只传规则，不落库 */
export class PreviewExamPaperDto {
  @ApiProperty({ description: '待试算的随机规则', type: [ExamPaperRuleDto] })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ExamPaperRuleDto)
  rules!: ExamPaperRuleDto[];
}