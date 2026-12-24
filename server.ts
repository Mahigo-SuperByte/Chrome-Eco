import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import { promisify } from 'node:util';
import path from 'path';
import fs from 'fs';
import {
  buildRelatedQueries,
  classifyGreenDomain,
  decodeHtmlEntities,
  dedupeSearchResults,
  estimateResultCarbon,
  estimateTypicalAdsBlocked,
  extractSafeHostname,
  getEcoPartnerRate,
  parseDuckDuckGoLiteHtml,
  sanitizeExternalUrl,
  stripHtmlTags,
  type LiveSearchResponse,
  type LiveSearchResultItem,
} from './src/utils/searchUtils.ts';
import {
  isBlockedHostname,
  isPrivateIpAddress,
  isTrackerUrl,
  rewriteCssUrls,
  rewriteHtmlForProxy,
} from './src/utils/proxyUtils.ts';
import {
  isValidYouTubeVideoId,
  parseYouTubeInitialData,
} from './src/utils/mediaUtils.ts';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

type SearchMode = 'all' | 'climate' | 'news' | 'shopping' | 'reference';
const VALID_MODES = new Set<SearchMode>(['all', 'climate', 'news', 'shopping', 'reference']);

const USER_AGENT = 'Mozilla/5.0';
const MAX_PROXY_BYTES = 20 * 1024 * 1024; // 20 MB cap to support WebGL/WASM/game assets

interface WikiSearchHit {
  title: string;
  pageid: number;
  snippet: string;
}

export interface LiveImageResultItem {
  id: string;
  title: string;
  imageUrl: string;
  thumbnailUrl: string;
  sourceUrl: string;
  domain: string;
  width?: number;
  height?: number;
}

function buildEffectiveQuery(query: string, mode: SearchMode): string {
  const lower = query.toLowerCase();
  if (mode === 'climate' && !lower.includes('climate') && !lower.includes('eco') && !lower.includes('sustain')) {
    return `${query} climate sustainability`;
  }
  if (mode === 'news' && !lower.includes('news')) {
    return `${query} latest news`;
  }
  if (mode === 'shopping' && !lower.includes('buy') && !lower.includes('shop') && !lower.includes('store')) {
    return `${query} sustainable brand`;
  }
  return query;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs: number = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const safe = sanitizeExternalUrl(rawUrl);
  if (!safe) {
    throw new Error('Only http and https URLs are allowed.');
  }
  const parsed = new URL(safe);
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error('Private or local addresses cannot be loaded.');
  }

  // Resolve DNS records and block any private/internal target IP
  try {
    const records = await dns.lookup(parsed.hostname, { all: true });
    if (records.length === 0) {
      throw new Error('Host could not be resolved.');
    }
    for (const rec of records) {
      if (isPrivateIpAddress(rec.address)) {
        throw new Error('Resolved host points to a restricted network address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted')) {
      throw err;
    }
    // If DNS lookup throws ENOTFOUND, fail cleanly
    throw new Error(`Could not resolve hostname ${parsed.hostname}.`);
  }

  return parsed;
}

const proxyCache = new Map<
  string,
  {
    expiresAt: number;
    finalUrl: string;
    contentType: string;
    status: number;
    buffer: Buffer;
  }
>();
const PROXY_CACHE_MAX_ENTRIES = 80;
const PROXY_CACHE_TTL_MS = 120_000;

async function fetchExternalResource(startUrl: string): Promise<{
  finalUrl: string;
  contentType: string;
  status: number;
  buffer: Buffer;
}> {
  const initialParsed = await assertPublicHttpUrl(startUrl);
  let currentUrl = initialParsed.toString();

  const cached = proxyCache.get(currentUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      finalUrl: cached.finalUrl,
      contentType: cached.contentType,
      status: cached.status,
      buffer: cached.buffer,
    };
  }

  for (let hop = 0; hop < 5; hop += 1) {
    const parsedHost = new URL(currentUrl).hostname.toLowerCase();
    const isWikimedia =
      parsedHost.endsWith('wikipedia.org') ||
      parsedHost.endsWith('wikimedia.org') ||
      parsedHost.endsWith('wikidata.org');
    const ua = isWikimedia
      ? 'ChromeEcoBrowser/1.0 (https://chrome-eco.example; contact@chrome-eco.example)'
      : 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

    const res = await fetchWithTimeout(
      currentUrl,
      {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': ua,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/*,text/css,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      },
      9000,
    );

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`Redirect (${res.status}) missing location header.`);
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = (await assertPublicHttpUrl(nextUrl)).toString();
      continue;
    }

    const contentLength = Number(res.headers.get('content-length') ?? '0');
    if (contentLength > MAX_PROXY_BYTES) {
      throw new Error('Remote file exceeds 6 MB safety limit.');
    }

    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > MAX_PROXY_BYTES) {
            reader.cancel().catch(() => {});
            throw new Error('Remote file exceeds 6 MB safety limit.');
          }
          chunks.push(value);
        }
      }
    }

    const buffer = Buffer.concat(chunks);
    const contentType = res.headers.get('content-type') || 'application/octet-stream';

    if (res.status === 200 && buffer.byteLength <= 2 * 1024 * 1024) {
      if (proxyCache.size >= PROXY_CACHE_MAX_ENTRIES) {
        const oldestKey = proxyCache.keys().next().value;
        if (oldestKey) proxyCache.delete(oldestKey);
      }
      proxyCache.set(currentUrl, {
        expiresAt: Date.now() + PROXY_CACHE_TTL_MS,
        finalUrl: currentUrl,
        contentType,
        status: res.status,
        buffer,
      });
    }

    return {
      finalUrl: currentUrl,
      contentType,
      status: res.status,
      buffer,
    };
  }

  throw new Error('Too many redirects while loading website.');
}

async function handleProxyRequest(req: Request, res: Response) {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    res.status(400).send('Missing url parameter.');
    return;
  }

  if (isTrackerUrl(rawUrl)) {
    res.setHeader('X-Eco-Blocked-Tracker', '1');
    res.status(204).end();
    return;
  }

  try {
    const result = await fetchExternalResource(rawUrl);
    const lowerType = result.contentType.toLowerCase();

    res.setHeader('X-Eco-Final-Url', encodeURIComponent(result.finalUrl));
    res.setHeader('X-Eco-Bytes', String(result.buffer.byteLength));
    res.setHeader('Cache-Control', 'public, max-age=180');

    // Never leak dangerous framing headers into the sandboxed tab
    if (lowerType.includes('text/html') || lowerType.includes('application/xhtml+xml')) {
      const rawHtml = result.buffer.toString('utf8');
      const isBotFirewall =
        (result.status === 403 || result.status === 503) &&
        result.buffer.byteLength < 60_000 &&
        /firewall|access denied|attention required|just a moment|cf-browser-verification|captcha/i.test(rawHtml);

      const isRateLimited = result.status === 429;
      if (isBotFirewall || isRateLimited) {
        const safeTarget = sanitizeExternalUrl(result.finalUrl) ?? '';
        const safeTargetAttr = safeTarget.replace(/[<>&"']/g, '');
        const host = extractSafeHostname(result.finalUrl).replace(/[<>&"']/g, '');
        const heading = isRateLimited
          ? `${host} temporarily rate-limited previews`
          : `${host} protects against embedded fetches`;
        const body = isRateLimited
          ? `This site returned HTTP 429 (too many requests) for Chrome Eco’s server preview. Open it directly in your browser for full access.`
          : `This website’s firewall blocked Chrome Eco’s server preview. Open it directly in your browser to view the full interactive site.`;
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('X-Eco-Ads-Blocked', '0')
          .send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${host} — Direct View Recommended</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #f5f8f2; color: #1a2d1c; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; box-sizing: border-box; }
      .card { max-width: 480px; background: #fff; border: 1px solid #d5e0d0; border-radius: 16px; padding: 28px; box-shadow: 0 2px 12px rgba(26,45,28,0.05); }
      h1 { margin: 0 0 8px; font-size: 19px; }
      p { margin: 0 0 18px; color: #415643; font-size: 14px; line-height: 1.55; }
      a { display: inline-block; background: #2d8a42; color: #fff; text-decoration: none; padding: 10px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${heading}</h1>
      <p>${body}</p>
      ${safeTargetAttr ? `<a href="${safeTargetAttr}" target="_blank" rel="noopener noreferrer">Open ${host} directly</a>` : ''}
    </div>
  </body>
</html>`);
        return;
      }

      const rewritten = rewriteHtmlForProxy(rawHtml, result.finalUrl, '/api/proxy');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Eco-Ads-Blocked', String(rewritten.adsBlocked));
      res.status(result.status >= 400 ? result.status : 200).send(rewritten.html);
      return;
    }

    if (lowerType.includes('text/css')) {
      const rawCss = result.buffer.toString('utf8');
      const rewrittenCss = rewriteCssUrls(rawCss, result.finalUrl, '/api/proxy');
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.status(result.status).send(rewrittenCss);
      return;
    }

    // Pass through images, fonts, scripts, SVGs, WASM, GLB, JSON, etc.
    // Allow opaque-origin sandboxed tabs and WebGL contexts to consume these public fetched assets cleanly.
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.status(result.status).send(result.buffer);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to load external website.';
    const safeMsg = message.replace(/[<>&"']/g, '');
    const safeTarget = (sanitizeExternalUrl(rawUrl) ?? '').replace(/[<>&"']/g, '');
    const accept = String(req.headers.accept ?? '');

    if (accept.includes('text/html')) {
      res
        .status(502)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #f5f8f2; color: #1a2d1c; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; box-sizing: border-box; }
      .card { max-width: 480px; background: #fff; border: 1px solid #d5e0d0; border-radius: 16px; padding: 28px; box-shadow: 0 2px 12px rgba(26,45,28,0.05); }
      h1 { margin: 0 0 8px; font-size: 20px; }
      p { margin: 0 0 18px; color: #415643; font-size: 14px; line-height: 1.55; }
      a { display: inline-block; background: #2d8a42; color: #fff; text-decoration: none; padding: 10px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Could not fetch live site</h1>
      <p>${safeMsg}</p>
      ${safeTarget ? `<a href="${safeTarget}" target="_blank" rel="noopener noreferrer">Open website directly</a>` : ''}
    </div>
  </body>
</html>`);
      return;
    }

    res.status(502).json({ error: safeMsg });
  }
}

async function queryDuckDuckGoLite(searchQuery: string): Promise<LiveSearchResultItem[]> {
  let html = '';

  try {
    const { stdout } = await execFileAsync(
      'curl',
      [
        '-sS',
        '-m',
        '6',
        '-A',
        USER_AGENT,
        '--data-urlencode',
        `q=${searchQuery}`,
        'https://lite.duckduckgo.com/lite/',
      ],
      { maxBuffer: 2 * 1024 * 1024 },
    );
    html = stdout;
  } catch {
    const body = new URLSearchParams({ q: searchQuery });
    const res = await fetchWithTimeout('https://lite.duckduckgo.com/lite/', {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`Web index returned status ${res.status}`);
    }
    html = await res.text();
  }

  const parsed = parseDuckDuckGoLiteHtml(html);

  return parsed.slice(0, 10).map((item, idx) => {
    const domain = extractSafeHostname(item.url);
    const green = classifyGreenDomain(domain);
    const partnerRate = getEcoPartnerRate(domain);

    return {
      id: `web-${idx}-${domain}`,
      title: item.title,
      url: item.url,
      domain,
      snippet: item.snippet,
      isGreenVerified: green.isGreenVerified,
      greenBadgeLabel: green.greenBadgeLabel,
      estimatedCarbonPerLoad: estimateResultCarbon(domain, green.isGreenVerified),
      typicalAdsBlocked: estimateTypicalAdsBlocked(domain, green.isGreenVerified),
      isEcoShopPartner: Boolean(partnerRate),
      treeBackRate: partnerRate,
    };
  });
}

async function queryDuckDuckGoInstant(searchQuery: string): Promise<{
  abstract?: string;
  relatedQueries: string[];
}> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(searchQuery)}&format=json&no_html=1&skip_disambig=1`;
  const res = await fetchWithTimeout(url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) return { relatedQueries: [] };

  const json = (await res.json()) as {
    AbstractText?: string;
    Abstract?: string;
    RelatedTopics?: Array<{ Text?: string }>;
  };

  const abstract = (json.AbstractText || json.Abstract || '').trim() || undefined;
  const relatedQueries: string[] = [];

  for (const topic of json.RelatedTopics ?? []) {
    if (relatedQueries.length >= 4) break;
    if (topic.Text) {
      const short = topic.Text.split(' - ')[0].trim();
      if (short.length >= 3 && short.length <= 46) {
        relatedQueries.push(short);
      }
    }
  }

  return { abstract, relatedQueries };
}

async function queryWikipedia(searchQuery: string, limit: number = 5): Promise<LiveSearchResultItem[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchQuery)}&format=json&srlimit=${limit}`;
  const res = await fetchWithTimeout(url, {
    headers: { 'User-Agent': 'ChromeEcoSearch/1.0 (https://chrome-eco.example)' },
  });
  if (!res.ok) {
    throw new Error(`Reference index returned status ${res.status}`);
  }

  const json = (await res.json()) as {
    query?: { search?: WikiSearchHit[] };
  };
  const hits = json.query?.search ?? [];

  return hits.map((hit) => {
    const slug = encodeURIComponent(hit.title.replace(/\s+/g, '_'));
    const domain = 'en.wikipedia.org';
    const green = classifyGreenDomain(domain);
    return {
      id: `wiki-${hit.pageid}`,
      title: `${hit.title} — Wikipedia`,
      url: `https://en.wikipedia.org/wiki/${slug}`,
      domain,
      snippet: stripHtmlTags(hit.snippet) || `Encyclopedia reference article for ${hit.title}.`,
      isGreenVerified: green.isGreenVerified,
      greenBadgeLabel: green.greenBadgeLabel,
      estimatedCarbonPerLoad: estimateResultCarbon(domain, green.isGreenVerified),
      typicalAdsBlocked: 0,
    };
  });
}

async function queryOpenverseImages(searchQuery: string): Promise<LiveImageResultItem[]> {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(searchQuery)}&page_size=20&mature=false`;
  const res = await fetchWithTimeout(url, {
    headers: { 'User-Agent': 'ChromeEcoSearch/1.0 (https://chrome-eco.example)' },
  });
  if (!res.ok) {
    throw new Error(`Openverse image index returned status ${res.status}`);
  }

  const json = (await res.json()) as {
    results?: Array<{
      id?: string;
      title?: string;
      url?: string;
      thumbnail?: string;
      foreign_landing_url?: string;
      width?: number;
      height?: number;
    }>;
  };

  const out: LiveImageResultItem[] = [];
  for (let i = 0; i < (json.results ?? []).length && out.length < 20; i += 1) {
    const row = json.results![i];
    const imageUrl = row.url ? sanitizeExternalUrl(row.url) : null;
    const thumbnailUrl = row.thumbnail ? sanitizeExternalUrl(row.thumbnail) : imageUrl;
    const sourceUrl = row.foreign_landing_url ? sanitizeExternalUrl(row.foreign_landing_url) : imageUrl;
    if (!imageUrl || !thumbnailUrl || !sourceUrl) continue;

    out.push({
      id: `ov-img-${row.id ?? i}`,
      title: decodeHtmlEntities(row.title || searchQuery).trim(),
      imageUrl,
      thumbnailUrl,
      sourceUrl,
      domain: extractSafeHostname(sourceUrl),
      width: typeof row.width === 'number' ? row.width : undefined,
      height: typeof row.height === 'number' ? row.height : undefined,
    });
  }

  return out;
}

async function queryWikipediaPageImages(searchQuery: string): Promise<LiveImageResultItem[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(searchQuery)}&gsrlimit=12&prop=pageimages|info&piprop=original|thumbnail&pithumbsize=640&inprop=url&format=json`;
  const res = await fetchWithTimeout(url, {
    headers: { 'User-Agent': 'ChromeEcoSearch/1.0 (https://chrome-eco.example)' },
  });
  if (!res.ok) {
    throw new Error(`Reference image index returned status ${res.status}`);
  }

  const json = (await res.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          pageid: number;
          title: string;
          fullurl?: string;
          original?: { source?: string; width?: number; height?: number };
          thumbnail?: { source?: string; width?: number; height?: number };
        }
      >;
    };
  };

  const out: LiveImageResultItem[] = [];
  for (const page of Object.values(json.query?.pages ?? {})) {
    const rawImage = page.original?.source || page.thumbnail?.source;
    const rawThumb = page.thumbnail?.source || page.original?.source;
    const sourceUrl = page.fullurl
      ? sanitizeExternalUrl(page.fullurl)
      : `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/\s+/g, '_'))}`;
    const imageUrl = rawImage ? sanitizeExternalUrl(rawImage) : null;
    const thumbnailUrl = rawThumb ? sanitizeExternalUrl(rawThumb) : imageUrl;
    if (!imageUrl || !thumbnailUrl || !sourceUrl) continue;
    if (/\.(svg)$/i.test(imageUrl)) continue;

    out.push({
      id: `wp-img-${page.pageid}`,
      title: page.title,
      imageUrl,
      thumbnailUrl,
      sourceUrl,
      domain: 'en.wikipedia.org',
      width: page.original?.width ?? page.thumbnail?.width,
      height: page.original?.height ?? page.thumbnail?.height,
    });
  }

  return out;
}

async function queryWikimediaImages(searchQuery: string): Promise<LiveImageResultItem[]> {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(searchQuery)}&gsrlimit=18&prop=imageinfo&iiprop=url|size&iiurlwidth=640&format=json`;
  const res = await fetchWithTimeout(url, {
    headers: { 'User-Agent': 'ChromeEcoSearch/1.0 (https://chrome-eco.example)' },
  });
  if (!res.ok) return [];

  const json = (await res.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          pageid: number;
          title: string;
          imageinfo?: Array<{
            url?: string;
            thumburl?: string;
            descriptionurl?: string;
            width?: number;
            height?: number;
          }>;
        }
      >;
    };
  };

  const pages = Object.values(json.query?.pages ?? {});
  const out: LiveImageResultItem[] = [];

  for (const p of pages) {
    const info = p.imageinfo?.[0];
    if (!info) continue;
    const imageUrl = info.url ? sanitizeExternalUrl(info.url) : null;
    const thumbnailUrl = info.thumburl ? sanitizeExternalUrl(info.thumburl) : imageUrl;
    const sourceUrl = info.descriptionurl ? sanitizeExternalUrl(info.descriptionurl) : imageUrl;
    if (!imageUrl || !thumbnailUrl || !sourceUrl) continue;
    if (/\.(pdf|djvu|tif|tiff|ogg|ogv|webm)$/i.test(imageUrl)) continue;

    out.push({
      id: `wm-img-${p.pageid}`,
      title: p.title.replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' '),
      imageUrl,
      thumbnailUrl,
      sourceUrl,
      domain: 'commons.wikimedia.org',
      width: info.width,
      height: info.height,
    });
  }

  return out;
}

function buildPartnerAd(query: string) {
  const lower = query.toLowerCase();
  if (lower.includes('tech') || lower.includes('laptop') || lower.includes('phone') || lower.includes('repair')) {
    return {
      title: 'Framework — Upgradeable Laptops Built to Last',
      domain: 'frame.work',
      url: 'https://frame.work',
      description:
        'Repairable modular laptops made with recycled aluminum. Chrome Eco donates 100% of net ad profits to environmental nonprofits.',
      fundingNote: 'Privacy-safe climate partner ad · 3 trees / $100 Tree-Back',
    };
  }
  if (lower.includes('clean') || lower.includes('home') || lower.includes('kitchen') || lower.includes('plastic')) {
    return {
      title: 'Blueland — Plastic-Free Home Cleaning Refills',
      domain: 'blueland.com',
      url: 'https://blueland.com',
      description:
        'Refillable cleaning essentials without single-use plastic bottles. Zero third-party tracking.',
      fundingNote: 'Privacy-safe climate partner ad · 6 trees / $100 Tree-Back',
    };
  }
  return {
    title: 'tentree — Climate-Neutral Apparel That Plants Trees',
    domain: 'tentree.com',
    url: 'https://tentree.com',
    description:
      'Sustainable everyday essentials. Privacy-safe climate partner ads fund verified reforestation worldwide.',
    fundingNote: 'Privacy-safe climate partner ad · 100% net profit donated',
  };
}

async function handleLiveSearch(req: Request, res: Response) {
  const startedAt = Date.now();
  const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const rawMode = typeof req.body?.mode === 'string' ? req.body.mode.trim().toLowerCase() : 'all';
  const mode: SearchMode = VALID_MODES.has(rawMode as SearchMode)
    ? (rawMode as SearchMode)
    : 'all';

  if (!rawQuery) {
    res.status(400).json({ error: 'Please enter a search query.' });
    return;
  }
  if (rawQuery.length > 300) {
    res.status(400).json({ error: 'Search query must be 300 characters or fewer.' });
    return;
  }

  const effectiveQuery = buildEffectiveQuery(rawQuery, mode);

  const [webSettled, instantSettled, wikiSettled] = await Promise.allSettled([
    queryDuckDuckGoLite(effectiveQuery),
    queryDuckDuckGoInstant(rawQuery),
    queryWikipedia(rawQuery, mode === 'reference' ? 8 : 3),
  ]);

  const webItems = webSettled.status === 'fulfilled' ? webSettled.value : [];
  const wikiItems = wikiSettled.status === 'fulfilled' ? wikiSettled.value : [];
  const instantData =
    instantSettled.status === 'fulfilled'
      ? instantSettled.value
      : { abstract: undefined, relatedQueries: [] };

  const ordered =
    mode === 'reference'
      ? [...wikiItems, ...webItems]
      : [...webItems, ...wikiItems];

  const deduped = dedupeSearchResults(ordered).slice(0, 10);

  if (deduped.length === 0 && webSettled.status === 'rejected' && wikiSettled.status === 'rejected') {
    res.status(502).json({
      error: 'Chrome Eco Search could not reach the live web index right now. Please retry.',
    });
    return;
  }

  const relatedQueries =
    instantData.relatedQueries.length >= 2
      ? Array.from(new Set([...instantData.relatedQueries, ...buildRelatedQueries(rawQuery, mode)])).slice(0, 4)
      : buildRelatedQueries(rawQuery, mode);

  const payload: LiveSearchResponse = {
    query: rawQuery,
    mode,
    summary: instantData.abstract ?? '',
    results: deduped,
    relatedQueries,
    partnerAd: buildPartnerAd(rawQuery),
    searchTimeMs: Date.now() - startedAt,
    sourceCount: deduped.length,
  };

  res.json(payload);
}

async function handleLiveImageSearch(req: Request, res: Response) {
  const startedAt = Date.now();
  const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';

  if (!rawQuery) {
    res.status(400).json({ error: 'Please enter a search query.' });
    return;
  }
  if (rawQuery.length > 300) {
    res.status(400).json({ error: 'Search query must be 300 characters or fewer.' });
    return;
  }

  const [ovSettled, wpSettled] = await Promise.allSettled([
    queryOpenverseImages(rawQuery),
    queryWikipediaPageImages(rawQuery),
  ]);

  const ovImages = ovSettled.status === 'fulfilled' ? ovSettled.value : [];
  const wpImages = wpSettled.status === 'fulfilled' ? wpSettled.value : [];

  let fallbackImages: LiveImageResultItem[] = [];
  if (ovImages.length === 0 && wpImages.length === 0) {
    try {
      fallbackImages = await queryWikimediaImages(rawQuery);
    } catch {
      fallbackImages = [];
    }
  }

  const seen = new Set<string>();
  const combined: LiveImageResultItem[] = [];
  for (const img of [...ovImages, ...wpImages, ...fallbackImages]) {
    const key = img.imageUrl.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push(img);
    if (combined.length >= 24) break;
  }

  if (combined.length === 0 && ovSettled.status === 'rejected' && wpSettled.status === 'rejected') {
    res.status(502).json({
      error: 'Could not load live image results right now. Please retry.',
    });
    return;
  }

  res.json({
    query: rawQuery,
    images: combined,
    searchTimeMs: Date.now() - startedAt,
    sourceCount: combined.length,
  });
}

async function handleLiveYouTubeSearch(req: Request, res: Response) {
  const startedAt = Date.now();
  const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const rawVideoId = typeof req.body?.videoId === 'string' ? req.body.videoId.trim() : '';

  const effectiveQuery = rawQuery || 'featured documentaries nature science technology';
  if (effectiveQuery.length > 200) {
    res.status(400).json({ error: 'Search query must be 200 characters or fewer.' });
    return;
  }

  try {
    const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(effectiveQuery)}`;
    const ytRes = await fetchWithTimeout(
      ytUrl,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      },
      9000,
    );

    if (!ytRes.ok) {
      throw new Error(`YouTube returned status ${ytRes.status}`);
    }

    const html = await ytRes.text();
    let videos = parseYouTubeInitialData(html, 24);

    // If a watch videoId is requested, fetch its title/metadata from YouTube oEmbed too
    let currentVideo: { title: string; channel: string; thumbnailUrl: string } | null = null;
    if (rawVideoId && isValidYouTubeVideoId(rawVideoId)) {
      try {
        const oembedRes = await fetchWithTimeout(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${rawVideoId}`)}&format=json`,
          { headers: { 'User-Agent': USER_AGENT } },
          4000,
        );
        if (oembedRes.ok) {
          const oe = (await oembedRes.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          };
          currentVideo = {
            title: (oe.title || 'YouTube Video').trim(),
            channel: (oe.author_name || 'YouTube').trim(),
            thumbnailUrl: oe.thumbnail_url || `https://i.ytimg.com/vi/${rawVideoId}/hqdefault.jpg`,
          };
        }
      } catch {
        currentVideo = null;
      }

      videos = videos.filter((v) => v.videoId !== rawVideoId);
    }

    res.json({
      query: rawQuery,
      videos,
      currentVideo,
      searchTimeMs: Date.now() - startedAt,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to load live YouTube results.';
    res.status(502).json({ error: message });
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.post('/api/search', handleLiveSearch);
  app.post('/api/images', handleLiveImageSearch);
  app.post('/api/youtube', handleLiveYouTubeSearch);
  app.options('/api/proxy', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.status(204).end();
  });
  app.get('/api/proxy', handleProxyRequest);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Chrome Eco server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Chrome Eco server:', err);
  process.exit(1);
});
