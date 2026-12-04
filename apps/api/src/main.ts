import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { APP_VERSION } from './core/app-version';
import { AuditService } from './core/audit/audit.service';
import { McpGateway } from './mcp/mcp-gateway';
import { McpRateLimitService } from './mcp/mcp-rate-limit.service';
import { createMcpTokenHandler, type McpTokenHandler } from './mcp/mcp-token.handler';
import { McpTokenService } from './mcp/mcp-token.service';
import { createMcpHttpHandler, type McpHttpHandler } from './mcp/mcp-http.handler';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const port = Number(config.get<string>('PORT') ?? 3200);
  const prefix = (config.get<string>('API_PREFIX') ?? '/api/v1').replace(/^\/+/, '');

  app.setGlobalPrefix(prefix, { exclude: ['meta/health'] });

  // M6-13（修 R-01）：CORS 只允许 CORS_ORIGINS 白名单，不再反射任意来源。
  // 生产由 Nginx 同源托管前端（无 Origin 或同源）时不走跨域；未配置白名单时一律拒绝跨域。
  const corsLogger = new Logger('CORS');
  const corsOrigins = (config.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  app.enableCors({
    origin: (origin, callback) => {
      // 无 Origin：curl / 同源页面 / 服务端调用，直接放行
      if (!origin) return callback(null, true);
      if (corsOrigins.includes(origin)) return callback(null, true);
      corsLogger.warn(`拒绝跨域来源 ${origin}（不在 CORS_ORIGINS 白名单）`);
      return callback(null, false);
    },
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      validationError: { target: false, value: false },
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('员工管理系统 API')
    .setDescription('Hệ thống quản lý nhân sự nhà máy / 工厂人员管理系统')
    .setVersion(APP_VERSION)
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swaggerConfig));

  const logger = new Logger('Bootstrap');
  // MCP Streamable HTTP（M5-01）：直接挂在 express 实例上，
  // 不进 Nest 路由链（否则会被 ValidationPipe / TransformInterceptor / 异常过滤器破坏 JSON-RPC 报文）
  const mcpEnabled = (config.get<string>('MCP_HTTP_ENABLED') ?? 'true').toLowerCase() !== 'false';
  if (mcpEnabled) {
    const mcpPath = config.get<string>('MCP_HTTP_PATH') ?? '/mcp';
    const httpInstance = app.getHttpAdapter().getInstance() as {
      all: (path: string, handler: McpHttpHandler) => void;
      post: (path: string, handler: McpTokenHandler) => void;
    };
    httpInstance.all(
      mcpPath,
      createMcpHttpHandler(app.get(McpGateway), app.get(McpRateLimitService), new Logger('McpHttp')),
    );
    // M5-03：client_credentials 令牌端点（同样不进 Nest 路由链，返回标准 OAuth2 字段）
    httpInstance.post(
      `${mcpPath}/oauth/token`,
      createMcpTokenHandler(
        app.get(McpGateway),
        app.get(McpTokenService),
        app.get(AuditService),
        new Logger('McpToken'),
      ),
    );
    logger.log(`MCP Streamable HTTP: http://localhost:${port}${mcpPath}`);
    logger.log(`MCP OAuth 令牌端点: http://localhost:${port}${mcpPath}/oauth/token`);
  }

  await app.listen(port);
  logger.log(`API 已启动: http://localhost:${port}/${prefix}`);
  logger.log(`Swagger 文档: http://localhost:${port}/docs`);
}

void bootstrap();