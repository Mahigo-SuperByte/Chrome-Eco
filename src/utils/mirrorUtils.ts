import { decodeHtmlEntities, extractSafeHostname } from './searchUtils.ts';
import { isTrackerUrl, resolveAbsoluteUrl } from './proxyUtils.ts';

export interface MirrorSnapshotMeta {
  id: string;
  url: string;
  finalUrl: string;
  title: string;
  domain: string;
  createdAt: string;
  bytes: number;
  originalBytes: number;
  assetsMirrored: number;
  assetsTotal: number;
  adsBlocked: number;
  carbonSavedGrams: number;
}

export interface MirrorAssetCandidate {
  absoluteUrl: string;
  kind: 'css' | 'image' | 'icon';
}

export interface BuiltMirrorResult {
  html: string;
  title: string;
  adsBlocked: number;
  assetsInlined: number;
}

const MIRROR_ID_REGEX = /^[a-z0-9][a-z0-9-]{7,63}$/;

export function isValidMirrorId(id: string): boolean {
  return MIRROR_ID_REGEX.test(id);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildMirrorFilename(domain: string, title?: string): string {
  const base = (title || domain || 'mirror')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const safeHost = (domain || 'site')
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const name = base || safeHost || 'mirror';
  return `chrome-eco-mirror-${name}.html`;
}

function getAttrValue(attrs: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\x60]+))`, 'i');
  const match = attrs.match(re);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

function setOrReplaceAttr(attrs: string, name: string, value: string): string {
  const escaped = value.replace(/"/g, '&quot;');
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\\x60]+)`, 'i');
  if (re.test(attrs)) {
    return attrs.replace(re, `${name}="${escaped}"`);
  }
  return `${attrs} ${name}="${escaped}"`;
}

function removeAttr(attrs: string, name: string): string {
  const re = new RegExp(`\\s*\\b${name}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\\x60]+)`, 'gi');
  return attrs.replace(re, '');
}

function isRelativeStylesheet(attrs: string): boolean {
  const rel = getAttrValue(attrs, 'rel');
  return Boolean(rel && /\bstylesheet\b/i.test(rel));
}

function isIconLink(attrs: string): boolean {
  const rel = getAttrValue(attrs, 'rel');
  return Boolean(rel && /\b(icon|apple-touch-icon)\b/i.test(rel));
}

/**
 * Extracts CSS, image, and favicon URLs referenced by an HTML document for offline mirroring.
 * Trackers and unsafe schemes are skipped automatically.
 */
export function extractMirrorAssetUrls(
  rawHtml: string,
  baseUrl: string,
  maxAssets: number = 28,
): MirrorAssetCandidate[] {
  const seen = new Set<string>();
  const cssCandidates: MirrorAssetCandidate[] = [];
  const otherCandidates: MirrorAssetCandidate[] = [];

  const add = (raw: string | null, kind: MirrorAssetCandidate['kind']) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return;
    const abs = resolveAbsoluteUrl(trimmed, baseUrl);
    if (!abs || isTrackerUrl(abs) || seen.has(abs)) return;
    seen.add(abs);
    if (kind === 'css') {
      cssCandidates.push({ absoluteUrl: abs, kind });
    } else {
      otherCandidates.push({ absoluteUrl: abs, kind });
    }
  };

  // Stylesheets and icons from <link>
  rawHtml.replace(/<link\b([^>]*)>/gi, (_m, attrs: string) => {
    const href = getAttrValue(attrs, 'href');
    if (isRelativeStylesheet(attrs)) {
      add(href, 'css');
    } else if (isIconLink(attrs)) {
      add(href, 'icon');
    }
    return _m;
  });

  // Images from <img>
  rawHtml.replace(/<img\b([^>]*)>/gi, (_m, attrs: string) => {
    const src = getAttrValue(attrs, 'src');
    const dataSrc = getAttrValue(attrs, 'data-src');
    add(src || dataSrc, 'image');
    return _m;
  });

  // Prioritize stylesheets first so mirrored pages always retain layout & typography
  return [...cssCandidates, ...otherCandidates].slice(0, maxAssets);
}

/**
 * Extracts referenced url(...) asset paths from a stylesheet (fonts, background images).
 */
export function extractCssAssetUrls(
  css: string,
  baseUrl: string,
  maxAssets: number = 12,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]+))\s*\)/gi, (_m, d?: string, s?: string, b?: string) => {
    if (out.length >= maxAssets) return _m;
    const raw = (d ?? s ?? b ?? '').trim();
    if (!raw || raw.startsWith('data:') || raw.startsWith('#') || raw.startsWith('blob:')) {
      return _m;
    }
    const abs = resolveAbsoluteUrl(raw, baseUrl);
    if (!abs || isTrackerUrl(abs) || seen.has(abs)) return _m;
    seen.add(abs);
    out.push(abs);
    return _m;
  });
  return out;
}

/**
 * Rewrites CSS url(...) references to inlined data URIs (when mirrored) or safe absolute URLs.
 */
export function rewriteCssForMirror(
  css: string,
  cssBaseUrl: string,
  binaryDataUris: Map<string, string>,
): string {
  return css.replace(
    /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]+))\s*\)/gi,
    (match, d?: string, s?: string, b?: string) => {
      const raw = (d ?? s ?? b ?? '').trim();
      if (!raw || raw.startsWith('data:') || raw.startsWith('#') || raw.startsWith('blob:')) {
        return match;
      }
      const abs = resolveAbsoluteUrl(raw, cssBaseUrl);
      if (!abs || isTrackerUrl(abs)) {
        return 'url("")';
      }
      const inlined = binaryDataUris.get(abs);
      if (inlined) {
        return `url("${inlined}")`;
      }
      return `url("${abs}")`;
    },
  );
}

/**
 * Builds a single-file, self-contained HTML snapshot that renders offline with inlined CSS/images
 * and zero active tracker scripts.
 */
export function buildSelfContainedMirrorHtml(
  rawHtml: string,
  baseUrl: string,
  binaryDataUris: Map<string, string>,
  stylesheets: Map<string, string>,
  capturedAtIso: string = new Date().toISOString(),
): BuiltMirrorResult {
  let adsBlocked = 0;
  let assetsInlined = 0;

  const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim())
    : extractSafeHostname(baseUrl);

  let html = rawHtml;

  // Strip base tags and CSP/refresh meta tags that interfere with offline standalone viewing
  html = html.replace(/<base\b[^>]*>/gi, '');
  html = html.replace(
    /<meta\b[^>]*http-equiv\s*=\s*(?:"(?:content-security-policy|refresh|x-frame-options)"|'(?:content-security-policy|refresh|x-frame-options)'|(?:content-security-policy|refresh|x-frame-options))[^>]*>/gi,
    '',
  );

  // Strip all external/inline scripts so mirrored snapshots are deterministic, offline-safe, and tracker-free
  html = html.replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, (_m, attrs: string) => {
    const src = getAttrValue(attrs, 'src');
    if (src) {
      const abs = resolveAbsoluteUrl(src, baseUrl);
      if (abs && isTrackerUrl(abs)) {
        adsBlocked += 1;
      }
    }
    return '';
  });

  // Inline stylesheets & icons
  html = html.replace(/<link\b([^>]*)>/gi, (_match, attrs: string) => {
    const href = getAttrValue(attrs, 'href');
    if (!href) return '';
    const abs = resolveAbsoluteUrl(href, baseUrl);
    if (!abs) return '';

    if (isTrackerUrl(abs)) {
      adsBlocked += 1;
      return '';
    }

    if (isRelativeStylesheet(attrs)) {
      const cssText = stylesheets.get(abs);
      if (cssText !== undefined) {
        assetsInlined += 1;
        const rewritten = rewriteCssForMirror(cssText, abs, binaryDataUris);
        // Prevent </style> inside remote CSS from prematurely closing the inline style tag
        const safeCss = rewritten.replace(/<\/style/gi, '<\\/style');
        return `<style data-eco-mirrored="${abs.replace(/"/g, '&quot;')}">\n${safeCss}\n</style>`;
      }
      return `<link${setOrReplaceAttr(removeAttr(attrs, 'integrity'), 'href', abs)}>`;
    }

    if (isIconLink(attrs)) {
      const dataUri = binaryDataUris.get(abs);
      if (dataUri) {
        assetsInlined += 1;
        return `<link${setOrReplaceAttr(removeAttr(attrs, 'integrity'), 'href', dataUri)}>`;
      }
      return `<link${setOrReplaceAttr(removeAttr(attrs, 'integrity'), 'href', abs)}>`;
    }

    // Drop preconnect/preload/dns-prefetch hints to keep snapshots quiet offline
    return '';
  });

  // Rewrite <style> blocks inside HTML
  html = html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_m, attrs: string, css: string) => {
    if (attrs.includes('data-eco-mirrored=')) {
      return _m;
    }
    const rewritten = rewriteCssForMirror(css, baseUrl, binaryDataUris);
    return `<style${attrs}>${rewritten}</style>`;
  });

  // Rewrite inline style="..." attributes
  html = html.replace(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_m, d?: string, s?: string) => {
    const css = d ?? s ?? '';
    if (!/url\(/i.test(css)) return _m;
    const rewritten = rewriteCssForMirror(css, baseUrl, binaryDataUris).replace(/"/g, '&quot;');
    return ` style="${rewritten}"`;
  });

  // Inline <img> elements and strip tracker pixels & broken srcset overrides
  html = html.replace(/<img\b([^>]*)>/gi, (_m, attrs: string) => {
    const rawSrc = getAttrValue(attrs, 'src') || getAttrValue(attrs, 'data-src');
    let nextAttrs = removeAttr(removeAttr(attrs, 'srcset'), 'integrity');
    nextAttrs = removeAttr(nextAttrs, 'loading');
    if (!rawSrc) return `<img${nextAttrs}>`;
    if (rawSrc.startsWith('data:')) return `<img${nextAttrs}>`;

    const abs = resolveAbsoluteUrl(rawSrc, baseUrl);
    if (!abs) return '';
    if (isTrackerUrl(abs)) {
      adsBlocked += 1;
      return '';
    }

    const dataUri = binaryDataUris.get(abs);
    if (dataUri) {
      assetsInlined += 1;
      nextAttrs = setOrReplaceAttr(nextAttrs, 'src', dataUri);
    } else {
      nextAttrs = setOrReplaceAttr(nextAttrs, 'src', abs);
    }
    return `<img${nextAttrs}>`;
  });

  // Drop <source srcset=...> inside <picture> when parent img was mirrored offline
  html = html.replace(/<source\b([^>]*)>/gi, (_m, attrs: string) => {
    const typeAttr = getAttrValue(attrs, 'type') || '';
    if (typeAttr.startsWith('image/')) return '';
    return _m;
  });

  // Rewrite <a href> to absolute URLs so links inside snapshots remain navigable
  html = html.replace(/<a\b([^>]*)>/gi, (_m, attrs: string) => {
    const href = getAttrValue(attrs, 'href');
    if (!href || href.startsWith('#') || /^(mailto:|tel:)/i.test(href.trim())) {
      return _m;
    }
    const abs = resolveAbsoluteUrl(href, baseUrl);
    if (!abs) {
      return `<a${removeAttr(attrs, 'href')}>`;
    }
    return `<a${setOrReplaceAttr(attrs, 'href', abs)}>`;
  });

  // Remove tracker iframes
  html = html.replace(/<iframe\b([^>]*)>[\s\S]*?<\/iframe>/gi, (_m, attrs: string) => {
    const src = getAttrValue(attrs, 'src');
    if (src) {
      const abs = resolveAbsoluteUrl(src, baseUrl);
      if (abs && isTrackerUrl(abs)) {
        adsBlocked += 1;
        return '';
      }
    }
    return _m;
  });

  // Minimal safe navigation bridge so clicking links inside a mirrored tab opens cleanly in Chrome Eco
  const safeBaseJson = JSON.stringify(baseUrl).replace(/<\/script/gi, '<\\/script');
  const safeTitleJson = JSON.stringify(title).replace(/<\/script/gi, '<\\/script');
  const safeDateJson = JSON.stringify(capturedAtIso).replace(/<\/script/gi, '<\\/script');
  const bridge = `<script data-eco-mirror-bridge="1">
(function(){
  try {
    var baseUrl = ${safeBaseJson};
    var metaTitle = ${safeTitleJson};
    var capturedAt = ${safeDateJson};
    window.parent.postMessage({ type: 'eco-mirror-meta', title: metaTitle, url: baseUrl, capturedAt: capturedAt }, '*');
    document.addEventListener('click', function(e) {
      var el = e.target;
      while (el && el.tagName !== 'A') el = el.parentElement;
      if (!el) return;
      var href = el.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#' || /^(mailto:|tel:)/i.test(href)) return;
      if (/^https?:\\/\\//i.test(href)) {
        e.preventDefault();
        window.parent.postMessage({ type: 'eco-navigate', url: href, newTab: Boolean(e.metaKey || e.ctrlKey || el.target === '_blank') }, '*');
      }
    }, true);
  } catch (err) {}
})();
</script>`;

  const comment = `<!-- Mirrored offline by Chrome Eco from ${baseUrl.replace(/--/g, '')} on ${capturedAtIso} -->\n`;

  if (/<head\b[^>]*>/i.test(html)) {
    html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n<meta name="eco-mirror-source" content="${baseUrl.replace(/"/g, '&quot;')}" />\n${bridge}`);
  } else {
    html = `${bridge}\n${html}`;
  }

  return {
    html: comment + html,
    title,
    adsBlocked,
    assetsInlined,
  };
}
