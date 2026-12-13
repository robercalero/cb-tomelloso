import { PRODUCTION_ORIGIN, resolveCorsOrigins } from './cors';

describe('resolveCorsOrigins', () => {
  it('en desarrollo permite localhost:4000 y localhost:4200', () => {
    const origins = resolveCorsOrigins({ NODE_ENV: 'development' });
    expect(origins).toContain('http://localhost:4000');
    expect(origins).toContain('http://localhost:4200');
    expect(origins).toContain(PRODUCTION_ORIGIN);
  });

  it('en desarrollo añade localhost:4000 aunque CORS_ORIGIN ya esté definido', () => {
    const origins = resolveCorsOrigins({
      NODE_ENV: 'development',
      CORS_ORIGIN: 'https://cb-tomelloso.onrender.com',
    });
    expect(origins).toContain('http://localhost:4000');
    expect(origins).toContain('http://localhost:4200');
    expect(origins).toContain(PRODUCTION_ORIGIN);
  });

  it('en producción NO permite localhost:4000 aunque CORS_ORIGIN lo incluya', () => {
    const origins = resolveCorsOrigins({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'http://localhost:4000,https://cb-tomelloso.onrender.com',
    });
    expect(origins).not.toContain('http://localhost:4000');
    expect(origins).toContain(PRODUCTION_ORIGIN);
  });

  it('en producción, sin CORS_ORIGIN, solo permite el frontend de producción', () => {
    const origins = resolveCorsOrigins({ NODE_ENV: 'production' });
    expect(origins).toEqual([PRODUCTION_ORIGIN]);
  });

  it('mantiene orígenes personalizados no locales y deduplica', () => {
    const origins = resolveCorsOrigins({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://admin.example.com, https://cb-tomelloso.onrender.com',
    });
    expect(origins).toEqual(['https://admin.example.com', PRODUCTION_ORIGIN]);
  });
});
