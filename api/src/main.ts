import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { assertConfig, config } from './config';
import { AppModule } from './app.module';

async function bootstrap() {
  assertConfig();
  const log = new Logger('Main');
  if (config.role === 'worker') {
    const app = await NestFactory.createApplicationContext(AppModule, { logger: ['log', 'error', 'warn'] });
    app.enableShutdownHooks();
    log.log('Super Gestion - HR worker started');
    return;
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['log', 'error', 'warn'] });
  app.useBodyParser('json', { limit: '1mb' }); // organisation logo upload (base64) exceeds the 100 KB default
  app.use(helmet());
  app.setGlobalPrefix('api');
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  app.enableShutdownHooks();
  const doc = new DocumentBuilder().setTitle('Super Gestion - HR API').setDescription('Multi-tenant ERP: HR, planning, attendance control, payroll, reporting').setVersion('1.0').addBearerAuth().build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc));
  await app.listen(config.port, '0.0.0.0');
  log.log(`Super Gestion - HR API listening on :${config.port}`);
}
bootstrap().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
