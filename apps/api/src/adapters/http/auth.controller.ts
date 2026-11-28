import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { LoginResult } from '@em/shared';
import type { Request } from 'express';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { AllowPasswordChangePending } from '../../core/decorators/allow-password-change-pending.decorator';
import { Public } from '../../core/decorators/public.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { AuthService } from '../../modules/auth/auth.service';
import { ChangePasswordDto, LoginDto, RefreshTokenDto } from '../../modules/auth/dto/auth.dto';

interface TracedRequest extends Request {
  traceId?: string;
}

@ApiTags('认证')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  @ApiOperation({ summary: '账号密码登录，返回双令牌与权限快照' })
  login(@Body() dto: LoginDto, @Req() req: TracedRequest): Promise<LoginResult> {
    return this.authService.login(dto, {
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      traceId: req.traceId ?? '',
    });
  }

  @Public()
  @Post('refresh')
  @ApiOperation({ summary: '用 refreshToken 换取新的双令牌' })
  refresh(@Body() dto: RefreshTokenDto): Promise<LoginResult> {
    return this.authService.refresh(dto.refreshToken);
  }

  @AllowPasswordChangePending()
  @Post('logout')
  @ApiBearerAuth()
  @ApiOperation({ summary: '退出登录（记录审计）' })
  logout(@CurrentUser() auth: RequestAuth): Promise<{ loggedOut: true }> {
    return this.authService.logout(auth);
  }

  @AllowPasswordChangePending()
  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: '当前登录用户、角色、权限码与数据范围' })
  me(@CurrentUser() auth: RequestAuth) {
    return this.authService.me(auth);
  }

  @AllowPasswordChangePending()
  @Post('change-password')
  @ApiBearerAuth()
  @ApiOperation({ summary: '修改本人密码' })
  changePassword(@CurrentUser() auth: RequestAuth, @Body() dto: ChangePasswordDto) {
    return this.authService.changePassword(auth, dto);
  }
}