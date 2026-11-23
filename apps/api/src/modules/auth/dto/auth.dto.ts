import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ description: '登录名', example: 'admin' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(64)
  username!: string;

  @ApiProperty({ description: '密码', example: 'Admin@2026' })
  @IsString()
  @IsNotEmpty()
  @MinLength(6)
  @MaxLength(64)
  password!: string;
}

export class RefreshTokenDto {
  @ApiProperty({ description: '登录时下发的 refreshToken' })
  @IsString()
  @IsNotEmpty()
  refreshToken!: string;
}

export class ChangePasswordDto {
  @ApiProperty({ description: '原密码' })
  @IsString()
  @IsNotEmpty()
  oldPassword!: string;

  @ApiProperty({ description: '新密码，至少 8 位且包含字母与数字' })
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, { message: '新密码必须同时包含字母和数字' })
  newPassword!: string;
}

export class LoginMetaDto {
  @ApiPropertyOptional({ description: '客户端 IP（服务端自动取）' })
  @IsOptional()
  @IsString()
  ip?: string;
}