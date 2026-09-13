import { NestFactory, Reflector } from '@nestjs/core';
import { ValidationPipe, Logger, ClassSerializerInterceptor } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import compression from 'compression';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  // Tras el proxy de Render: req.ip/X-Forwarded-For reales (throttle e IP).
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  const logger = new Logger('Bootstrap');

  // Fail-fast en producción: sin estas, Stripe redirige a localhost y
  // las imágenes/mails salen con URLs rotas.
  if (process.env.NODE_ENV === 'production') {
    for (const key of ['BASE_URL', 'FRONTEND_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET']) {
      const value = process.env[key] ?? '';
      if (!value || value.includes('localhost')) {
        throw new Error(`${key} debe estar configurada en producción (sin localhost)`);
      }
    }
  }

  const apiPrefix = process.env.API_PREFIX ?? 'api/v1';
  app.setGlobalPrefix(apiPrefix);

  // ── 1. CORS — must be FIRST, before helmet and any other middleware ──
  const corsOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map(o => o.trim())
    : ['http://localhost:4200'];
  // AGENTS.md: CORS must always include the production frontend URL
  const PRODUCTION_ORIGIN = 'https://cb-tomelloso.onrender.com';
  const allowedOrigins = process.env.NODE_ENV === 'production'
    ? [...new Set(corsOrigins.filter(o => !o.includes('localhost')).concat(PRODUCTION_ORIGIN))]
    : [...new Set(corsOrigins.concat(PRODUCTION_ORIGIN))];
  logger.log(`CORS allowed origins: ${JSON.stringify(allowedOrigins)}`);
  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  });

  // ── 2. Helmet — after CORS so preflight OPTIONS aren't blocked ──
  // NOTE: default Helmet CSP uses img-src 'self' which would block
  // cross-origin images (media proxy, placehold.co, fbcdn CDN)
  // and connect-src 'self' which would block API calls from the frontend.
  // Both are derived dynamically: en dev se permite cualquier localhost
  // (cualquier puerto: 3000, 3001, ...) para no romper diagnósticos con
  // PORT alternativo; en prod solo los orígenes permitidos.
  const isProd = process.env.NODE_ENV === 'production';
  const localDevSources = ['http://localhost:*', 'http://127.0.0.1:*', 'ws://localhost:*', 'ws://127.0.0.1:*'];
  const imgSrc = isProd
    ? ["'self'", 'data:', 'blob:', 'https:', ...allowedOrigins]
    : ["'self'", 'data:', 'blob:', 'https:', ...localDevSources, ...allowedOrigins];
  const connectSrc = isProd
    ? ["'self'", ...allowedOrigins]
    : ["'self'", ...localDevSources, ...allowedOrigins];
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'img-src': imgSrc,
        'connect-src': connectSrc,
        'font-src': ["'self'", 'https:', 'data:'],
      },
    },
  }));
  app.use(compression());

  // ── 3. Request logging + timeout (with CORS headers in 504 response) ──
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    logger.log(`→ ${req.method} ${req.path}`);
    res.setTimeout(55000, () => {
      logger.error(`Timeout: ${req.method} ${req.originalUrl} — no respondió en 55s`);
      // Si el handler ya respondió, no intentar una segunda respuesta.
      if (res.headersSent || res.writableEnded) return;
      // Include CORS header so the browser shows the real error, not "CORS blocked"
      const origin = req.headers.origin;
      if (origin && allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
      }
      res.status(504).json({
        statusCode: 504,
        message: 'Gateway Timeout — el servidor no respondió a tiempo',
        error: 'Gateway Timeout',
      });
    });
    res.on('finish', () => {
      logger.log(`← ${req.method} ${req.path} ${res.statusCode} — ${Date.now() - start}ms`);
    });
    next();
  });

  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  }));

  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));

  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('CB Tomelloso API')
      .setDescription('API REST oficial del Club Baloncesto Tomelloso')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('docs', app, document);
    logger.log(`Swagger disponible en: http://localhost:${process.env.PORT ?? 3000}/docs`);
  }

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  logger.log(`Backend CB Tomelloso corriendo en: http://localhost:${port}/${apiPrefix} (bind 0.0.0.0:${port})`);
}
bootstrap();
