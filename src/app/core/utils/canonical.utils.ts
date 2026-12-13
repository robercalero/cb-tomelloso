/**
 * Actualiza el <link rel="canonical"> por ruta (el index.html trae uno
 * fijo a "/" y cada detalle lo duplicaría para SEO). No-op en SSR.
 */
export function setCanonical(path: string): void {
  if (typeof document === 'undefined') return;
  const href = `${window.location.origin}${path}`;
  let link = document.querySelector<HTMLLinkElement>("link[rel='canonical']");
  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.appendChild(link);
  }
  if (link.href !== href) link.href = href;
}
