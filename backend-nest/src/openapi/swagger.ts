import type { INestApplication } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { AppConfig } from '../config/env';

/**
 * 按配置注册 OpenAPI 文档。
 *
 * 文档地址固定为 /docs，JSON 地址为 /openapi.json，与现有 FastAPI 后端习惯一致。
 * 只有 DOCS_ENABLED=true 时才注册路由；生产环境默认关闭。
 */
export function setupSwagger(
  app: INestApplication,
  configService: ConfigService<AppConfig, true>,
): void {
  if (!configService.getOrThrow('DOCS_ENABLED')) {
    return;
  }

  const appName = configService.getOrThrow('APP_NAME');
  const appVersion = configService.getOrThrow('APP_VERSION');

  const config = new DocumentBuilder()
    .setTitle(appName)
    .setDescription(
      'Sprig AI Node 后端基础架构。统一响应结构为 { code, message, data }。',
    )
    .setVersion(appVersion)
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          '登录接口获取 accessToken 后填写，Swagger 会自动添加 Bearer 前缀。',
      },
      'access-token',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('docs', app, document, {
    // 与 Python 后端保持一致，文档不跟随 /api/v1 前缀。
    useGlobalPrefix: false,
    jsonDocumentUrl: '/openapi.json',
    customSiteTitle: `${appName} Docs`,
  });
}
