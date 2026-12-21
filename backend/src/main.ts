import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  // Importação do relatório mensal (milhares de linhas) e relatórios em PDF/Excel
  // enviados em base64 passam do limite padrão de 100 kb.
  app.useBodyParser('json', { limit: '25mb' });

  app.use(helmet());
  app.use(cookieParser());

  app.setGlobalPrefix(config.get('API_PREFIX', 'api'));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableCors({
    origin: config.get('APP_URL', 'http://localhost:5173'),
    credentials: true,
    // Nome do arquivo e total de linhas das exportações, lidos pelo front.
    exposedHeaders: ['Content-Disposition', 'X-Total-Count'],
  });

  const port = config.get<number>('PORT', 3000);
  await app.listen(port);
  console.log(`API de seguros ouvindo em http://localhost:${port}/${config.get('API_PREFIX', 'api')}`);
}

bootstrap();
