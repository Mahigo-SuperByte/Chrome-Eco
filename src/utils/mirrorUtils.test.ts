import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMirrorFilename,
  buildSelfContainedMirrorHtml,
  extractCssAssetUrls,
  extractMirrorAssetUrls,
  formatBytes,
  isValidMirrorId,
  rewriteCssForMirror,
} from './mirrorUtils';

test('isValidMirrorId accepts safe IDs and rejects traversal attempts', () => {
  assert.equal(isValidMirrorId('a1b2c3d4-e5f6-7890-abcd-ef1234567890'), true);
  assert.equal(isValidMirrorId('mirror-12345'), true);
  assert.equal(isValidMirrorId('../etc/passwd'), false);
  assert.equal(isValidMirrorId('abc'), false);
  assert.equal(isValidMirrorId('bad/id/value'), false);
  assert.equal(isValidMirrorId('UPPERCASE-1234'), false);
});

test('formatBytes formats byte sizes cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(3 * 1024 * 1024), '3.00 MB');
});

test('buildMirrorFilename creates sanitized .html download name', () => {
  assert.equal(
    buildMirrorFilename('en.wikipedia.org', 'Reforestation — Wikipedia'),
    'chrome-eco-mirror-reforestation-wikipedia.html',
  );
  assert.equal(buildMirrorFilename('example.com', ''), 'chrome-eco-mirror-example-com.html');
});

test('extractMirrorAssetUrls prioritizes stylesheets and skips trackers', () => {
  const html = `
    <link rel="icon" href="/favicon.ico" />
    <link rel="stylesheet" href="/assets/main.css" />
    <img src="/img/forest.png" />
    <img src="https://doubleclick.net/pixel.gif" />
    <img src="javascript:alert(1)" />
  `;
  const assets = extractMirrorAssetUrls(html, 'https://example.org/page');
  assert.equal(assets.length, 3);
  assert.equal(assets[0].kind, 'css');
  assert.equal(assets[0].absoluteUrl, 'https://example.org/assets/main.css');
  assert.equal(assets[1].kind, 'icon');
  assert.equal(assets[2].kind, 'image');
});

test('extractCssAssetUrls and rewriteCssForMirror inline fetched assets', () => {
  const css = 'body { background: url("../img/bg.png"); } .ad { background: url("https://googlesyndication.com/a.png"); }';
  const urls = extractCssAssetUrls(css, 'https://example.org/css/site.css');
  assert.deepEqual(urls, ['https://example.org/img/bg.png']);

  const map = new Map<string, string>([
    ['https://example.org/img/bg.png', 'data:image/png;base64,AAAA'],
  ]);
  const rewritten = rewriteCssForMirror(css, 'https://example.org/css/site.css', map);
  assert.ok(rewritten.includes('url("data:image/png;base64,AAAA")'));
  assert.ok(rewritten.includes('url("")'));
});

test('buildSelfContainedMirrorHtml inlines CSS and images, strips trackers and scripts, keeps links navigable', () => {
  const html = `<!doctype html>
<html>
  <head>
    <title>Forest Guide &amp; Tips</title>
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'" />
    <link rel="stylesheet" href="/site.css" />
    <script src="https://www.google-analytics.com/analytics.js"></script>
    <script src="/app.js"></script>
  </head>
  <body>
    <img src="/hero.jpg" srcset="/hero-2x.jpg 2x" />
    <img src="https://doubleclick.net/track.gif" />
    <a href="/about">About</a>
  </body>
</html>`;

  const binaryMap = new Map<string, string>([
    ['https://forest.example/hero.jpg', 'data:image/jpeg;base64,HERO'],
  ]);
  const cssMap = new Map<string, string>([
    ['https://forest.example/site.css', 'h1 { color: green; }'],
  ]);

  const built = buildSelfContainedMirrorHtml(
    html,
    'https://forest.example/',
    binaryMap,
    cssMap,
    '2026-12-24T12:00:00.000Z',
  );

  assert.equal(built.title, 'Forest Guide & Tips');
  assert.equal(built.adsBlocked, 2);
  assert.equal(built.assetsInlined, 2);
  assert.ok(built.html.includes('data-eco-mirrored="https://forest.example/site.css"'));
  assert.ok(built.html.includes('h1 { color: green; }'));
  assert.ok(built.html.includes('src="data:image/jpeg;base64,HERO"'));
  assert.ok(!built.html.includes('srcset='));
  assert.ok(!built.html.includes('google-analytics.com'));
  assert.ok(!built.html.includes('/app.js'));
  assert.ok(!built.html.includes('Content-Security-Policy'));
  assert.ok(built.html.includes('href="https://forest.example/about"'));
  assert.ok(built.html.includes('eco-mirror-meta'));
});
