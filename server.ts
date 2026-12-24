import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import http from 'node:http';
import os from 'node:os';
import { promisify } from 'node:util';
import path from 'path';
import fs from 'fs';
import { WebSocketServer } from 'ws';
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
import {
  buildMirrorFilename,
  buildSelfContainedMirrorHtml,
  extractCssAssetUrls,
  extractMirrorAssetUrls,
  isValidMirrorId,
  type MirrorSnapshotMeta,
} from './src/utils/mirrorUtils.ts';
import { isSpaShellHtml, isValidVmId, sanitizeVmFilename } from './src/utils/vmUtils.ts';
import { VmSessionManager } from './server/vmManager.ts';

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
          .setHeader('X-Eco-Suggest-Vm', '1')
          .send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${host} — Direct View Recommended</title>
    <script>try{window.parent.postMessage({type:'eco-vm-fallback',reason:${JSON.stringify(isRateLimited ? 'ratelimit' : 'firewall')},url:${JSON.stringify(safeTarget).replace(/<\/script/gi, '<\\/script')}},'*');}catch(e){}</script>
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

      const isSpaShell = isSpaShellHtml(rawHtml);
      const isErrorPage = result.status >= 400;
      const shouldSuggestVm = isSpaShell || isErrorPage;
      const rewritten = rewriteHtmlForProxy(rawHtml, result.finalUrl, '/api/proxy');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Eco-Ads-Blocked', String(rewritten.adsBlocked));
      if (shouldSuggestVm) {
        res.setHeader('X-Eco-Suggest-Vm', '1');
      }
      const fallbackReason = isErrorPage ? 'http-error' : 'spa';
      const fallbackScript = `<script>try{window.parent.postMessage({type:'eco-vm-fallback',reason:${JSON.stringify(fallbackReason)},url:${JSON.stringify(result.finalUrl).replace(/<\/script/gi, '<\\/script')}},'*');}catch(e){}</script>`;
      const finalHtml = shouldSuggestVm
        ? /<head\b[^>]*>/i.test(rewritten.html)
          ? rewritten.html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${fallbackScript}`)
          : `${fallbackScript}\n${rewritten.html}`
        : rewritten.html;
      res.status(result.status >= 400 ? result.status : 200).send(finalHtml);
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
    const cleanTargetUrl = sanitizeExternalUrl(rawUrl) ?? '';
    const safeTarget = cleanTargetUrl.replace(/[<>&"']/g, '');
    const accept = String(req.headers.accept ?? '');

    if (accept.includes('text/html')) {
      res
        .status(502)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .setHeader('X-Eco-Suggest-Vm', '1')
        .send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <script>try{window.parent.postMessage({type:'eco-vm-fallback',reason:'proxy-error',url:${JSON.stringify(cleanTargetUrl).replace(/<\/script/gi, '<\\/script')}},'*');}catch(e){}</script>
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

const MIRROR_DIR = path.join(os.tmpdir(), 'chrome-eco-mirrors');
const MIRROR_INDEX_PATH = path.join(MIRROR_DIR, 'index.json');
const MAX_MIRRORS = 25;
const MAX_MIRROR_TOTAL_BYTES = 40 * 1024 * 1024;
const MAX_MIRROR_SNAPSHOT_ASSET_BYTES = 7 * 1024 * 1024;
const MAX_SINGLE_ASSET_BYTES = 1.5 * 1024 * 1024;

function ensureMirrorDir() {
  if (!fs.existsSync(MIRROR_DIR)) {
    fs.mkdirSync(MIRROR_DIR, { recursive: true });
  }
}

function readMirrorIndex(): MirrorSnapshotMeta[] {
  ensureMirrorDir();
  try {
    if (!fs.existsSync(MIRROR_INDEX_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(MIRROR_INDEX_PATH, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is MirrorSnapshotMeta =>
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        isValidMirrorId(item.id) &&
        fs.existsSync(getMirrorFilePath(item.id)),
    );
  } catch {
    return [];
  }
}

function writeMirrorIndex(items: MirrorSnapshotMeta[]) {
  ensureMirrorDir();
  fs.writeFileSync(MIRROR_INDEX_PATH, JSON.stringify(items, null, 2), 'utf8');
}

function getMirrorFilePath(id: string): string {
  const safeId = path.basename(id);
  const fullPath = path.resolve(MIRROR_DIR, `${safeId}.html`);
  if (!fullPath.startsWith(path.resolve(MIRROR_DIR) + path.sep)) {
    throw new Error('Invalid mirror path.');
  }
  return fullPath;
}

function pruneMirrorStore(items: MirrorSnapshotMeta[]): MirrorSnapshotMeta[] {
  const sorted = [...items].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const kept: MirrorSnapshotMeta[] = [];
  let runningBytes = 0;

  for (const item of sorted) {
    if (kept.length >= MAX_MIRRORS || runningBytes + item.bytes > MAX_MIRROR_TOTAL_BYTES) {
      try {
        const filePath = getMirrorFilePath(item.id);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // ignore cleanup error
      }
      continue;
    }
    runningBytes += item.bytes;
    kept.push(item);
  }
  return kept;
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

async function handleCreateMirror(req: Request, res: Response) {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ error: 'Please provide a website URL to mirror.' });
    return;
  }

  try {
    const page = await fetchExternalResource(rawUrl);
    const lowerType = page.contentType.toLowerCase();
    if (!lowerType.includes('text/html') && !lowerType.includes('application/xhtml+xml')) {
      res.status(400).json({ error: 'Only HTML web pages can be mirrored as offline snapshots.' });
      return;
    }

    const rawHtml = page.buffer.toString('utf8');
    const isBotFirewall =
      (page.status === 403 || page.status === 503) &&
      page.buffer.byteLength < 60_000 &&
      /firewall|access denied|attention required|just a moment|cf-browser-verification|captcha/i.test(rawHtml);
    if (isBotFirewall || page.status === 429) {
      const host = extractSafeHostname(page.finalUrl);
      res.status(502).json({
        error:
          page.status === 429
            ? `${host} temporarily rate-limited server requests (HTTP 429). Try mirroring another page or retry shortly.`
            : `${host} blocked automated mirroring with a bot firewall.`,
      });
      return;
    }

    const candidates = extractMirrorAssetUrls(rawHtml, page.finalUrl, 24);
    const stylesheets = new Map<string, string>();
    const binaryDataUris = new Map<string, string>();
    let assetBytesUsed = 0;

    await runWithConcurrency(candidates, 6, async (candidate) => {
      if (assetBytesUsed >= MAX_MIRROR_SNAPSHOT_ASSET_BYTES) return;
      try {
        const asset = await fetchExternalResource(candidate.absoluteUrl);
        if (asset.status !== 200 || asset.buffer.byteLength === 0) return;
        if (asset.buffer.byteLength > MAX_SINGLE_ASSET_BYTES) return;
        if (assetBytesUsed + asset.buffer.byteLength > MAX_MIRROR_SNAPSHOT_ASSET_BYTES) return;

        const mime = asset.contentType.split(';')[0].trim().toLowerCase();
        if (candidate.kind === 'css' || mime.includes('text/css')) {
          assetBytesUsed += asset.buffer.byteLength;
          stylesheets.set(candidate.absoluteUrl, asset.buffer.toString('utf8'));
        } else if (mime.startsWith('image/')) {
          assetBytesUsed += asset.buffer.byteLength;
          const safeMime = /^image\/[a-z0-9.+-]+$/i.test(mime) ? mime : 'image/png';
          binaryDataUris.set(
            candidate.absoluteUrl,
            `data:${safeMime};base64,${asset.buffer.toString('base64')}`,
          );
        }
      } catch {
        // Skip unreachable assets gracefully so the mirror still succeeds
      }
    });

    // Fetch a few CSS url() background images / icons referenced inside mirrored stylesheets
    const cssSubAssets: string[] = [];
    for (const [cssUrl, cssText] of stylesheets.entries()) {
      for (const sub of extractCssAssetUrls(cssText, cssUrl, 6)) {
        if (!binaryDataUris.has(sub) && cssSubAssets.length < 8) {
          cssSubAssets.push(sub);
        }
      }
    }

    if (cssSubAssets.length > 0 && assetBytesUsed < MAX_MIRROR_SNAPSHOT_ASSET_BYTES) {
      await runWithConcurrency(cssSubAssets, 4, async (subUrl) => {
        if (assetBytesUsed >= MAX_MIRROR_SNAPSHOT_ASSET_BYTES) return;
        try {
          const asset = await fetchExternalResource(subUrl);
          if (asset.status !== 200 || asset.buffer.byteLength === 0) return;
          if (asset.buffer.byteLength > MAX_SINGLE_ASSET_BYTES) return;
          if (assetBytesUsed + asset.buffer.byteLength > MAX_MIRROR_SNAPSHOT_ASSET_BYTES) return;
          const mime = asset.contentType.split(';')[0].trim().toLowerCase();
          if (mime.startsWith('image/') || mime.startsWith('font/')) {
            assetBytesUsed += asset.buffer.byteLength;
            binaryDataUris.set(
              subUrl,
              `data:${mime};base64,${asset.buffer.toString('base64')}`,
            );
          }
        } catch {
          // ignore
        }
      });
    }

    const capturedAt = new Date().toISOString();
    const built = buildSelfContainedMirrorHtml(
      rawHtml,
      page.finalUrl,
      binaryDataUris,
      stylesheets,
      capturedAt,
    );

    const id = crypto.randomUUID().toLowerCase();
    const snapshotBuf = Buffer.from(built.html, 'utf8');
    const domain = extractSafeHostname(page.finalUrl);
    const carbonSavedGrams = Number(
      (0.18 + Math.min(0.6, built.adsBlocked * 0.04 + built.assetsInlined * 0.015)).toFixed(2),
    );

    const meta: MirrorSnapshotMeta = {
      id,
      url: rawUrl,
      finalUrl: page.finalUrl,
      title: built.title || domain,
      domain,
      createdAt: capturedAt,
      bytes: snapshotBuf.byteLength,
      originalBytes: page.buffer.byteLength + assetBytesUsed,
      assetsMirrored: built.assetsInlined,
      assetsTotal: candidates.length,
      adsBlocked: built.adsBlocked,
      carbonSavedGrams,
    };

    ensureMirrorDir();
    fs.writeFileSync(getMirrorFilePath(id), snapshotBuf);
    const nextIndex = pruneMirrorStore([meta, ...readMirrorIndex()]);
    writeMirrorIndex(nextIndex);

    res.status(201).json(meta);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to mirror website.';
    res.status(502).json({ error: message });
  }
}

function handleListMirrors(_req: Request, res: Response) {
  const items = readMirrorIndex().sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  res.json({ mirrors: items });
}

function handleGetMirrorHtml(req: Request, res: Response) {
  const id = typeof req.params.id === 'string' ? req.params.id.trim().toLowerCase() : '';
  if (!isValidMirrorId(id)) {
    res.status(400).send('Invalid mirror ID.');
    return;
  }

  const filePath = getMirrorFilePath(id);
  if (!fs.existsSync(filePath)) {
    res.status(404).send('Mirror snapshot not found or expired.');
    return;
  }

  const isDownload = req.query.download === '1';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (isDownload) {
    const meta = readMirrorIndex().find((m) => m.id === id);
    const filename = buildMirrorFilename(meta?.domain ?? 'site', meta?.title);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  }

  res.sendFile(filePath);
}

function handleDeleteMirror(req: Request, res: Response) {
  const id = typeof req.params.id === 'string' ? req.params.id.trim().toLowerCase() : '';
  if (!isValidMirrorId(id)) {
    res.status(400).json({ error: 'Invalid mirror ID.' });
    return;
  }

  try {
    const filePath = getMirrorFilePath(id);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    const next = readMirrorIndex().filter((m) => m.id !== id);
    writeMirrorIndex(next);
    res.json({ ok: true, id });
  } catch {
    res.status(500).json({ error: 'Failed to delete mirror snapshot.' });
  }
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const vmManager = new VmSessionManager(assertPublicHttpUrl);

  app.use(express.json({ limit: '16kb' }));

  app.post('/api/search', handleLiveSearch);
  app.post('/api/images', handleLiveImageSearch);
  app.post('/api/youtube', handleLiveYouTubeSearch);
  app.post('/api/mirror', handleCreateMirror);
  app.get('/api/mirrors', handleListMirrors);
  app.get('/api/mirrors/:id', handleGetMirrorHtml);
  app.delete('/api/mirrors/:id', handleDeleteMirror);
  app.get('/api/vm/status', (_req, res) => {
    res.json(vmManager.getStatus());
  });

  app.get('/api/vm/downloads/:downloadId', (req, res) => {
    const downloadId = typeof req.params.downloadId === 'string' ? req.params.downloadId.trim() : '';
    const record = vmManager.getDownloadRecord(downloadId);
    if (!record) {
      res.status(404).send('Download not found or expired.');
      return;
    }
    const safeFilename = sanitizeVmFilename(record.filename, 'download.bin').replace(/"/g, '');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(record.filePath);
  });

  app.post('/api/vm/upload', express.json({ limit: '28mb' }), async (req, res) => {
    try {
      const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
      const chooserId = typeof req.body?.chooserId === 'string' ? req.body.chooserId.trim() : '';
      const rawFiles = Array.isArray(req.body?.files) ? req.body.files : [];

      if (!isValidVmId(sessionId) || !isValidVmId(chooserId)) {
        res.status(400).json({ error: 'Invalid session or file chooser identifier.' });
        return;
      }
      if (rawFiles.length === 0 || rawFiles.length > 10) {
        res.status(400).json({ error: 'Choose between 1 and 10 files to import.' });
        return;
      }

      const decodedFiles: Array<{ name: string; buffer: Buffer }> = [];
      let totalBytes = 0;
      for (const item of rawFiles) {
        if (!item || typeof item !== 'object') continue;
        const name = typeof (item as { name?: unknown }).name === 'string'
          ? (item as { name: string }).name
          : 'upload.bin';
        const base64 = typeof (item as { base64?: unknown }).base64 === 'string'
          ? (item as { base64: string }).base64
          : '';
        const buf = Buffer.from(base64, 'base64');
        totalBytes += buf.byteLength;
        if (totalBytes > 20 * 1024 * 1024) {
          res.status(413).json({ error: 'Total uploaded file size exceeds 20 MB.' });
          return;
        }
        decodedFiles.push({ name, buffer: buf });
      }

      const filenames = await vmManager.submitUploadedFiles(sessionId, chooserId, decodedFiles);
      res.json({ ok: true, filenames });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to import files into VM.';
      res.status(400).json({ error: message });
    }
  });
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

  // WebSocket server for Puppeteer Live VM video frames, live PCM audio, and input events
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
      if (reqUrl.pathname !== '/api/vm/ws') {
        return; // Let Vite/other handlers manage unrelated upgrades
      }
      const rawSessionId = (reqUrl.searchParams.get('sessionId') || '').trim().toLowerCase();
      const targetUrl = (reqUrl.searchParams.get('url') || '').trim();
      const safeSessionId = /^[a-z0-9-]{6,64}$/.test(rawSessionId)
        ? rawSessionId
        : crypto.randomUUID().toLowerCase();

      wss.handleUpgrade(req, socket, head, (ws) => {
        void vmManager.attachWebSocket(ws, safeSessionId, targetUrl || 'https://example.com');
      });
    } catch {
      socket.destroy();
    }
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

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Chrome Eco server listening on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    void vmManager.closeAll().finally(() => {
      server.close(() => process.exit(0));
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Chrome Eco server:', err);
  process.exit(1);
});
