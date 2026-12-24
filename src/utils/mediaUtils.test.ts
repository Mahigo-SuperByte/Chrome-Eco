import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractScratchProjectId,
  isValidYouTubeVideoId,
  parseGoogleSearchUrl,
  parseScratchOrTurboWarpUrl,
  parseYouTubeInitialData,
  parseYouTubeUrl,
  shouldUseDirectEmbed,
} from './mediaUtils';

test('parseGoogleSearchUrl extracts query and image mode from Google search URLs', () => {
  assert.deepEqual(
    parseGoogleSearchUrl('https://www.google.com/search?q=reforestation+projects'),
    { query: 'reforestation projects', isImages: false },
  );
  assert.deepEqual(
    parseGoogleSearchUrl('https://google.co.uk/search?q=mangroves&tbm=isch'),
    { query: 'mangroves', isImages: true },
  );
  assert.equal(parseGoogleSearchUrl('https://www.google.com/'), null);
  assert.equal(parseGoogleSearchUrl('https://example.org/search?q=trees'), null);
});

test('parseYouTubeUrl handles watch, shorts, youtu.be, search, and home URLs', () => {
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/'), { kind: 'home' });
  assert.deepEqual(
    parseYouTubeUrl('https://www.youtube.com/results?search_query=climate+news'),
    { kind: 'search', query: 'climate news' },
  );
  assert.deepEqual(
    parseYouTubeUrl('https://www.youtube.com/watch?v=v8L5XUSOGM4&t=12s'),
    { kind: 'watch', videoId: 'v8L5XUSOGM4' },
  );
  assert.deepEqual(
    parseYouTubeUrl('https://youtu.be/eqh2OKxS8sg'),
    { kind: 'watch', videoId: 'eqh2OKxS8sg' },
  );
  assert.deepEqual(
    parseYouTubeUrl('https://m.youtube.com/shorts/qIiG6rXlufE'),
    { kind: 'watch', videoId: 'qIiG6rXlufE' },
  );
  assert.equal(parseYouTubeUrl('https://en.wikipedia.org/wiki/YouTube'), null);
});

test('isValidYouTubeVideoId strictly accepts 11-char safe IDs', () => {
  assert.equal(isValidYouTubeVideoId('v8L5XUSOGM4'), true);
  assert.equal(isValidYouTubeVideoId('short'), false);
  assert.equal(isValidYouTubeVideoId('bad<script>'), false);
});

test('parseYouTubeInitialData extracts deduplicated video metadata safely', () => {
  const sampleData = {
    contents: {
      sectionList: [
        {
          videoRenderer: {
            videoId: 'v8L5XUSOGM4',
            title: { runs: [{ text: 'Turning Desert Green' }] },
            ownerText: { runs: [{ text: 'TruGeo' }] },
            shortViewCountText: { simpleText: '197K views' },
            lengthText: { simpleText: '11:06' },
            publishedTimeText: { simpleText: '1 year ago' },
            thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/v8L5XUSOGM4/hqdefault.jpg' }] },
          },
        },
        {
          videoRenderer: {
            videoId: 'v8L5XUSOGM4',
            title: { runs: [{ text: 'Duplicate entry' }] },
          },
        },
        {
          videoRenderer: {
            videoId: 'invalid-id',
            title: { runs: [{ text: 'Should skip' }] },
          },
        },
      ],
    },
  };
  const html = `<html><head><script>var ytInitialData = ${JSON.stringify(sampleData)};</script></head></html>`;
  const items = parseYouTubeInitialData(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].videoId, 'v8L5XUSOGM4');
  assert.equal(items[0].title, 'Turning Desert Green');
  assert.equal(items[0].channel, 'TruGeo');
  assert.equal(items[0].duration, '11:06');
  assert.equal(items[0].url, 'https://www.youtube.com/watch?v=v8L5XUSOGM4');
});

test('parseScratchOrTurboWarpUrl and extractScratchProjectId rewrite to valid /embed URLs', () => {
  assert.equal(extractScratchProjectId('60917032'), '60917032');
  assert.equal(extractScratchProjectId('https://scratch.mit.edu/projects/60917032/fullscreen/'), '60917032');
  assert.equal(extractScratchProjectId('https://turbowarp.org/10128407'), '10128407');
  assert.equal(extractScratchProjectId('https://example.org/projects/12345'), null);

  assert.deepEqual(
    parseScratchOrTurboWarpUrl('https://scratch.mit.edu/projects/60917032'),
    { kind: 'embed', projectId: '60917032', embedUrl: 'https://turbowarp.org/60917032/embed' },
  );
  assert.deepEqual(
    parseScratchOrTurboWarpUrl('https://turbowarp.org/60917032'),
    { kind: 'embed', projectId: '60917032', embedUrl: 'https://turbowarp.org/60917032/embed' },
  );
  assert.deepEqual(
    parseScratchOrTurboWarpUrl('https://scratch.mit.edu/'),
    { kind: 'hub' },
  );
  assert.equal(parseScratchOrTurboWarpUrl('https://threejs.org/'), null);
});

test('shouldUseDirectEmbed flags known WebGL/3D/game embed hosts', () => {
  assert.equal(shouldUseDirectEmbed('https://threejs.org/examples/'), true);
  assert.equal(shouldUseDirectEmbed('https://turbowarp.org/60917032/embed'), true);
  assert.equal(shouldUseDirectEmbed('https://slowroads.io/'), true);
  assert.equal(shouldUseDirectEmbed('https://en.wikipedia.org/wiki/WebGL'), false);
});

