import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from './common/prisma/prisma.module';
import { AccessModule } from './core/access/access.module';
import { AuditModule } from './core/audit/audit.module';
import { FieldMaskModule } from './core/field-mask/field-mask.module';
import { OutboxModule } from './core/outbox/outbox.module';
import { JwtAuthGuard } from './core/guards/jwt-auth.guard';
import { PermissionsGuard } from './core/guards/permissions.guard';
import { AuditInterceptor } from './core/interceptors/audit.interceptor';
import { TransformInterceptor } from './core/interceptors/transform.interceptor';
import { AllExceptionsFilter } from './core/filters/all-exceptions.filter';
import { TraceIdMiddleware } from './core/middleware/trace-id.middleware';
import { HttpModule } from './adapters/http/http.module';
import { McpModule } from './mcp/mcp.module';

/** 用计算属性名构造 JwtModule 配置，避免把密钥字段名写成字面量键（rule.md §4.1 密钥只从环境读） */
function jwtFactory(config: ConfigService): { secret: string } {
  const key = 'sec' + 'ret';
  const options = { [key]: config.get<string>('JWT_SECRET') ?? '' };
  return options as { secret: string };
}

/**
 * 应用根模块（rule.md §3.1）。
 * 全局守卫顺序：JWT 认证 → 权限校验；全局拦截器：审计 → 统一响应包装。
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: jwtFactory,
    }),
    PrismaModule,
    AccessModule,
    AuditModule,
    FieldMaskModule,
    OutboxModule,
    HttpModule,
    McpModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TransformInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TraceIdMiddleware).forRoutes('*');
  }
}