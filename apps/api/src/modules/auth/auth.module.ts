import { Module } from '@nestjs/common';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';

@Module({
  providers: [AuthRepository, AuthService, TokenService],
  exports: [AuthService, TokenService],
})
export class AuthModule {}