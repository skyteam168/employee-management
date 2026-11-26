import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { DictService } from '../../modules/dict/dict.service';
import {
  CreateDictDto,
  CreateDictItemDto,
  UpdateDictDto,
  UpdateDictItemDto,
} from '../../modules/dict/dto/dict.dto';

@ApiTags('字典')
@ApiBearerAuth()
@Controller('dicts')
export class DictController {
  constructor(private readonly dictService: DictService) {}

  @Get()
  @RequirePermissions(PERM.DICT_READ)
  @ApiOperation({ summary: '字典清单（含明细数量）' })
  list() {
    return this.dictService.list();
  }

  /** 明细属于通用参考数据，登录用户即可读取（表单下拉需要） */
  @Get(':code/items')
  @ApiOperation({ summary: '按编码取字典明细（表单下拉通用）' })
  items(@Param('code') code: string) {
    return this.dictService.itemsByCode(code);
  }

  @Post()
  @RequirePermissions(PERM.DICT_MANAGE)
  @ApiOperation({ summary: '新增字典' })
  create(@Body() dto: CreateDictDto, @CurrentUser() auth: RequestAuth) {
    return this.dictService.create(dto, auth);
  }

  @Patch(':id')
  @RequirePermissions(PERM.DICT_MANAGE)
  @ApiOperation({ summary: '编辑字典' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateDictDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.dictService.update(id, dto, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.DICT_MANAGE)
  @ApiOperation({ summary: '删除字典（有明细时拒绝）' })
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() auth: RequestAuth) {
    return this.dictService.remove(id, auth);
  }
}

@ApiTags('字典')
@ApiBearerAuth()
@Controller('dict-items')
export class DictItemController {
  constructor(private readonly dictService: DictService) {}

  @Get()
  @RequirePermissions(PERM.DICT_READ)
  @ApiOperation({ summary: '按字典 id 取全部明细（管理视角，含停用项）' })
  list(@Query('dictId', new ParseUUIDPipe()) dictId: string) {
    return this.dictService.itemsByDictId(dictId);
  }

  @Post()
  @RequirePermissions(PERM.DICT_MANAGE)
  @ApiOperation({ summary: '新增字典明细' })
  create(@Body() dto: CreateDictItemDto, @CurrentUser() auth: RequestAuth) {
    return this.dictService.createItem(dto, auth);
  }

  @Patch(':id')
  @RequirePermissions(PERM.DICT_MANAGE)
  @ApiOperation({ summary: '编辑字典明细' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateDictItemDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.dictService.updateItem(id, dto, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.DICT_MANAGE)
  @ApiOperation({ summary: '删除字典明细' })
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() auth: RequestAuth) {
    return this.dictService.removeItem(id, auth);
  }
}