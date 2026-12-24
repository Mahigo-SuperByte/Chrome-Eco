import { sanitizeExternalUrl } from './searchUtils.ts';

export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  channel: string;
  thumbnailUrl: string;
  views: string;
  duration: string;
  published: string;
  url: string;
}

export type ParsedYouTubeUrl =
  | { kind: 'home' }
  | { kind: 'search'; query: string }
  | { kind: 'watch'; videoId: string };

export interface ParsedGoogleSearch {
  query: string;
  isImages: boolean;
}

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export function isValidYouTubeVideoId(id: string): boolean {
  return VIDEO_ID_REGEX.test(id.trim());
}

/**
 * Detects google.<tld>/search?q=... URLs so Chrome Eco can deliver live web results
 * when Google blocks embedded search result frames.
 */
export function parseGoogleSearchUrl(rawUrl: string): ParsedGoogleSearch | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (!/^google\.[a-z.]{2,}$/.test(host)) return null;
    if (u.pathname !== '/search' && u.pathname !== '/webhp') return null;
    const query = (u.searchParams.get('q') || '').trim();
    if (!query) return null;
    const isImages = u.searchParams.get('tbm') === 'isch' || u.searchParams.get('udm') === '2';
    return { query, isImages };
  } catch {
    return null;
  }
}

/**
 * Detects YouTube home, search, watch, Shorts, and youtu.be URLs.
 */
export function parseYouTubeUrl(rawUrl: string): ParsedYouTubeUrl | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (isValidYouTubeVideoId(id)) {
        return { kind: 'watch', videoId: id };
      }
      return { kind: 'home' };
    }

    if (host !== 'youtube.com' && host !== 'youtube-nocookie.com' && host !== 'music.youtube.com') {
      return null;
    }

    if (u.pathname === '/watch') {
      const id = u.searchParams.get('v') || '';
      if (isValidYouTubeVideoId(id)) {
        return { kind: 'watch', videoId: id };
      }
    }

    const embedMatch = u.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
    if (embedMatch && isValidYouTubeVideoId(embedMatch[1])) {
      return { kind: 'watch', videoId: embedMatch[1] };
    }

    if (u.pathname === '/results') {
      const query = (u.searchParams.get('search_query') || u.searchParams.get('q') || '').trim();
      if (query) return { kind: 'search', query };
    }

    return { kind: 'home' };
  } catch {
    return null;
  }
}

function readRunsText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (typeof r?.text === 'string' ? r.text : ''))
      .join('')
      .trim();
  }
  return '';
}

function pickThumbnailUrl(videoId: string, node: unknown): string {
  const obj = node as { thumbnails?: Array<{ url?: string }> } | undefined;
  const list = obj?.thumbnails;
  if (Array.isArray(list) && list.length > 0) {
    const best = list[list.length - 1]?.url;
    const safe = best ? sanitizeExternalUrl(best) : null;
    if (safe) return safe;
  }
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function extractVideoFromRenderer(v: Record<string, unknown>): YouTubeVideoItem | null {
  const rawId = typeof v.videoId === 'string' ? v.videoId.trim() : '';
  if (!isValidYouTubeVideoId(rawId)) return null;

  const title = readRunsText(v.title);
  if (!title) return null;

  const channel =
    readRunsText(v.ownerText) ||
    readRunsText(v.longBylineText) ||
    readRunsText(v.shortBylineText) ||
    'YouTube Channel';

  const views =
    readRunsText(v.shortViewCountText) ||
    readRunsText(v.viewCountText) ||
    '';

  const duration = readRunsText(v.lengthText) || '';
  const published = readRunsText(v.publishedTimeText) || '';
  const thumbnailUrl = pickThumbnailUrl(rawId, v.thumbnail);

  return {
    videoId: rawId,
    title,
    channel,
    thumbnailUrl,
    views,
    duration,
    published,
    url: `https://www.youtube.com/watch?v=${rawId}`,
  };
}

function collectVideoRenderers(node: unknown, out: YouTubeVideoItem[], seen: Set<string>, limit: number) {
  if (out.length >= limit || !node || typeof node !== 'object') return;

  if (Array.isArray(node)) {
    for (const item of node) {
      if (out.length >= limit) break;
      collectVideoRenderers(item, out, seen, limit);
    }
    return;
  }

  const record = node as Record<string, unknown>;
  if (record.videoRenderer && typeof record.videoRenderer === 'object') {
    const item = extractVideoFromRenderer(record.videoRenderer as Record<string, unknown>);
    if (item && !seen.has(item.videoId)) {
      seen.add(item.videoId);
      out.push(item);
    }
  }

  for (const val of Object.values(record)) {
    if (out.length >= limit) break;
    if (val && typeof val === 'object') {
      collectVideoRenderers(val, out, seen, limit);
    }
  }
}

/**
 * Extracts live YouTube video metadata from ytInitialData JSON embedded inside YouTube HTML.
 */
export function parseYouTubeInitialData(html: string, limit: number = 20): YouTubeVideoItem[] {
  const match =
    html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/) ||
    html.match(/window\["ytInitialData"\] = (\{[\s\S]*?\});/);

  if (!match || !match[1]) return [];

  try {
    const parsed = JSON.parse(match[1]) as unknown;
    const out: YouTubeVideoItem[] = [];
    const seen = new Set<string>();
    collectVideoRenderers(parsed, out, seen, limit);
    return out;
  } catch {
    return [];
  }
}

export type ParsedScratchTarget =
  | { kind: 'hub' }
  | { kind: 'embed'; projectId: string; embedUrl: string };

/**
 * Extracts a numeric Scratch project ID from a bare ID, scratch.mit.edu URL, or turbowarp.org URL.
 */
export function extractScratchProjectId(input: string): string | null {
  const trimmed = input.trim();
  if (/^\d{4,12}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'scratch.mit.edu') {
      const m = u.pathname.match(/\/projects\/(\d{4,12})/);
      return m ? m[1] : null;
    }
    if (host === 'turbowarp.org' || host === 'embed.turbowarp.org') {
      const m = u.pathname.match(/^\/(\d{4,12})(?:\/embed)?\/?$/);
      return m ? m[1] : null;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Routes Scratch project URLs and bare TurboWarp project URLs directly to the valid
 * TurboWarp embed URL (https://turbowarp.org/<projectId>/embed) to avoid
 * "Invalid TurboWarp Embed :(" errors.
 */
export function parseScratchOrTurboWarpUrl(rawUrl: string): ParsedScratchTarget | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');

    if (host === 'turbowarp.org' || host === 'embed.turbowarp.org') {
      const m = u.pathname.match(/^\/(\d{4,12})(?:\/(?:embed|editor|fullscreen))?\/?$/i);
      if (m) {
        return {
          kind: 'embed',
          projectId: m[1],
          embedUrl: `https://turbowarp.org/${m[1]}/embed`,
        };
      }
      return { kind: 'hub' };
    }

    if (host === 'scratch.mit.edu') {
      const m = u.pathname.match(/\/projects\/(\d{4,12})/i);
      if (m) {
        return {
          kind: 'embed',
          projectId: m[1],
          embedUrl: `https://turbowarp.org/${m[1]}/embed`,
        };
      }
      return { kind: 'hub' };
    }

    return null;
  } catch {
    return null;
  }
}

const DIRECT_WEBGL_HOSTS = [
  'turbowarp.org',
  'threejs.org',
  'playcanv.as',
  'slowroads.io',
  'hexgl.bkcore.com',
  'bruno-simon.com',
  'sketchfab.com',
  'shadertoy.com',
  'codepen.io',
  'jsfiddle.net',
  'stackblitz.com',
  'codesandbox.io',
  'openprocessing.org',
  'p5js.org',
  'editor.p5js.org',
];

/**
 * Identifies WebGL, 3D, interactive canvas, and game embed hosts that should load
 * directly with native origin privileges (WebGL, WASM, pointer lock, audio, workers).
 */
export function shouldUseDirectEmbed(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
    return DIRECT_WEBGL_HOSTS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

