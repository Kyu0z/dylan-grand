import 'reflect-metadata';
import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { RealtimeService } from './realtime/realtime.service';
import { AppModule } from './app.module';
import { API_MESSAGE_HEADER, ApiExceptionFilter, ApiMessageInterceptor } from './common/http/api-messages';
import { SWAGGER_TAGS } from './swagger/swagger-tags';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  const origins = (process.env.CORS_ALLOWED_ORIGINS ?? 'http://localhost:3000,http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({ origin: origins, exposedHeaders: [API_MESSAGE_HEADER] });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalInterceptors(new ApiMessageInterceptor());
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  // Swagger is intentionally opt-in in production, until access protection is implemented.
  const docsEnabled = process.env.SWAGGER_ENABLED === 'true' ||
    (process.env.NODE_ENV !== 'production' && process.env.SWAGGER_ENABLED !== 'false');

  if (docsEnabled) {
    const documentBuilder = new DocumentBuilder()
      .setTitle('Dylan Grand Hotel | REST API')
      .setDescription([
        'Single-hotel booking and management API.',
        '',
        '**Current phase: database-backed API workflows (development / Swagger testing).**',
        '- **DB**: Room Types, Physical Rooms, rates, continuous availability, booking, check-in/out, housekeeping, manual payments/refunds, extras, accounts and reports.',
        '- **PAYMENTS**: manual ledger and opt-in sandbox or local mock online payments. No live card capture.',
        '- **SECURITY**: staff endpoints require Bearer JWT + RBAC; use auth/setup-admin once in development, then auth/login.',
        '- **OPERATIONS**: check-out is exclusive, all dates use Asia/Ho_Chi_Minh hotel business date, expired holds release inventory.',
        '',
        'One API for **User Site** (Next.js) and **Admin Site** (React/Vite). Customer authentication integration is available; other frontend workflows remain independent.',
      ].join('\n'))
      .setVersion('1.0.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'JWT access token from POST /api/v1/auth/login.' }, 'access-token');

    for (const tag of SWAGGER_TAGS) {
      documentBuilder.addTag(tag.name, tag.description);
    }

    const config = documentBuilder.build();
    const documentFactory = () => SwaggerModule.createDocument(app, config, {
      autoTagControllers: false,
      operationIdFactory: (controller, method) => `${controller}_${method}`,
    });

    SwaggerModule.setup('api/docs', app, documentFactory, {
      jsonDocumentUrl: 'api/docs/json',
      yamlDocumentUrl: 'api/docs/yaml',
      customSiteTitle: 'Dylan Grand Hotel | API Reference',
      customCss: `
        .swagger-ui .topbar { background: #19352a; border-bottom: 3px solid #b9a27a; }
        .swagger-ui .topbar .download-url-wrapper { display: none; }
        .swagger-ui .info hgroup.main h2, .swagger-ui .info .title { color: #19352a; }
        .swagger-ui .opblock-tag { border-bottom-color: #ded8cc; }
        .swagger-ui .opblock-tag:hover { background: #f6f3ec; }
        .swagger-ui .btn.execute { background: #254b3d; border-color: #254b3d; }
        .swagger-ui .information-container { padding-top: 12px; }
      `,
      swaggerOptions: {
        docExpansion: 'none',
        filter: true,
        deepLinking: true,
        displayRequestDuration: true,
        persistAuthorization: false,
        tryItOutEnabled: false,
        defaultModelsExpandDepth: 0,
        tagsSorter: 'none',
        operationsSorter: 'method',
      },
    });
  }

  const port = Number(process.env.PORT ?? 4000);
  await app.init();
  app.get(RealtimeService).attach(app.getHttpServer(), origins);
  app.enableShutdownHooks();
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
