import type { NextFunction, Request, Response } from 'express';
import {
  DEFAULT_SSR_TIMEOUT_MS,
  createSsrMiddleware,
  resolveSsrTimeout,
} from './ssr-timeout';

function makeRequest(url = '/'): Request {
  return { method: 'GET', url } as Request;
}

function makeResponse() {
  const res = {
    headersSent: false,
    sendFile: vi.fn((_path: string, callback?: (err?: Error) => void) => {
      res.headersSent = true;
      callback?.();
    }),
  };
  return res;
}

function appReturning(promise: Promise<unknown>) {
  return { handle: vi.fn(() => promise) };
}

describe('resolveSsrTimeout', () => {
  it('usa 8 s por defecto si no hay valor', () => {
    expect(DEFAULT_SSR_TIMEOUT_MS).toBe(8_000);
    expect(resolveSsrTimeout(undefined)).toBe(8_000);
    expect(resolveSsrTimeout('')).toBe(8_000);
  });

  it('acepta un valor positivo', () => {
    expect(resolveSsrTimeout('5000')).toBe(5_000);
  });

  it('ignora valores no numéricos, cero o negativos', () => {
    expect(resolveSsrTimeout('abc')).toBe(8_000);
    expect(resolveSsrTimeout('0')).toBe(8_000);
    expect(resolveSsrTimeout('-100')).toBe(8_000);
  });
});

describe('createSsrMiddleware', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('sirve el fallback CSR al vencer y no responde dos veces con la respuesta tardía', async () => {
    vi.useFakeTimers();
    let resolveHandle!: (value: unknown) => void;
    const handlePromise = new Promise<unknown>((resolve) => {
      resolveHandle = resolve;
    });
    const app = appReturning(handlePromise);
    const writeResponse = vi.fn();
    const warn = vi.fn();
    const next = vi.fn() as unknown as NextFunction;
    const res = makeResponse();

    const middleware = createSsrMiddleware(app, {
      timeoutMs: 8_000,
      indexHtmlPath: '/browser/index.html',
      writeResponse,
      warn,
    });
    middleware(makeRequest('/equipos'), res as unknown as Response, next);

    await vi.advanceTimersByTimeAsync(8_000);

    expect(res.sendFile).toHaveBeenCalledTimes(1);
    expect(res.sendFile).toHaveBeenCalledWith('/browser/index.html', expect.any(Function));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('serving CSR fallback'));

    // Angular termina después del timeout: su respuesta debe ignorarse.
    resolveHandle({ body: 'respuesta tardía' });
    await Promise.resolve();
    await Promise.resolve();

    expect(writeResponse).not.toHaveBeenCalled();
    expect(res.sendFile).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });

  it('escribe la respuesta de Angular si llega antes del timeout y cancela el fallback', async () => {
    vi.useFakeTimers();
    const response = { body: 'ssr' };
    const app = appReturning(Promise.resolve(response));
    const writeResponse = vi.fn();
    const next = vi.fn() as unknown as NextFunction;
    const res = makeResponse();

    const middleware = createSsrMiddleware(app, {
      timeoutMs: 8_000,
      indexHtmlPath: '/browser/index.html',
      writeResponse,
    });
    middleware(makeRequest('/'), res as unknown as Response, next);

    await Promise.resolve();
    await Promise.resolve();

    expect(writeResponse).toHaveBeenCalledTimes(1);
    expect(writeResponse).toHaveBeenCalledWith(response, res);

    await vi.advanceTimersByTimeAsync(8_000);
    expect(res.sendFile).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('llama a next si Angular no devuelve respuesta', async () => {
    const app = appReturning(Promise.resolve(null));
    const next = vi.fn() as unknown as NextFunction;
    const res = makeResponse();

    const middleware = createSsrMiddleware(app, {
      timeoutMs: 8_000,
      indexHtmlPath: '/browser/index.html',
      writeResponse: vi.fn(),
    });
    middleware(makeRequest('/legal'), res as unknown as Response, next);

    await Promise.resolve();
    await Promise.resolve();

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.sendFile).not.toHaveBeenCalled();
  });

  it('propaga un error antes del timeout sin servir el fallback', async () => {
    const failure = new Error('ssr roto');
    const app = appReturning(Promise.reject(failure));
    const logError = vi.fn();
    const next = vi.fn() as unknown as NextFunction;
    const res = makeResponse();

    const middleware = createSsrMiddleware(app, {
      timeoutMs: 8_000,
      indexHtmlPath: '/browser/index.html',
      writeResponse: vi.fn(),
      logError,
    });
    middleware(makeRequest('/contacto'), res as unknown as Response, next);

    await Promise.resolve();
    await Promise.resolve();

    expect(next).toHaveBeenCalledWith(failure);
    expect(res.sendFile).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith('[SSR Error]', failure);
  });

  it('ignora un rechazo posterior al timeout', async () => {
    vi.useFakeTimers();
    let rejectHandle!: (error: Error) => void;
    const handlePromise = new Promise<unknown>((_resolve, reject) => {
      rejectHandle = reject;
    });
    const app = appReturning(handlePromise);
    const next = vi.fn() as unknown as NextFunction;
    const res = makeResponse();

    const middleware = createSsrMiddleware(app, {
      timeoutMs: 8_000,
      indexHtmlPath: '/browser/index.html',
      writeResponse: vi.fn(),
    });
    middleware(makeRequest('/tienda'), res as unknown as Response, next);

    await vi.advanceTimersByTimeAsync(8_000);
    rejectHandle(new Error('tarde'));
    await Promise.resolve();
    await Promise.resolve();

    expect(res.sendFile).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });
});
