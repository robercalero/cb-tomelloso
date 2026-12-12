import type { NextFunction, Request, Response } from 'express';

export const DEFAULT_SSR_TIMEOUT_MS = 8_000;

/** Devuelve un timeout válido y positivo; si no, el valor por defecto. */
export function resolveSsrTimeout(raw: string | undefined, fallback = DEFAULT_SSR_TIMEOUT_MS): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface SsrAngularApp {
  handle(req: Request): Promise<unknown>;
}

export interface SsrMiddlewareOptions {
  timeoutMs: number;
  indexHtmlPath: string;
  writeResponse: (response: unknown, res: Response) => void;
  warn?: (message: string) => void;
  logError?: (message: string, error: unknown) => void;
}

/**
 * Middleware SSR con fallback CSR y una única respuesta garantizada.
 *
 * Si Angular no responde a tiempo se envía `index.html`; cuando la respuesta
 * tardía de Angular llega después se ignora, evitando ERR_HTTP_HEADERS_SENT.
 */
export function createSsrMiddleware(angularApp: SsrAngularApp, options: SsrMiddlewareOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    let settled = false;

    const timeout = setTimeout(() => {
      if (settled || res.headersSent) return;
      settled = true;
      options.warn?.(`[SSR Timeout] ${req.method} ${req.url} — serving CSR fallback`);
      res.sendFile(options.indexHtmlPath, (err) => {
        if (err && !res.headersSent) next(err);
      });
    }, options.timeoutMs);

    angularApp
      .handle(req)
      .then((response) => {
        clearTimeout(timeout);
        if (settled || res.headersSent) return;
        settled = true;
        if (response) {
          options.writeResponse(response, res);
        } else {
          next();
        }
      })
      .catch((err) => {
        clearTimeout(timeout);
        if (settled || res.headersSent) return;
        settled = true;
        options.logError?.('[SSR Error]', err);
        next(err);
      });
  };
}
