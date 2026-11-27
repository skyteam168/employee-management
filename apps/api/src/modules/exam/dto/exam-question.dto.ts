import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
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

/** 题目编号：字母数字与 - _，2–32 位（rule.md §5：业务唯一键可读，形如 Q-2026-0001） */
const QUESTION_CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/;

/** 选项键：A/B/C…（1–8 位字母数字） */
const OPTION_KEY = /^[A-Za-z0-9]{1,8}$/;

/** UUID（知识点 id 校验） */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 题目配图 objectKey（M3-10）：形如 exam/202611/<uuid>.png，只接受本模块上传的键 */
const EXAM_IMAGE_KEY = /^exam\/\d{6}\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/;

export const QUESTION_TYPES = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'FILL_BLANK',
  'SHORT_ANSWER',
  'ANALYSIS',
  'PRACTICAL',
] as const;

/** 难度三档（M3-02） */
export const QUESTION_DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;

/** 审核发布四态（M3-02） */
export const QUESTION_STATUSES = ['DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED'] as const;

/** 题干/参考答案/解析的文本上限（Text 列，DTO 先拦一道） */
const TEXT_MAX = 4000;

/** 名称去首尾空白，纯空白视为未填 */
const trimText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** 分值与权重保留两位小数，避免浮点噪声入库 */
const toScore = ({ value }: { value: unknown }): unknown =>
  typeof value === 'number' || typeof value === 'string' ? Number(Number(value).toFixed(2)) : value;

/** 填空答案：前端传数组，去掉每项首尾空白与空项 */
const trimArray = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item.trim() : item)).filter((item) => item !== '')
    : value;

export class ExamQuestionOptionDto {
  @ApiProperty({ description: '选项键（同一题目内唯一）', example: 'A' })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '选项键不能为空' })
  @Matches(OPTION_KEY, { message: '选项键只能是 1–8 位字母或数字' })
  key!: string;

  @ApiProperty({ description: '选项内容（中文）', maxLength: 500 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '选项中文内容不能为空' })
  @MaxLength(500)
  textZh!: string;

  @ApiProperty({ description: '选项内容（越南语）', maxLength: 500 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '选项越南语内容不能为空' })
  @MaxLength(500)
  textVi!: string;

  @ApiPropertyOptional({ description: '选项内容（英语）', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  textEn?: string;

  @ApiPropertyOptional({ description: '选项配图 objectKey（M3-10，来自题目图片上传接口）' })
  @IsOptional()
  @IsString()
  @Matches(EXAM_IMAGE_KEY, { message: '选项配图 objectKey 格式不正确' })
  imageKey?: string;

  @ApiProperty({ description: '是否为正确选项' })
  @IsBoolean({ message: 'isCorrect 必须是布尔值' })
  isCorrect!: boolean;

  @ApiPropertyOptional({ description: '排序，升序展示', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;
}

export class ExamQuestionRubricDto {
  @ApiProperty({ description: '评分项（中文）', maxLength: 200 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '评分项中文名称不能为空' })
  @MaxLength(200)
  itemZh!: string;

  @ApiProperty({ description: '评分项（越南语）', maxLength: 200 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '评分项越南语名称不能为空' })
  @MaxLength(200)
  itemVi!: string;

  @ApiPropertyOptional({ description: '评分项（英语）', maxLength: 200 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(200)
  itemEn?: string;

  @ApiProperty({ description: '分项分值（合计必须等于题目分值）', example: 20 })
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1000)
  maxScore!: number;

  @ApiPropertyOptional({ description: '评分标准（中文）', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  criteriaZh?: string;

  @ApiPropertyOptional({ description: '评分标准（越南语）', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  criteriaVi?: string;

  @ApiPropertyOptional({ description: '排序，升序展示', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9999)
  sortOrder?: number;
}

export class CreateExamQuestionDto {
  @ApiProperty({ description: '题目编号（唯一）', example: 'Q-2026-0001' })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '题目编号不能为空' })
  @Matches(QUESTION_CODE, { message: '题目编号只能是 2–32 位字母、数字、- 或 _' })
  code!: string;

  @ApiProperty({ description: '题型', enum: QUESTION_TYPES })
  @IsIn(QUESTION_TYPES, { message: '题型只能是七类之一' })
  type!: (typeof QUESTION_TYPES)[number];

  @ApiProperty({ description: '题干（中文）' })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '题干中文不能为空' })
  @MaxLength(TEXT_MAX)
  contentZh!: string;

  @ApiProperty({ description: '题干（越南语）' })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty({ message: '题干越南语不能为空' })
  @MaxLength(TEXT_MAX)
  contentVi!: string;

  @ApiPropertyOptional({ description: '题干（英语，选填）' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(TEXT_MAX)
  contentEn?: string;

  @ApiPropertyOptional({ description: '题干配图 objectKey（M3-10，来自题目图片上传接口）' })
  @IsOptional()
  @IsString()
  @Matches(EXAM_IMAGE_KEY, { message: '题干配图 objectKey 格式不正确' })
  imageKey?: string;

  @ApiPropertyOptional({ description: '填空题标准答案（按空顺序）', type: [String] })
  @IsOptional()
  @Transform(trimArray)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  fillAnswers?: string[];

  @ApiPropertyOptional({ description: '简答题 / 分析题参考答案（中文）' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(TEXT_MAX)
  answerZh?: string;

  @ApiPropertyOptional({ description: '简答题 / 分析题参考答案（越南语）' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(TEXT_MAX)
  answerVi?: string;

  @ApiPropertyOptional({ description: '解析（中文）' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(TEXT_MAX)
  analysisZh?: string;

  @ApiPropertyOptional({ description: '解析（越南语）' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(TEXT_MAX)
  analysisVi?: string;

  @ApiPropertyOptional({ description: '本题默认分值', default: 5, example: 5 })
  @IsOptional()
  @Transform(toScore)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1000)
  score?: number;

  @ApiPropertyOptional({ description: '备注', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  remark?: string;

  @ApiPropertyOptional({
    description: '难度（M3-02，默认 MEDIUM）',
    enum: QUESTION_DIFFICULTIES,
    default: 'MEDIUM',
  })
  @IsOptional()
  @IsIn(QUESTION_DIFFICULTIES, { message: '难度只能是 EASY / MEDIUM / HARD 之一' })
  difficulty?: (typeof QUESTION_DIFFICULTIES)[number];

  @ApiPropertyOptional({
    description: '知识点标签 id 列表（M3-02，可不打标签；传入时必须存在且启用）',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Matches(UUID, { each: true, message: '知识点 id 格式不正确' })
  knowledgePointIds?: string[];

  @ApiPropertyOptional({ description: '选项（选择题 / 判断题）', type: [ExamQuestionOptionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(26)
  @ValidateNested({ each: true })
  @Type(() => ExamQuestionOptionDto)
  options?: ExamQuestionOptionDto[];

  @ApiPropertyOptional({ description: '实操评分表（实操题必填）', type: [ExamQuestionRubricDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ExamQuestionRubricDto)
  rubrics?: ExamQuestionRubricDto[];
}

/** 编辑：整体覆盖式更新，字段与新建一致，另带 version 做乐观锁 */
export class UpdateExamQuestionDto extends CreateExamQuestionDto {
  @ApiProperty({ description: '乐观锁版本号（取自详情）' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class ExamQuestionQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @ApiPropertyOptional({ description: '题目编号 / 题干关键字（中越英）' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(64)
  keyword?: string;

  @ApiPropertyOptional({ description: '题型筛选', enum: QUESTION_TYPES })
  @IsOptional()
  @IsIn(QUESTION_TYPES, { message: '题型只能是七类之一' })
  type?: (typeof QUESTION_TYPES)[number];

  @ApiPropertyOptional({ description: '难度筛选（M3-02）', enum: QUESTION_DIFFICULTIES })
  @IsOptional()
  @IsIn(QUESTION_DIFFICULTIES, { message: '难度只能是 EASY / MEDIUM / HARD 之一' })
  difficulty?: (typeof QUESTION_DIFFICULTIES)[number];

  @ApiPropertyOptional({ description: '审核状态筛选（M3-02）', enum: QUESTION_STATUSES })
  @IsOptional()
  @IsIn(QUESTION_STATUSES, { message: '审核状态只能是 DRAFT / PENDING / PUBLISHED / REJECTED 之一' })
  status?: (typeof QUESTION_STATUSES)[number];

  @ApiPropertyOptional({ description: '知识点 id 筛选（M3-02）' })
  @IsOptional()
  @IsString()
  @Matches(UUID, { message: '知识点 id 格式不正确' })
  knowledgePointId?: string;
}

/** 删除：带 version 做乐观锁，避免两人同时改删 */
export class ExamQuestionDeleteQueryDto {
  @ApiProperty({ description: '乐观锁版本号（取自详情）' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

/** 提交审核 / 撤回：带 version 做乐观锁（M3-02） */
export class ExamQuestionVersionDto {
  @ApiProperty({ description: '乐观锁版本号（取自详情或列表）' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

/** 审核：通过即发布，驳回必须写意见（M3-02） */
export class ReviewExamQuestionDto extends ExamQuestionVersionDto {
  @ApiProperty({ description: '审核动作：APPROVE 通过并发布 / REJECT 驳回', enum: ['APPROVE', 'REJECT'] })
  @IsIn(['APPROVE', 'REJECT'], { message: '审核动作只能是 APPROVE 或 REJECT' })
  action!: 'APPROVE' | 'REJECT';

  @ApiPropertyOptional({ description: '审核意见（驳回时必填，至少 2 个字）', maxLength: 500 })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(500)
  remark?: string;
}