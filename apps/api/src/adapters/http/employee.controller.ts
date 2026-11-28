import { Controller, Get, Query, Res } from '@nestjs/common';
import {
  Body,
  Delete,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type {
  EmployeeDetail,
  EmployeeImportResult,
  EmployeePhotoUploadResult,
  PageResult,
} from '@em/shared';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { EmployeeService } from '../../modules/employee/employee.service';
import { EmployeePhotoService } from '../../modules/employee/employee-photo.service';
import {
  CreateEmployeeDto,
  EmployeeQueryDto,
  UpdateEmployeeDto,
} from '../../modules/employee/dto/employee.dto';

@ApiTags('员工档案')
@ApiBearerAuth()
@Controller('employees')
export class EmployeeController {
  constructor(
    private readonly employeeService: EmployeeService,
    private readonly photoService: EmployeePhotoService,
  ) {}

  @Get()
  @RequirePermissions(PERM.EMPLOYEE_READ)
  @ApiOperation({ summary: '员工分页列表（按数据范围与关键字筛选，敏感字段自动掩码）' })
  list(
    @Query() query: EmployeeQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<PageResult<EmployeeDetail>> {
    return this.employeeService.list(query, auth);
  }

  @Get('export')
  @RequirePermissions(PERM.EMPLOYEE_EXPORT)
  @ApiOperation({ summary: '导出员工花名册 Excel（受数据范围与脱敏限制）' })
  async export(
    @Query() query: EmployeeQueryDto,
    @CurrentUser() auth: RequestAuth,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.employeeService.export(query, auth);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="employees.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(Buffer.from(buffer as ArrayBuffer));
  }

  @Get('import-template')
  @RequirePermissions(PERM.EMPLOYEE_IMPORT)
  @ApiOperation({ summary: '下载员工导入模板（含填写说明）' })
  async importTemplate(@CurrentUser() auth: RequestAuth, @Res() res: Response): Promise<void> {
    const { buffer, filename } = await this.employeeService.importTemplate(auth);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="employee-import-template.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(Buffer.from(buffer));
  }

  @Post('import')
  @RequirePermissions(PERM.EMPLOYEE_IMPORT)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Excel 导入员工（逐行校验，返回失败行号与原因，单文件 ≤ 5MB / 1000 行）' })
  import(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeImportResult> {
    return this.employeeService.importExcel(file, auth);
  }

  @Post('photo')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: '上传员工照片（M6-27，≤ 5MB，PNG/JPG/WEBP，返回 fileId 回填 photoFileId）' })
  uploadPhoto(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeePhotoUploadResult> {
    return this.photoService.upload(auth, file);
  }

  @Get(':id/photo')
  @RequirePermissions(PERM.EMPLOYEE_READ)
  @ApiOperation({ summary: '读取员工照片（与详情同一套数据范围校验，无照片返回 9002）' })
  async photo(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, mimeType } = await this.photoService.read(auth, id);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buffer);
  }

  @Get(':id')
  @RequirePermissions(PERM.EMPLOYEE_READ)
  @ApiOperation({ summary: '员工详情（敏感字段按权限解密，解密会写审计）' })
  detail(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<EmployeeDetail> {
    return this.employeeService.detail(id, auth);
  }

  @Post()
  @RequirePermissions(PERM.EMPLOYEE_CREATE)
  @ApiOperation({ summary: '新增员工（身份证 AES 加密落库，自动推导车间/部门/班组）' })
  create(@Body() dto: CreateEmployeeDto, @CurrentUser() auth: RequestAuth) {
    return this.employeeService.create(dto, auth);
  }

  @Patch(':id')
  @RequirePermissions(PERM.EMPLOYEE_UPDATE)
  @ApiOperation({ summary: '编辑员工（支持 version 乐观锁）' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateEmployeeDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.employeeService.update(id, dto, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.EMPLOYEE_DELETE)
  @ApiOperation({ summary: '删除员工（软删除，保留历史）' })
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() auth: RequestAuth) {
    return this.employeeService.remove(id, auth);
  }
}