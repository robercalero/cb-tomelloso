import { environment } from '../../../environments/environment';
import { resolveApiUrl, isValidImageUrl } from './api-url.utils';

const origin = environment.apiUrl.replace(/\/api\/v1\/?$/, '');

describe('api-url.utils', () => {
  describe('resolveApiUrl', () => {
    it('absolutiza rutas servidas por el backend contra el origen de la API', () => {
      expect(resolveApiUrl('/api/v1/teams')).toBe(`${origin}/api/v1/teams`);
      expect(resolveApiUrl('/media/proxy?url=https%3A%2F%2Fcdn.test%2Fa')).toBe(
        `${origin}/media/proxy?url=https%3A%2F%2Fcdn.test%2Fa`,
      );
    });

    it('deja relativas las rutas que sirve el frontend', () => {
      expect(resolveApiUrl('/images/equipo.jpg')).toBe('/images/equipo.jpg');
    });

    it('respeta URLs absolutas y limpia vacíos/espacios', () => {
      expect(resolveApiUrl('https://cdn.test/a.jpg')).toBe('https://cdn.test/a.jpg');
      expect(resolveApiUrl('   ')).toBe('');
      expect(resolveApiUrl(null)).toBe('');
      expect(resolveApiUrl(undefined)).toBe('');
    });
  });

  describe('isValidImageUrl', () => {
    it('acepta http(s), proxy y extensiones de imagen', () => {
      expect(isValidImageUrl('https://cdn.test/foto')).toBe(true);
      expect(isValidImageUrl('/media/proxy?url=x')).toBe(true);
      expect(isValidImageUrl('/assets/foto.webp')).toBe(true);
      expect(isValidImageUrl('/assets/foto.PNG?x=1')).toBe(true);
    });

    it('rechaza valores vacíos y esquemas no soportados', () => {
      expect(isValidImageUrl(null)).toBe(false);
      expect(isValidImageUrl('')).toBe(false);
      expect(isValidImageUrl('data:image/png;base64,AAAA')).toBe(false);
      expect(isValidImageUrl('javascript:alert(1)')).toBe(false);
    });
  });
});
