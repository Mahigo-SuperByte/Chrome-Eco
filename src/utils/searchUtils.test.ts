import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRelatedQueries,
  classifyGreenDomain,
  dedupeSearchResults,
  estimateResultCarbon,
  extractSafeHostname,
  getEcoPartnerRate,
  parseDuckDuckGoLiteHtml,
  sanitizeExternalUrl,
  stripHtmlTags,
  unwrapDuckDuckGoUrl,
  type LiveSearchResultItem,
} from './searchUtils';

test('sanitizeExternalUrl allows only http and https protocols', () => {
  assert.equal(sanitizeExternalUrl('https://ecosia.org/projects'), 'https://ecosia.org/projects');
  assert.equal(sanitizeExternalUrl('http://example.com'), 'http://example.com/');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,hi'), null);
  assert.equal(sanitizeExternalUrl('not-a-url'), null);
});

test('classifyGreenDomain verifies sustainable, public, and educational domains', () => {
  const ecosia = classifyGreenDomain('www.ecosia.org');
  assert.equal(ecosia.isGreenVerified, true);
  assert.ok(ecosia.greenBadgeLabel?.includes('Carbon Negative'));

  const gov = classifyGreenDomain('climate.nasa.gov');
  assert.equal(gov.isGreenVerified, true);

  const edu = classifyGreenDomain('stanford.edu');
  assert.equal(edu.isGreenVerified, true);

  const random = classifyGreenDomain('randomshop.example');
  assert.equal(random.isGreenVerified, false);
});

test('getEcoPartnerRate matches Chrome Eco Tree-Back partner domains', () => {
  assert.equal(getEcoPartnerRate('www.tentree.com'), '10 trees / $100');
  assert.equal(getEcoPartnerRate('wornwear.patagonia.com'), '5 trees / $100');
  assert.equal(getEcoPartnerRate('example.com'), undefined);
});

test('dedupeSearchResults removes duplicate URLs and unsafe protocols', () => {
  const items: LiveSearchResultItem[] = [
    {
      id: '1',
      title: 'A',
      url: 'https://trees.org/',
      domain: 'trees.org',
      snippet: 'First',
      isGreenVerified: true,
      estimatedCarbonPerLoad: 0.14,
      typicalAdsBlocked: 2,
    },
    {
      id: '2',
      title: 'A dup',
      url: 'https://trees.org',
      domain: 'trees.org',
      snippet: 'Second',
      isGreenVerified: true,
      estimatedCarbonPerLoad: 0.14,
      typicalAdsBlocked: 2,
    },
    {
      id: '3',
      title: 'Bad',
      url: 'javascript:void(0)',
      domain: '',
      snippet: 'Unsafe',
      isGreenVerified: false,
      estimatedCarbonPerLoad: 0.2,
      typicalAdsBlocked: 5,
    },
  ];
  const deduped = dedupeSearchResults(items);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].title, 'A');
});

test('extractSafeHostname strips protocol and www', () => {
  assert.equal(extractSafeHostname('https://www.wikipedia.org/wiki/Forest'), 'wikipedia.org');
});

test('estimateResultCarbon gives lower estimates to green verified domains', () => {
  const green = estimateResultCarbon('ecosia.org', true);
  const regular = estimateResultCarbon('ecosia.org', false);
  assert.ok(green < regular);
});

test('buildRelatedQueries produces 4 tailored queries', () => {
  const queries = buildRelatedQueries('mangroves', 'all');
  assert.equal(queries.length, 4);
  assert.ok(queries[0].includes('mangroves'));
});


test('stripHtmlTags removes tags and decodes entities safely', () => {
  assert.equal(
    stripHtmlTags('<span class="searchmatch">Ecosia</span> &amp; &quot;trees&quot;'),
    'Ecosia & "trees"',
  );
});

test('unwrapDuckDuckGoUrl resolves uddg redirect links and rejects unsafe schemes', () => {
  assert.equal(
    unwrapDuckDuckGoUrl('//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.ecosia.org%2Fprojects'),
    'https://www.ecosia.org/projects',
  );
  assert.equal(
    unwrapDuckDuckGoUrl('javascript:alert(1)'),
    null,
  );
});

test('parseDuckDuckGoLiteHtml extracts real links, titles, and snippets', () => {
  const sampleHtml = `
    <table>
      <tr><td><a rel="nofollow" href="https://www.ecosia.org/" class='result-link'>Ecosia - Plant Trees</a></td></tr>
      <tr><td class='result-snippet'>Search the web and <b>plant trees</b> worldwide.</td></tr>
      <tr><td><a rel="nofollow" href="https://duckduckgo.com/y.js?ad=1" class='result-link'>Ad</a></td></tr>
      <tr><td class='result-snippet'>Sponsored redirect</td></tr>
      <tr><td><a rel="nofollow" href="https://en.wikipedia.org/wiki/Reforestation" class='result-link'>Reforestation &amp; Ecology</a></td></tr>
      <tr><td class='result-snippet'>Encyclopedia article covering native forest restoration.</td></tr>
    </table>
  `;
  const parsed = parseDuckDuckGoLiteHtml(sampleHtml);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].title, 'Ecosia - Plant Trees');
  assert.equal(parsed[0].url, 'https://www.ecosia.org/');
  assert.equal(parsed[0].snippet, 'Search the web and plant trees worldwide.');
  assert.equal(parsed[1].title, 'Reforestation & Ecology');
});

