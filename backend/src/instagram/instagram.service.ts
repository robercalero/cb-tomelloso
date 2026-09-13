import { Injectable, Logger, BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { News } from '../news/entities/news.entity';
import { MediaService } from '../media/media.service';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 200);
}

@Injectable()
export class InstagramService {
  private readonly logger = new Logger(InstagramService.name);
  private readonly baseUrl: string;
  private readonly proxyPathId: string;
  private readonly proxyPathUrl: string;

  constructor(
    @InjectRepository(News)
    private readonly newsRepo: Repository<News>,
    private readonly mediaService: MediaService,
    private readonly configService: ConfigService,
  ) {
    this.baseUrl = this.configService.get<string>('BASE_URL', 'http://localhost:3000');
    const apiPrefix = (this.configService.get<string>('API_PREFIX', 'api/v1') || 'api/v1').replace(/^\/+|\/+$/g, '');
    this.proxyPathId = `${this.baseUrl}/${apiPrefix}/media/proxy?id=`;
    this.proxyPathUrl = `${this.baseUrl}/${apiPrefix}/media/proxy?url=`;
  }

  async importFromUrl(url: string): Promise<News> {
    let parsed: URL;
    try {
      parsed = new URL(url.split('?')[0]);
    } catch {
      throw new BadRequestException('URL no válida');
    }
    if (!['instagram.com', 'www.instagram.com'].includes(parsed.hostname)) {
      throw new BadRequestException('Solo se aceptan URLs de instagram.com');
    }
    const cleanUrl = parsed.toString();
    const existing = await this.newsRepo.findOne({ where: { sourceUrl: cleanUrl } });
    if (existing) {
      throw new ConflictException(`Esta publicación ya fue importada como "${existing.title}"`);
    }

    let result: any;
    try {
      const { instagramGetUrl } = await import('instagram-url-direct');
      result = await instagramGetUrl(cleanUrl, { retries: 3, delay: 2000 });
    } catch (err: any) {
      throw new BadRequestException(`No se pudo obtener la publicación: ${err.message}`);
    }

    if (!result || !result.url_list || result.url_list.length === 0) {
      throw new BadRequestException('No se encontraron imágenes en la publicación');
    }

    const caption = result.post_info?.caption || '';
    const lines = caption.split('\n').filter(Boolean);
    const title = this.extractTitle(caption, lines) || 'Publicación de Instagram';
    const excerpt = caption.slice(0, 500);
    const safeCaption = escapeHtml(caption);
    const content = safeCaption
      ? `<p>${safeCaption.replace(/\n/g, '</p><p>')}</p>`
      : '<p>Publicación de Instagram</p>';

    const mediaDetails = result.media_details || [];

    const MAX_IMAGE_SIZE = 10 * 1024 * 1024;

    const downloadOne = async (rawUrl: string): Promise<string> => {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        const resp = await fetch(rawUrl, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: 'image/webp,image/avif,image/*,*/*;q=0.8',
            Referer: 'https://www.instagram.com/',
          },
        });
        clearTimeout(timeout);
        if (!resp.ok) return `${this.baseUrl}${this.proxyPathUrl}${encodeURIComponent(rawUrl)}`;
        const contentLength = resp.headers.get('content-length');
        if (contentLength && parseInt(contentLength, 10) > MAX_IMAGE_SIZE) {
          this.logger.warn(`Imagen demasiado grande (${contentLength} bytes): ${rawUrl}`);
          return `${this.baseUrl}${this.proxyPathUrl}${encodeURIComponent(rawUrl)}`;
        }
        const buffer = Buffer.from(await resp.arrayBuffer());
        if (buffer.length > MAX_IMAGE_SIZE) {
          this.logger.warn(`Imagen demasiado grande tras descarga (${buffer.length} bytes): ${rawUrl}`);
          return `${this.baseUrl}${this.proxyPathUrl}${encodeURIComponent(rawUrl)}`;
        }
        const contentType = resp.headers.get('content-type') || '';
        if (!contentType.startsWith('image/')) {
          this.logger.warn(`Tipo no imagen (${contentType}): ${rawUrl}`);
          return `${this.baseUrl}${this.proxyPathUrl}${encodeURIComponent(rawUrl)}`;
        }
        const ext = contentType.split('/').pop()?.split(';')[0] || 'jpg';
        const media = await this.mediaService.saveImage(`instagram.${ext}`, buffer, contentType);
        return `${this.baseUrl}${this.proxyPathId}${media.id}`;
      } catch {
        return `${this.baseUrl}${this.proxyPathUrl}${encodeURIComponent(rawUrl)}`;
      }
    };

    const media = mediaDetails.length > 0
      ? await Promise.all(mediaDetails.map(async (m: any) => {
          const url = await downloadOne(m.url);
          const thumbnail = m.thumbnail ? await downloadOne(m.thumbnail) : undefined;
          return { url, type: m.type || 'image', ...(thumbnail ? { thumbnail } : {}) };
        }))
      : await Promise.all(result.url_list.map(async (u: string) => ({
          url: await downloadOne(u),
          type: 'image',
        })));

    const first = media[0];
    const imageUrl = first.type === 'video' && first.thumbnail
      ? first.thumbnail
      : first.url;

    const slugBase = slugify(title);
    const uniqueId = cleanUrl.split('/').filter(Boolean).pop() || Date.now().toString();
    const slug = `instagram-${slugBase.slice(0, 170)}-${uniqueId}`;

    const news = this.newsRepo.create({
      title,
      slug,
      excerpt,
      content,
      imageUrl,
      media,
      category: 'general',
      source: 'instagram' as any,
      sourceUrl: cleanUrl,
      isPublished: true,
      publishedAt: new Date(),
    });

    return this.newsRepo.save(news);
  }

  private extractTitle(caption: string, lines: string[]): string {
    const clean = lines.find(l => {
      const trimmed = l.trim();
      return trimmed.length > 10 && !trimmed.startsWith('#') && !trimmed.startsWith('http');
    });
    if (clean) return clean.slice(0, 100);
    const noHashtags = caption.replace(/#\w+/g, '').trim();
    return noHashtags.slice(0, 100) || 'Publicación de Instagram';
  }

  getStatus() {
    return {
      method: 'scrape',
      configured: true,
      description: 'Importación por URL directa sin autenticación',
    };
  }
}
