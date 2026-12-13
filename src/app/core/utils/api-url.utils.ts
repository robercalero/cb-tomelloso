import { environment } from '../../../environments/environment';

export function getApiBaseUrl(): string {
  return environment.apiUrl;
}

export function resolveApiUrl(url: string | null | undefined): string {
  if (!url) return '';
  const clean = url.replace(/^\uFEFF/, '').trim();
  if (!clean) return '';
  if (clean.startsWith('/')) {
    const origin = environment.apiUrl.replace(/\/api\/v1\/?$/, '');
    // Solo lo que vive en el backend se absolutiza a su origen.
    if (clean.startsWith('/api/') || clean.startsWith('/media/proxy')) return `${origin}${clean}`;
    // El resto (p. ej. /images/*) lo sirve el frontend: se deja relativo
    // para que el navegador lo resuelva contra el origen de la página.
    return clean;
  }
  return clean;
}

const IMAGE_EXT_PATTERN = /\.(jpe?g|png|webp|gif|svg)([?#].*)?$/i;

export function isValidImageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const clean = url.replace(/^\uFEFF/, '').trim();
  if (!clean) return false;
  // Se acepta cualquier http(s): las CDN firmadas (fbcdn sin extensión)
  // son válidas y el fallback de imagen cubre roturas en runtime.
  return clean.includes('/media/proxy') || IMAGE_EXT_PATTERN.test(clean) || /^https?:\/\//i.test(clean);
}
