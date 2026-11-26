import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { McpGateway } from './mcp/mcp-gateway';
import { createMcpHttpHandler, type McpHttpHandler } from './mcp/mcp-http.handler';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const port = Number(config.get<string>('PORT') ?? 3200);
  const prefix = (config.get<string>('API_PREFIX') ?? '/api/v1').replace(/^\/+/, '');

  app.setGlobalPrefix(prefix, { exclude: ['meta/health'] });
  app.enableCors({ origin: true, credentials: true });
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
    .setVersion('0.1.0')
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
    };
    httpInstance.all(mcpPath, createMcpHttpHandler(app.get(McpGateway), new Logger('McpHttp')));
    logger.log(`MCP Streamable HTTP: http://localhost:${port}${mcpPath}`);
  }

  await app.listen(port);
  logger.log(`API 已启动: http://localhost:${port}/${prefix}`);
  logger.log(`Swagger 文档: http://localhost:${port}/docs`);
}

void bootstrap();