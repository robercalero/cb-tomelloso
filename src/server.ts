import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const browserDistFolder = join(__dirname, '../browser');
const SSR_TIMEOUT = parseInt(process.env['SSR_TIMEOUT'] ?? '30000', 10);

const app = express();
const angularApp = new AngularNodeAppEngine({
  // TODO: This is a security-sensitive option. Remove if not needed. For more information, see https://angular.dev/best-practices/security#configuring-trusted-proxy-headers
  trustProxyHeaders: ['x-forwarded-host', 'x-forwarded-proto'],
});

// Los orígenes locales solo se permiten fuera de producción. Render define
// RENDER=true automáticamente, así que el despliegue queda cubierto aunque
// NODE_ENV no llegue definido en el servicio de frontend.
const isProduction = process.env['NODE_ENV'] === 'production' || !!process.env['RENDER'];
const localDevSources = isProduction ? [] : ['http://localhost:*', 'http://127.0.0.1:*'];

app.use(compression());

app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    // Mismo criterio que el backend: HSTS de un año sin preload.
    strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:', ...localDevSources],
        connectSrc: [
          "'self'",
          ...localDevSources,
          'https://cb-tomelloso-api.onrender.com',
        ],
        fontSrc: ["'self'", 'https:', 'data:'],
        frameSrc: [
          "'self'",
          'https://www.youtube-nocookie.com',
          'https://player.vimeo.com',
          'https://www.google.com',
        ],
        workerSrc: ["'self'", 'blob:'],
      },
    },
  }),
);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');

  // La respuesta solo puede escribirse una vez. Si vence el timeout se sirve
  // el fallback CSR y hay que ignorar la respuesta de Angular cuando llegue
  // después; de lo contrario se produce ERR_HTTP_HEADERS_SENT y un
  // unhandledRejection que puede tumbar el proceso.
  let settled = false;

  const timeout = setTimeout(() => {
    if (settled || res.headersSent) return;
    settled = true;
    console.warn(`[SSR Timeout] ${req.method} ${req.url} — serving CSR fallback`);
    res.sendFile(join(browserDistFolder, 'index.html'), (err) => {
      if (err && !res.headersSent) next(err);
    });
  }, SSR_TIMEOUT);

  angularApp
    .handle(req)
    .then((response) => {
      clearTimeout(timeout);
      if (settled || res.headersSent) return;
      settled = true;
      if (response) {
        writeResponseToNodeResponse(response, res);
      } else {
        next();
      }
    })
    .catch((err) => {
      clearTimeout(timeout);
      if (settled || res.headersSent) return;
      settled = true;
      console.error('[SSR Error]', err);
      next(err);
    });
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[Express Error]', err);
  if (res.headersSent) return;
  res.status(500).sendFile(join(browserDistFolder, 'index.html'));
});

if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  const server = app.listen(port, (error) => {
    if (error) {
      throw error;
    }
    console.log(`Node Express server listening on http://localhost:${port}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      console.log('Server closed');
      process.exit(0);
    });
    setTimeout(() => {
      console.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

export const reqHandler = createNodeRequestHandler(app);
