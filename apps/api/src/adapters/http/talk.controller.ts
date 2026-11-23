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
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { PageResult, TalkAttachmentItem, TalkDetail, TalkFollowUpItem, TalkFollowUpSummary, TalkListItem, TalkSummary } from '@em/shared';
import { Audit } from '../../core/decorators/audit.decorator';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { CreateTalkDto, TalkQueryDto, UpdateTalkDto } from '../../modules/talk/dto/talk.dto';
import {
  CreateFollowUpDto,
  FollowUpQueryDto,
  UpdateFollowUpDto,
} from '../../modules/talk/dto/talk-follow-up.dto';
import { TALK_ATTACHMENT_MAX_SIZE, TalkService } from '../../modules/talk/talk.service';

/**
 * 谈话记录接口（M2-01）。
 * 权限：talk:record:read / create / update / delete；数据范围与保密级别在 Service 内强制校验。
 * 路由顺序注意：静态段（summary/attachments）声明在 `:id` 之前。
 */
@ApiTags('谈话记录')
@ApiBearerAuth()
@Controller('talks')
export class TalkController {
  constructor(private readonly talkService: TalkService) {}

  @Get()
  @RequirePermissions(PERM.TALK_READ)
  @ApiOperation({ summary: '谈话记录分页列表（数据范围内，机密正文按权限遮蔽）' })
  list(
    @Query() query: TalkQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<PageResult<TalkListItem>> {
    return this.talkService.list(auth, query);
  }

  @Get('summary')
  @RequirePermissions(PERM.TALK_READ)
  @ApiOperation({ summary: '谈话记录概要统计（总数/本月/机密/涉及人数/类型分布）' })
  summary(@Query() query: TalkQueryDto, @CurrentUser() auth: RequestAuth): Promise<TalkSummary> {
    return this.talkService.summary(auth, query);
  }

  @Get('attachments/:attachmentId/download')
  @RequirePermissions(PERM.TALK_READ)
  @ApiOperation({ summary: '下载谈话附件（校验数据范围与保密级别）' })
  async download(
    @Param('attachmentId', new ParseUUIDPipe()) attachmentId: string,
    @Query('talkId', new ParseUUIDPipe()) talkId: string,
    @CurrentUser() auth: RequestAuth,
    @Res() res: Response,
  ): Promise<void> {
    const { fileName, mimeType, buffer } = await this.talkService.downloadAttachment(
      auth,
      talkId,
      attachmentId,
    );
    res.setHeader('Content-Type', mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    res.send(buffer);
  }

  @Get('follow-ups')
  @RequirePermissions(PERM.TALK_FOLLOWUP_READ)
  @ApiOperation({ summary: '跟进待办分页列表（可筛状态 / 逾期 / 责任人，口径与统计一致）' })
  listFollowUps(
    @Query() query: FollowUpQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<PageResult<TalkFollowUpItem>> {
    return this.talkService.listFollowUps(auth, query);
  }

  @Get('follow-ups/summary')
  @RequirePermissions(PERM.TALK_FOLLOWUP_READ)
  @ApiOperation({ summary: '跟进待办统计（待办 / 逾期 / 7 天内到期 / 已完成）' })
  followUpSummary(
    @Query() query: FollowUpQueryDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<TalkFollowUpSummary> {
    return this.talkService.followUpSummary(auth, query);
  }

  @Get(':id')
  @RequirePermissions(PERM.TALK_READ)
  @ApiOperation({ summary: '谈话记录详情（含参与人与附件，机密内容按权限遮蔽）' })
  detail(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<TalkDetail> {
    return this.talkService.detail(auth, id);
  }

  @Post()
  @RequirePermissions(PERM.TALK_CREATE)
  @Audit('talk', 'create')
  @ApiOperation({ summary: '新建谈话记录' })
  create(@Body() dto: CreateTalkDto, @CurrentUser() auth: RequestAuth): Promise<TalkDetail> {
    return this.talkService.create(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions(PERM.TALK_UPDATE)
  @Audit('talk', 'update')
  @ApiOperation({ summary: '编辑谈话记录（乐观锁：传 version）' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTalkDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<TalkDetail> {
    return this.talkService.update(auth, id, dto);
  }

  @Delete(':id')
  @RequirePermissions(PERM.TALK_DELETE)
  @Audit('talk', 'delete')
  @ApiOperation({ summary: '删除谈话记录（软删除）' })
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ ok: true }> {
    return this.talkService.remove(auth, id);
  }

  @Post(':id/attachments')
  @RequirePermissions(PERM.TALK_UPDATE)
  @Audit('talk', 'upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: TALK_ATTACHMENT_MAX_SIZE } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: '上传谈话附件（pdf/图片/office 文档，≤10MB）' })
  upload(
    @Param('id', new ParseUUIDPipe()) id: string,
    @UploadedFile()
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined,
    @CurrentUser() auth: RequestAuth,
  ): Promise<TalkAttachmentItem> {
    return this.talkService.uploadAttachment(auth, id, file);
  }

  @Delete(':id/attachments/:attachmentId')
  @RequirePermissions(PERM.TALK_UPDATE)
  @Audit('talk', 'attachment-delete')
  @ApiOperation({ summary: '删除谈话附件' })
  removeAttachment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('attachmentId', new ParseUUIDPipe()) attachmentId: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ ok: true }> {
    return this.talkService.removeAttachment(auth, id, attachmentId);
  }

  @Get(':id/follow-ups')
  @RequirePermissions(PERM.TALK_FOLLOWUP_READ)
  @ApiOperation({ summary: '某条谈话记录下的跟进事项（机密谈话按内容权限管控）' })
  listTalkFollowUps(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<TalkFollowUpItem[]> {
    return this.talkService.listFollowUpsByTalk(auth, id);
  }

  @Post(':id/follow-ups')
  @RequirePermissions(PERM.TALK_FOLLOWUP_UPDATE)
  @Audit('talk', 'followup-create')
  @ApiOperation({ summary: '新建跟进事项（责任人 + 截止日期）' })
  createFollowUp(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreateFollowUpDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<TalkFollowUpItem> {
    return this.talkService.createFollowUp(auth, id, dto);
  }

  @Patch(':id/follow-ups/:followUpId')
  @RequirePermissions(PERM.TALK_FOLLOWUP_UPDATE)
  @Audit('talk', 'followup-update')
  @ApiOperation({ summary: '编辑跟进事项 / 标记完成（乐观锁：传 version）' })
  updateFollowUp(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('followUpId', new ParseUUIDPipe()) followUpId: string,
    @Body() dto: UpdateFollowUpDto,
    @CurrentUser() auth: RequestAuth,
  ): Promise<TalkFollowUpItem> {
    return this.talkService.updateFollowUp(auth, id, followUpId, dto);
  }

  @Delete(':id/follow-ups/:followUpId')
  @RequirePermissions(PERM.TALK_FOLLOWUP_UPDATE)
  @Audit('talk', 'followup-delete')
  @ApiOperation({ summary: '删除跟进事项（软删除）' })
  deleteFollowUp(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('followUpId', new ParseUUIDPipe()) followUpId: string,
    @CurrentUser() auth: RequestAuth,
  ): Promise<{ ok: true }> {
    return this.talkService.deleteFollowUp(auth, id, followUpId);
  }
}