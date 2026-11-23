import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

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

  await app.listen(port);
  const logger = new Logger('Bootstrap');
  logger.log(`API 已启动: http://localhost:${port}/${prefix}`);
  logger.log(`Swagger 文档: http://localhost:${port}/docs`);
}

void bootstrap();