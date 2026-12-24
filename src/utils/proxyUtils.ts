import { decodeHtmlEntities, sanitizeExternalUrl } from './searchUtils.ts';

const TRACKER_DOMAINS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'google-analytics.com',
  'googletagmanager.com',
  'adservice.google.com',
  'pagead2.googlesyndication.com',
  'connect.facebook.net',
  'facebook.com/tr',
  'analytics.tiktok.com',
  'scorecardresearch.com',
  'quantserve.com',
  'taboola.com',
  'outbrain.com',
  'criteo.com',
  'criteo.net',
  'pubmatic.com',
  'rubiconproject.com',
  'openx.net',
  'adnxs.com',
  'hotjar.com',
  'mixpanel.com',
  'segment.io',
  'cdn.segment.com',
  'bat.bing.com',
  'ads-twitter.com',
  'amazon-adsystem.com',
  'moatads.com',
  'demdex.net',
  'omtrdc.net',
  'newrelic.com',
  'clarity.ms',
];

export function isPrivateIpAddress(ip: string): boolean {
  const clean = ip.trim().toLowerCase();

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (clean.startsWith('::ffff:')) {
    return isPrivateIpAddress(clean.slice(7));
  }

  // IPv6 loopback / unspecified / unique local / link-local / multicast
  if (
    clean === '::1' ||
    clean === '::' ||
    clean.startsWith('fc') ||
    clean.startsWith('fd') ||
    clean.startsWith('fe80:') ||
    clean.startsWith('ff')
  ) {
    return true;
  }

  // IPv4 check
  const parts = clean.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }

  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a >= 224) return true; // multicast / reserved

  return false;
}

export function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === 'metadata.google.internal' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.arpa')
  ) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(lower) || lower.includes(':')) {
    return isPrivateIpAddress(lower);
  }
  return false;
}

export function isTrackerUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  return TRACKER_DOMAINS.some((tracker) => {
    const idx = lower.indexOf(tracker);
    if (idx === -1) return false;
    const prev = idx === 0 ? '' : lower[idx - 1];
    return prev === '' || prev === '.' || prev === '/' || prev === '@';
  });
}

export function resolveAbsoluteUrl(rawRef: string, baseUrl: string): string | null {
  const trimmed = decodeHtmlEntities(rawRef).trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('javascript:')
  ) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl).toString();
    return sanitizeExternalUrl(resolved);
  } catch {
    return null;
  }
}

export function makeProxyAssetUrl(targetUrl: string, proxyEndpoint: string = '/api/proxy'): string {
  return `${proxyEndpoint}?url=${encodeURIComponent(targetUrl)}`;
}

/**
 * Rewrites CSS url(...) and @import references to fetch through the Chrome Eco proxy.
 */
export function rewriteCssUrls(
  cssText: string,
  baseUrl: string,
  proxyEndpoint: string = '/api/proxy',
): string {
  const withUrlRewritten = cssText.replace(
    /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi,
    (full, q1, q2, bare) => {
      const raw = (q1 ?? q2 ?? bare ?? '').trim();
      if (!raw || raw.startsWith('data:') || raw.startsWith('#')) return full;
      const abs = resolveAbsoluteUrl(raw, baseUrl);
      if (!abs) return full;
      if (isTrackerUrl(abs)) return 'url("about:blank")';
      return `url("${makeProxyAssetUrl(abs, proxyEndpoint)}")`;
    },
  );

  return withUrlRewritten.replace(
    /@import\s+(?:"([^"]+)"|'([^']+)')/gi,
    (full, q1, q2) => {
      const raw = (q1 ?? q2 ?? '').trim();
      const abs = resolveAbsoluteUrl(raw, baseUrl);
      if (!abs) return full;
      return `@import "${makeProxyAssetUrl(abs, proxyEndpoint)}"`;
    },
  );
}

function rewriteSrcset(
  srcset: string,
  baseUrl: string,
  proxyEndpoint: string,
): string {
  return srcset
    .split(',')
    .map((candidate) => {
      const parts = candidate.trim().split(/\s+/);
      if (!parts[0]) return candidate;
      const abs = resolveAbsoluteUrl(parts[0], baseUrl);
      if (!abs) return candidate;
      parts[0] = makeProxyAssetUrl(abs, proxyEndpoint);
      return parts.join(' ');
    })
    .join(', ');
}

export interface RewrittenHtmlResult {
  html: string;
  adsBlocked: number;
  pageTitle?: string;
}

/**
 * Rewrites external HTML so stylesheets, images, scripts, fonts, and links load cleanly
 * inside Chrome Eco's sandboxed browser tab while blocking known ad/tracker resources.
 */
export function rewriteHtmlForProxy(
  rawHtml: string,
  pageUrl: string,
  proxyEndpoint: string = '/api/proxy',
): RewrittenHtmlResult {
  let adsBlocked = 0;
  let html = rawHtml;

  // Extract initial <title>
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch
    ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 120)
    : undefined;

  // Remove CSP / framing meta tags and <base> tags so proxy rewriting governs resolution
  html = html.replace(/<meta[^>]*http-equiv=(?:"|')?content-security-policy(?:"|')?[^>]*>/gi, '');
  html = html.replace(/<meta[^>]*http-equiv=(?:"|')?x-frame-options(?:"|')?[^>]*>/gi, '');
  html = html.replace(/<base[^>]*>/gi, '');

  // Strip known tracker/ad <script src="..."> tags and count them
  html = html.replace(
    /<script\b([^>]*\bsrc=(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*)>[\s\S]*?<\/script>/gi,
    (full, attrs, s1, s2, s3) => {
      const rawSrc = s1 || s2 || s3 || '';
      const abs = resolveAbsoluteUrl(rawSrc, pageUrl);
      if (abs && isTrackerUrl(abs)) {
        adsBlocked += 1;
        return '';
      }
      if (!abs) return full;
      // Strip integrity/crossorigin so proxied scripts execute cleanly
      const cleanedAttrs = String(attrs)
        .replace(/\sintegrity=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/\scrossorigin(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, '')
        .replace(
          /\bsrc=(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
          `src="${makeProxyAssetUrl(abs, proxyEndpoint)}"`,
        );
      return `<script ${cleanedAttrs}></script>`;
    },
  );

  // Strip known tracker pixels / ad iframes and auto-fix TurboWarp embed URLs
  html = html.replace(
    /<(iframe|img)\b([^>]*\bsrc=(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*)(\/?)>/gi,
    (full, tag, attrs, s1, s2, s3, slash) => {
      const rawSrc = s1 || s2 || s3 || '';
      const abs = resolveAbsoluteUrl(rawSrc, pageUrl);
      if (abs && isTrackerUrl(abs)) {
        adsBlocked += 1;
        return '';
      }
      if (!abs) return full;

      // Never embed bare turbowarp.org/<id> inside an iframe (causes "Invalid TurboWarp Embed")
      let targetUrl = abs;
      if (String(tag).toLowerCase() === 'iframe') {
        const twMatch = abs.match(/^https?:\/\/(?:www\.)?turbowarp\.org\/(\d{4,12})(?:\/(?:editor|fullscreen))?\/?$/i);
        if (twMatch) {
          targetUrl = `https://turbowarp.org/${twMatch[1]}/embed`;
          const fixedAttrs = String(attrs).replace(
            /\bsrc=(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
            `src="${targetUrl}"`,
          );
          return `<${tag} ${fixedAttrs}${slash}>`;
        }
      }

      let nextAttrs = String(attrs).replace(
        /\bsrc=(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
        `src="${makeProxyAssetUrl(targetUrl, proxyEndpoint)}"`,
      );
      nextAttrs = nextAttrs.replace(
        /\bsrcset=(?:"([^"]*)"|'([^']*)')/i,
        (_m, ss1, ss2) => `srcset="${rewriteSrcset(ss1 ?? ss2 ?? '', pageUrl, proxyEndpoint)}"`,
      );
      return `<${tag} ${nextAttrs}${slash}>`;
    },
  );

  // Rewrite <source srcset="..."> and <video poster="...">
  html = html.replace(/<source\b([^>]*)>/gi, (_full, attrs) => {
    const nextAttrs = String(attrs)
      .replace(
        /\bsrcset=(?:"([^"]*)"|'([^']*)')/i,
        (_m, ss1, ss2) => `srcset="${rewriteSrcset(ss1 ?? ss2 ?? '', pageUrl, proxyEndpoint)}"`,
      )
      .replace(/\bsrc=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i, (orig, s1, s2, s3) => {
        const abs = resolveAbsoluteUrl(s1 || s2 || s3 || '', pageUrl);
        return abs ? `src="${makeProxyAssetUrl(abs, proxyEndpoint)}"` : orig;
      });
    return `<source ${nextAttrs}>`;
  });

  // Rewrite <link href="..."> (stylesheets, icons, preload)
  html = html.replace(/<link\b([^>]*)>/gi, (full, attrs) => {
    const hrefMatch = String(attrs).match(/\bhref=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (!hrefMatch) return full;
    const rawHref = hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '';
    const abs = resolveAbsoluteUrl(rawHref, pageUrl);
    if (!abs) return full;
    if (isTrackerUrl(abs)) {
      adsBlocked += 1;
      return '';
    }
    const cleanedAttrs = String(attrs)
      .replace(/\sintegrity=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\scrossorigin(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, '')
      .replace(/\bhref=(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `href="${makeProxyAssetUrl(abs, proxyEndpoint)}"`);
    return `<link ${cleanedAttrs}>`;
  });

  // Rewrite inline <style> blocks
  html = html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_full, attrs, css) => {
    return `<style${attrs}>${rewriteCssUrls(String(css), pageUrl, proxyEndpoint)}</style>`;
  });

  // Rewrite inline style="...url(...)..."
  html = html.replace(/\bstyle=(?:"([^"]*)"|'([^']*)')/gi, (_full, s1, s2) => {
    const css = s1 ?? s2 ?? '';
    return `style="${rewriteCssUrls(css, pageUrl, proxyEndpoint).replace(/"/g, '&quot;')}"`;
  });

  // Inject lightweight sandboxed browser bridge script at top of <head>
  // (no access to parent origin, cookies, or localStorage)
  const safePageUrlJson = JSON.stringify(pageUrl).replace(/</g, '\\u003c');
  const safeTitleJson = JSON.stringify(pageTitle ?? '').replace(/</g, '\\u003c');
  const bridgeScript = `
<script>
(function(){
  try {
    // Provide isolated empty cookie/storage stubs inside the sandboxed tab so third-party
    // scripts and WebGL game engines that access cookie/localStorage/sessionStorage do not crash.
    function makeMemStorage() {
      var map = Object.create(null);
      return {
        get length() { return Object.keys(map).length; },
        key: function(i) { return Object.keys(map)[i] || null; },
        getItem: function(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
        setItem: function(k, v) { map[String(k)] = String(v); },
        removeItem: function(k) { delete map[String(k)]; },
        clear: function() { map = Object.create(null); }
      };
    }
    try {
      void document.cookie;
    } catch (_c) {
      try {
        Object.defineProperty(document, 'cookie', {
          configurable: true,
          get: function() { return ''; },
          set: function() {}
        });
      } catch (_d) {}
    }
    try {
      void window.localStorage;
    } catch (_ls) {
      try {
        Object.defineProperty(window, 'localStorage', { configurable: true, value: makeMemStorage() });
      } catch (_dls) {}
    }
    try {
      void window.sessionStorage;
    } catch (_ss) {
      try {
        Object.defineProperty(window, 'sessionStorage', { configurable: true, value: makeMemStorage() });
      } catch (_dss) {}
    }
    var PAGE_URL = ${safePageUrlJson};
    var PAGE_ORIGIN = '';
    try { PAGE_ORIGIN = new URL(PAGE_URL).origin; } catch (_o) {}
    var PROXY_PREFIX = ${JSON.stringify(proxyEndpoint)};
    function rewriteDynamicAssetUrl(raw) {
      if (typeof raw !== 'string') return raw;
      var t = raw.trim();
      if (!t || t.indexOf('data:') === 0 || t.indexOf('blob:') === 0 || t.indexOf(PROXY_PREFIX + '?') === 0) {
        return raw;
      }
      try {
        var resolved = new URL(t, PAGE_URL);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return raw;
        // Rewrite same-origin / relative dynamic asset fetches (WASM, GLB, JSON, textures)
        if (resolved.origin === PAGE_ORIGIN || resolved.origin === window.location.origin) {
          var target = resolved.origin === window.location.origin
            ? PAGE_ORIGIN + resolved.pathname + resolved.search + resolved.hash
            : resolved.toString();
          return PROXY_PREFIX + '?url=' + encodeURIComponent(target);
        }
      } catch (_ru) {}
      return raw;
    }
    try {
      if (typeof window.fetch === 'function') {
        var origFetch = window.fetch.bind(window);
        window.fetch = function(input, init) {
          var method = (init && init.method ? String(init.method) : 'GET').toUpperCase();
          if (method === 'GET' && typeof input === 'string') {
            return origFetch(rewriteDynamicAssetUrl(input), init);
          }
          return origFetch(input, init);
        };
      }
    } catch (_pf) {}
    try {
      var origXhrOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, url) {
        if (String(method || 'GET').toUpperCase() === 'GET' && typeof url === 'string') {
          var nextArgs = Array.prototype.slice.call(arguments);
          nextArgs[1] = rewriteDynamicAssetUrl(url);
          return origXhrOpen.apply(this, nextArgs);
        }
        return origXhrOpen.apply(this, arguments);
      };
    } catch (_px) {}
    var ADS_BLOCKED = ${adsBlocked};
    function sendMeta() {
      var title = document.title || ${safeTitleJson} || '';
      window.parent.postMessage({ type: 'eco-page-meta', url: PAGE_URL, title: title, adsBlocked: ADS_BLOCKED }, '*');
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', sendMeta);
    } else {
      sendMeta();
    }
    window.addEventListener('load', function() {
      sendMeta();
      setTimeout(function() {
        try {
          var bodyText = (document.body && document.body.innerText ? document.body.innerText : '').replace(/\s+/g, ' ').trim();
          var hasVisualMedia = Boolean(document.querySelector('img[src], canvas, video, svg, iframe'));
          if (
            (bodyText.length < 25 && !hasVisualMedia) ||
            (bodyText.length < 260 && /enable javascript|turn javascript on|browser is not supported|please verify you are a human|access denied/i.test(bodyText))
          ) {
            window.parent.postMessage({ type: 'eco-vm-fallback', reason: 'runtime', url: PAGE_URL }, '*');
          }
        } catch (_chk) {}
      }, 1400);
    });
    document.addEventListener('click', function(e) {
      var el = e.target;
      while (el && el.tagName !== 'A') el = el.parentElement;
      if (!el) return;
      var href = el.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return;
      try {
        var resolved = new URL(href, PAGE_URL).toString();
        if (resolved.indexOf('http://') === 0 || resolved.indexOf('https://') === 0) {
          e.preventDefault();
          var openNew = e.metaKey || e.ctrlKey || e.shiftKey || el.getAttribute('target') === '_blank';
          window.parent.postMessage({ type: 'eco-navigate', url: resolved, newTab: openNew }, '*');
        }
      } catch (_err) {}
    }, true);
    function dispatchFormNavigate(form) {
      if (!form || form.tagName !== 'FORM') return false;
      var method = (form.getAttribute('method') || 'get').toLowerCase();
      if (method !== 'get') return false;
      var rawAction = form.getAttribute('action') || PAGE_URL;
      try {
        var actionUrl = new URL(rawAction, PAGE_URL);
        var fd = new FormData(form);
        fd.forEach(function(val, key) {
          if (typeof val === 'string' && key) {
            actionUrl.searchParams.set(key, val);
          }
        });
        var finalUrl = actionUrl.toString();
        if (finalUrl.indexOf('http://') === 0 || finalUrl.indexOf('https://') === 0) {
          var openNew = form.getAttribute('target') === '_blank';
          window.parent.postMessage({ type: 'eco-navigate', url: finalUrl, newTab: openNew }, '*');
          return true;
        }
      } catch (_err) {}
      return false;
    }
    document.addEventListener('submit', function(e) {
      if (dispatchFormNavigate(e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
    try {
      var origSubmit = HTMLFormElement.prototype.submit;
      HTMLFormElement.prototype.submit = function() {
        if (dispatchFormNavigate(this)) return;
        return origSubmit.apply(this, arguments);
      };
    } catch (_fs) {}
    document.addEventListener('keydown', function(e) {
      if (e.key !== 'Enter' || e.shiftKey) return;
      var el = e.target;
      if (!el || !el.form) return;
      if (el.tagName === 'TEXTAREA' && el.getAttribute('name') === 'q') {
        if (dispatchFormNavigate(el.form)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    }, true);
  } catch (_err) {}
})();
</script>`.trim();

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${bridgeScript}`);
  } else if (/<body[^>]*>/i.test(html)) {
    html = html.replace(/<body[^>]*>/i, (m) => `${m}\n${bridgeScript}`);
  } else {
    html = `${bridgeScript}\n${html}`;
  }

  return { html, adsBlocked, pageTitle };
}
