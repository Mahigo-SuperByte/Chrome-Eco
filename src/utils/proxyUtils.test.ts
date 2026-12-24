import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBlockedHostname,
  isPrivateIpAddress,
  isTrackerUrl,
  resolveAbsoluteUrl,
  rewriteCssUrls,
  rewriteHtmlForProxy,
} from './proxyUtils';

test('isPrivateIpAddress blocks loopback, private, link-local, and IPv6 internal ranges', () => {
  assert.equal(isPrivateIpAddress('127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('10.0.5.12'), true);
  assert.equal(isPrivateIpAddress('172.16.0.1'), true);
  assert.equal(isPrivateIpAddress('192.168.1.44'), true);
  assert.equal(isPrivateIpAddress('169.254.169.254'), true);
  assert.equal(isPrivateIpAddress('::1'), true);
  assert.equal(isPrivateIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('93.184.216.34'), false);
  assert.equal(isPrivateIpAddress('1.1.1.1'), false);
});

test('isBlockedHostname blocks localhost, local domains, and private IPs', () => {
  assert.equal(isBlockedHostname('localhost'), true);
  assert.equal(isBlockedHostname('service.local'), true);
  assert.equal(isBlockedHostname('metadata.google.internal'), true);
  assert.equal(isBlockedHostname('127.0.0.1'), true);
  assert.equal(isBlockedHostname('www.ecosia.org'), false);
  assert.equal(isBlockedHostname('en.wikipedia.org'), false);
});

test('isTrackerUrl identifies common ad and analytics domains', () => {
  assert.equal(isTrackerUrl('https://www.googletagmanager.com/gtag/js?id=G-123'), true);
  assert.equal(isTrackerUrl('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'), true);
  assert.equal(isTrackerUrl('https://www.ecosia.org/main.css'), false);
});

test('resolveAbsoluteUrl resolves relative paths and rejects unsafe schemes', () => {
  assert.equal(
    resolveAbsoluteUrl('/assets/logo.png', 'https://www.ecosia.org/search?q=trees'),
    'https://www.ecosia.org/assets/logo.png',
  );
  assert.equal(
    resolveAbsoluteUrl('//cdn.example.org/app.js', 'https://example.org/'),
    'https://cdn.example.org/app.js',
  );
  assert.equal(resolveAbsoluteUrl('javascript:alert(1)', 'https://example.org/'), null);
  assert.equal(resolveAbsoluteUrl('#section', 'https://example.org/'), null);
});

test('rewriteCssUrls routes CSS url() assets through /api/proxy', () => {
  const css = 'body{background:url(/bg.png)} @import "theme.css";';
  const out = rewriteCssUrls(css, 'https://example.org/styles/main.css', '/api/proxy');
  assert.ok(out.includes('/api/proxy?url=https%3A%2F%2Fexample.org%2Fbg.png'));
  assert.ok(out.includes('/api/proxy?url=https%3A%2F%2Fexample.org%2Fstyles%2Ftheme.css'));
});

test('rewriteHtmlForProxy blocks trackers, rewrites assets, extracts title, and injects bridge', () => {
  const raw = `
    <html>
      <head>
        <title>Example Forest</title>
        <link rel="stylesheet" href="/style.css" integrity="sha384-abc">
        <script src="https://www.google-analytics.com/analytics.js"></script>
        <script src="/app.js"></script>
      </head>
      <body>
        <img src="/hero.jpg" srcset="/hero-2x.jpg 2x">
        <img src="https://doubleclick.net/pixel.gif">
      </body>
    </html>
  `;
  const result = rewriteHtmlForProxy(raw, 'https://example.org/page', '/api/proxy');
  assert.equal(result.pageTitle, 'Example Forest');
  assert.equal(result.adsBlocked, 2);
  assert.ok(!result.html.includes('google-analytics.com'));
  assert.ok(!result.html.includes('doubleclick.net'));
  assert.ok(result.html.includes('/api/proxy?url=https%3A%2F%2Fexample.org%2Fstyle.css'));
  assert.ok(result.html.includes('/api/proxy?url=https%3A%2F%2Fexample.org%2Fapp.js'));
  assert.ok(result.html.includes('/api/proxy?url=https%3A%2F%2Fexample.org%2Fhero.jpg'));
  assert.ok(result.html.includes('/api/proxy?url=https%3A%2F%2Fexample.org%2Fhero-2x.jpg'));
  assert.ok(!result.html.includes('integrity='));
  assert.ok(result.html.includes('eco-navigate'));
});

test('resolveAbsoluteUrl decodes HTML entities and rewriteHtmlForProxy escapes closing script tags', () => {
  assert.equal(
    resolveAbsoluteUrl('/w/load.php?lang=en&amp;modules=site.styles&amp;only=styles', 'https://en.wikipedia.org/wiki/Reforestation'),
    'https://en.wikipedia.org/w/load.php?lang=en&modules=site.styles&only=styles',
  );
  const raw = '<html><head><title>Bad </script><script>x</title></head><body>ok</body></html>';
  const out = rewriteHtmlForProxy(raw, 'https://example.org/', '/api/proxy');
  const scriptStart = out.html.indexOf('<script>');
  const scriptEnd = out.html.indexOf('</script>', scriptStart);
  const bridgeBlock = out.html.slice(scriptStart, scriptEnd);
  assert.ok(bridgeBlock.includes('eco-page-meta'));
  assert.ok(!bridgeBlock.includes('Bad </script>'));
  assert.ok(bridgeBlock.includes('\\u003c/script>'));
});

