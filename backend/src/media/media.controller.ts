import { Controller, Get, Query, Res, Logger } from '@nestjs/common';
import { ApiTags, ApiQuery, ApiOperation } from '@nestjs/swagger';
import type { Response } from 'express';
import { MediaService } from './media.service';
import sharp from 'sharp';
import dns from 'dns';
import net from 'net';

const PLACEHOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="#e0e0e0"/><text x="400" y="280" text-anchor="middle" fill="#999" font-family="sans-serif" font-size="24">Imagen no disponible</text><text x="400" y="320" text-anchor="middle" fill="#bbb" font-family="sans-serif" font-size="16">La imagen ha expirado o no pudo cargarse</text></svg>`;

function isPrivateIp(ip: string): boolean {
  if (net.isIP(ip) === 6) {
    return ip === '::1' || ip === '::' || ip.startsWith('fe80::') || ip.startsWith('fc') || ip.startsWith('fd');
  }
  const parts = ip.split('.');
  if (parts.length !== 4) return true;
  const a = parseInt(parts[0], 10);
  const b = parseInt(parts[1], 10);
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 0 && b === 0) return true;
  return false;
}

@ApiTags('media')
@Controller('media')
export class MediaController {
  private readonly logger = new Logger(MediaController.name);

  constructor(private readonly mediaService: MediaService) {}

  @Get('proxy')
  @ApiOperation({ summary: 'Proxy de imágenes desde DB o CDN externo' })
  @ApiQuery({ name: 'id', required: false, type: Number })
  @ApiQuery({ name: 'url', required: false, type: String })
  @ApiQuery({ name: 'w', required: false, type: Number })
  async proxy(
    @Query('id') id: string | undefined,
    @Query('url') url: string | undefined,
    @Query('w') w: string | undefined,
    @Res() res: Response,
  ) {
    const width = w ? Math.min(parseInt(w, 10) || 1200, 1920) : undefined;

    if (id) {
      try {
        const media = await this.mediaService.findById(+id);
        if (width) {
          const webp = await sharp(media.data)
            .resize(width, undefined, { withoutEnlargement: true, fit: 'inside' })
            .webp({ quality: 80 })
            .toBuffer();
          res.set({
            'Content-Type': 'image/webp',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Access-Control-Allow-Origin': '*',
            'X-Content-Type-Options': 'nosniff',
          });
          res.end(webp);
        } else {
          const allowedServe = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml'];
          res.set({
            'Content-Type': allowedServe.includes(media.mimeType) ? media.mimeType : 'application/octet-stream',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Access-Control-Allow-Origin': '*',
            'X-Content-Type-Options': 'nosniff',
          });
          res.end(media.data);
        }
      } catch (err: any) {
        // findById inexistente → 404; error de procesado → 502.
        const notFound = err?.status === 404 || /not found/i.test(err?.message || '');
        this.servePlaceholder(res, notFound ? 404 : 502);
      }
      return;
    }

    if (!url) {
      this.servePlaceholder(res, 400);
      return;
    }

    try {
      const decoded = decodeURIComponent(url);
      const parsedUrl = new URL(decoded);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        this.servePlaceholder(res, 400);
        return;
      }

      const host = parsedUrl.hostname;

      // ── 1. Hostname allowlist (defense in depth: only allow known image CDNs) ──
      // Uses suffix matching to cover all Instagram/Facebook CDN subdomains
      const allowedSuffixes = (process.env.MEDIA_PROXY_ALLOWED_DOMAINS || '.fna.fbcdn.net,.fbcdn.net,placehold.co').split(',').map(d => d.trim().toLowerCase());
      const hostAllowed = allowedSuffixes.some(suffix => {
        const s = suffix.startsWith('.') ? suffix : `.${suffix}`;
        return host === suffix || host === s.slice(1) || host.endsWith(s);
      });
      if (!hostAllowed) {
        this.logger.warn(`Blocked proxy: hostname "${host}" not in allowlist`);
        this.servePlaceholder(res, 403);
        return;
      }

      // ── 2. DNS rebinding protection: resolve and verify IPs ──
      let resolvedIps: string[] = [];
      try {
        const lookupResult = await dns.promises.lookup(host, { all: true });
        resolvedIps = lookupResult.map(r => r.address);
      } catch (dnsErr) {
        this.logger.warn(`DNS resolution failed for ${host}: ${(dnsErr as Error).message}`);
        this.servePlaceholder(res);
        return;
      }
      const blockedIp = resolvedIps.find(ip => !net.isIP(ip) || isPrivateIp(ip));
      if (blockedIp) {
        this.logger.warn(`Blocked proxy: resolved IP ${blockedIp} for host "${host}" is private/reserved`);
        this.servePlaceholder(res, 403);
        return;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const cdnResponse = await fetch(decoded, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'image/webp,image/avif,image/*,*/*;q=0.8',
          Referer: 'https://www.instagram.com/',
        },
      });
      clearTimeout(timeout);

      if (!cdnResponse.ok) {
        this.logger.warn(`CDN responded ${cdnResponse.status} for ${url}, serving placeholder`);
        this.servePlaceholder(res);
        return;
      }

      const contentType = cdnResponse.headers.get('content-type') || '';
      const declaredLength = parseInt(cdnResponse.headers.get('content-length') || '0', 10);
      if (declaredLength > 10 * 1024 * 1024) {
        this.logger.warn(`Blocked proxy: declared size ${declaredLength} exceeds cap for ${url}`);
        this.servePlaceholder(res);
        return;
      }
      const buffer = await this.readCapped(cdnResponse, 10 * 1024 * 1024);
      if (!buffer) {
        this.logger.warn(`Blocked proxy: body exceeds cap for ${url}`);
        this.servePlaceholder(res);
        return;
      }

      // ── 3. Content-type validation: MUST be an image ──
      if (!contentType.startsWith('image/')) {
        this.logger.warn(`Blocked proxy: content-type "${contentType}" is not an image for ${url}`);
        this.servePlaceholder(res);
        return;
      }

      if (width) {
        const webp = await sharp(buffer)
          .resize(width, undefined, { withoutEnlargement: true, fit: 'inside' })
          .webp({ quality: 80 })
          .toBuffer();
        res.set({
          'Content-Type': 'image/webp',
          'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          'Access-Control-Allow-Origin': '*',
          'Content-Length': webp.length,
        });
        res.end(webp);
      } else {
        res.set({
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          'Access-Control-Allow-Origin': '*',
          'Content-Length': buffer.length,
        });
        res.end(buffer);
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        this.logger.warn(`Proxy timeout for ${url}`);
      } else {
        this.logger.error(`Proxy error for ${url}: ${err.message}`);
      }
      this.servePlaceholder(res);
    }
  }

  private async readCapped(resp: globalThis.Response, maxBytes: number): Promise<Buffer | null> {
    const reader = resp.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch { /* noop */ }
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks.map(c => Buffer.from(c)));
  }

  private servePlaceholder(res: Response, status = 502) {
    const buf = Buffer.from(PLACEHOLDER_SVG);
    res.set({
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=300',
      'Access-Control-Allow-Origin': '*',
      'Content-Length': buf.length,
    });
    res.status(status).end(buf);
  }
}
