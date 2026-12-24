import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computePcm16Rms,
  encodeVmAudioFrame,
  encodeVmVideoFrame,
  isSpaShellHtml,
  mapCanvasPointToVm,
  parseVmBinaryFrame,
  sanitizeVmCommand,
  shouldAutoFallbackToVm,
} from './vmUtils';

test('shouldAutoFallbackToVm routes interactive SPAs and keeps Scratch on WebGL embed', () => {
  assert.equal(shouldAutoFallbackToVm('https://demoqa.com/buttons'), true);
  assert.equal(shouldAutoFallbackToVm('https://www.google.com/'), true);
  assert.equal(shouldAutoFallbackToVm('https://www.reddit.com/r/nature'), true);
  assert.equal(shouldAutoFallbackToVm('https://scratch.mit.edu/projects/60917032'), false);
  assert.equal(shouldAutoFallbackToVm('https://turbowarp.org/60917032/embed'), false);
  assert.equal(shouldAutoFallbackToVm('https://en.wikipedia.org/wiki/Forest'), false);
});

test('isSpaShellHtml detects empty React/Vite root shells accurately', () => {
  const spa = '<!doctype html><html><head><script type="module" src="/assets/index.js"></script></head><body><div id="root"></div></body></html>';
  const staticPage = '<!doctype html><html><body><h1>Example Domain</h1><p>This domain is for illustrative examples with plenty of static readable text content already rendered by the server.</p></body></html>';
  assert.equal(isSpaShellHtml(spa), true);
  assert.equal(isSpaShellHtml(staticPage), false);
});

test('binary video and PCM16 audio frames round-trip losslessly', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x10]);
  const videoFrame = encodeVmVideoFrame(jpeg);
  const parsedVideo = parseVmBinaryFrame(videoFrame);
  assert.equal(parsedVideo?.kind, 'video');
  assert.deepEqual(Array.from(parsedVideo?.payload ?? []), Array.from(jpeg));

  const pcm = new Int16Array([0, 8192, -8192, 16384]);
  const pcmBytes = new Uint8Array(pcm.buffer);
  const audioFrame = encodeVmAudioFrame(24000, 1, pcmBytes);
  const parsedAudio = parseVmBinaryFrame(audioFrame);
  assert.equal(parsedAudio?.kind, 'audio');
  assert.equal(parsedAudio?.sampleRate, 24000);
  assert.equal(parsedAudio?.channels, 1);
  assert.equal(parsedAudio?.payload.byteLength, pcmBytes.byteLength);
  assert.ok(computePcm16Rms(pcm) > 0.3 && computePcm16Rms(pcm) < 0.4);
});

test('mapCanvasPointToVm maps pointer coordinates accurately across viewport scales', () => {
  const p = mapCanvasPointToVm(420, 280, { left: 100, top: 100, width: 640, height: 360 }, 1280, 720);
  assert.deepEqual(p, { x: 640, y: 360 });
  const clamped = mapCanvasPointToVm(0, 9999, { left: 50, top: 50, width: 640, height: 360 }, 1280, 720);
  assert.deepEqual(clamped, { x: 0, y: 720 });
});

test('sanitizeVmCommand validates allowed events and drops malformed payloads', () => {
  assert.equal(sanitizeVmCommand(null), null);
  assert.equal(sanitizeVmCommand({ type: 'unknown' }), null);
  assert.deepEqual(sanitizeVmCommand({ type: 'vm:audio', enabled: true, volume: 2 }), {
    type: 'vm:audio',
    enabled: true,
    volume: 1,
  });
  assert.deepEqual(
    sanitizeVmCommand({ type: 'vm:mouse', action: 'down', x: 120.4, y: 240.6, button: 'right', clickCount: 2 }),
    {
      type: 'vm:mouse',
      action: 'down',
      x: 120,
      y: 241,
      button: 'right',
      clickCount: 2,
      deltaX: 0,
      deltaY: 0,
    },
  );
  assert.equal(sanitizeVmCommand({ type: 'vm:mouse', action: 'explode', x: 1, y: 1 }), null);
});
