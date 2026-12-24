import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer, { type Browser, type CDPSession, type Page } from 'puppeteer-core';
import type { WebSocket } from 'ws';
import {
  encodeVmAudioFrame,
  encodeVmVideoFrame,
  isValidVmId,
  sanitizeVmFilename,
  VM_SPECIAL_KEY_CODES,
  type VmClientCommand,
} from '../src/utils/vmUtils.ts';

export interface VmMetaPayload {
  type: 'vm:meta';
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
}

export interface VmStatusPayload {
  type: 'vm:status';
  state: 'starting' | 'ready' | 'navigating' | 'error' | 'closed';
  message?: string;
  audioEnabled: boolean;
  audioBackend: 'webaudio-bridge';
  executablePath?: string;
  width: number;
  height: number;
}

export interface VmDownloadPayload {
  type: 'vm:download';
  downloadId: string;
  filename: string;
  bytes: number;
  url: string;
}

export interface VmFileChooserPayload {
  type: 'vm:file-chooser';
  chooserId: string;
  multiple: boolean;
  accept: string;
}

export interface VmFileUploadedPayload {
  type: 'vm:file-uploaded';
  chooserId: string;
  filenames: string[];
}

export interface VmDownloadRecord {
  id: string;
  filePath: string;
  filename: string;
  bytes: number;
  createdAt: number;
}

export type AssertPublicUrlFn = (rawUrl: string) => Promise<URL>;

const VM_WIDTH = 1280;
const VM_HEIGHT = 720;
const MAX_CONCURRENT_SESSIONS = 3;
const DISCONNECT_GRACE_MS = 45_000;
const MAX_IDLE_SESSION_MS = 5 * 60_000;
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
const MAX_UPLOAD_TOTAL_BYTES = 20 * 1024 * 1024;
const MAX_UPLOAD_FILES = 10;
const DOWNLOAD_TTL_MS = 15 * 60_000;
const MAX_STORED_DOWNLOADS = 40;
export const VM_FILES_ROOT = path.resolve(os.tmpdir(), 'chrome-eco-vm-files');

/**
 * Injected into every page & iframe inside the Puppeteer VM via CDP evaluateOnNewDocument.
 * Captures real live audio from:
 *   1) All Web Audio API graphs (games, WebGL, synths, Scratch/TurboWarp)
 *   2) All <video> and <audio> HTMLMediaElements (YouTube, streams, podcasts)
 * Downsamples to 24kHz signed 16-bit PCM mono and streams chunks over the exposed
 * CDP binding `window.__ecoVmAudioPcm` directly to Node -> WebSocket -> User speakers.
 */
const VM_AUDIO_CAPTURE_SCRIPT = `
(() => {
  try {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  } catch {}

  if (window.__ecoVmAudioInstalled) return;
  window.__ecoVmAudioInstalled = true;

  const TARGET_RATE = 24000;
  const BUFFER_SIZE = 2048;
  const trackedContexts = new Set();
  const hookedNodes = new WeakSet();
  const hookedMedia = new WeakSet();
  // Strong global keep-alive prevents Chromium GC from stopping ScriptProcessorNode callbacks
  const keepAlive = (window.__ecoVmKeepAlive = window.__ecoVmKeepAlive || []);
  let audioEnabled = true;
  let vmVolume = 1;
  let mediaCtx = null;

  function toBase64(uint8) {
    let binary = '';
    const step = 0x4000;
    for (let i = 0; i < uint8.length; i += step) {
      binary += String.fromCharCode.apply(null, uint8.subarray(i, i + step));
    }
    return btoa(binary);
  }

  function sendFloatChunk(input, inRate) {
    if (!audioEnabled || typeof window.__ecoVmAudioPcm !== 'function') return;
    if (!input || !input.length) return;

    // Peak gate skips pure digital zero without cutting soft music/dialogue
    let peak = 0;
    for (let i = 0; i < input.length; i += 4) {
      const a = Math.abs(input[i]);
      if (a > peak) peak = a;
    }
    if (peak < 0.0001) return;

    const rate = inRate || 48000;
    const ratio = rate / TARGET_RATE;
    const outLen = Math.max(1, Math.floor(input.length / ratio));
    const pcm16 = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let acc = 0;
      for (let j = start; j < end; j++) acc += input[j];
      const sample = Math.max(-1, Math.min(1, (acc / (end - start)) * vmVolume));
      pcm16[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    }

    try {
      window.__ecoVmAudioPcm(toBase64(new Uint8Array(pcm16.buffer)), TARGET_RATE);
    } catch {}
  }

  const OrigAudioCtx = window.AudioContext || window.webkitAudioContext;
  const origConnect = window.AudioNode && window.AudioNode.prototype.connect;

  function attachTapToContext(ctx) {
    if (!ctx || trackedContexts.has(ctx) || !origConnect) return;
    trackedContexts.add(ctx);
    try {
      const tap = ctx.createGain();
      tap.gain.value = 1;
      const proc = ctx.createScriptProcessor(BUFFER_SIZE, 2, 1);
      const silent = ctx.createGain();
      silent.gain.value = 0;
      hookedNodes.add(tap);
      hookedNodes.add(proc);
      hookedNodes.add(silent);
      keepAlive.push(ctx, tap, proc, silent);

      proc.onaudioprocess = (event) => {
        const ch0 = event.inputBuffer.getChannelData(0);
        const ch1 = event.inputBuffer.numberOfChannels > 1 ? event.inputBuffer.getChannelData(1) : null;
        if (!ch1) {
          sendFloatChunk(ch0, ctx.sampleRate || 48000);
          return;
        }
        const mixed = new Float32Array(ch0.length);
        for (let i = 0; i < ch0.length; i++) {
          mixed[i] = (ch0[i] + ch1[i]) * 0.5;
        }
        sendFloatChunk(mixed, ctx.sampleRate || 48000);
      };

      origConnect.call(tap, proc);
      origConnect.call(proc, silent);
      origConnect.call(silent, ctx.destination);
      ctx.__ecoVmTap = tap;
      ctx.__ecoVmProc = proc;
    } catch {}
  }

  function getMediaCaptureContext() {
    if (!mediaCtx && OrigAudioCtx) {
      try {
        mediaCtx = new OrigAudioCtx();
        attachTapToContext(mediaCtx);
      } catch {
        return null;
      }
    }
    if (mediaCtx && mediaCtx.state === 'suspended') {
      mediaCtx.resume().catch(() => {});
    }
    return mediaCtx;
  }

  function isCrossOriginOpaqueMedia(el) {
    try {
      const src = el.currentSrc || el.src || '';
      if (!src || src.startsWith('blob:') || src.startsWith('data:')) return false;
      const u = new URL(src, location.href);
      return u.origin !== location.origin && !el.crossOrigin;
    } catch {
      return false;
    }
  }

  function hookMediaElement(el) {
    if (!el || hookedMedia.has(el)) return;
    hookedMedia.add(el);
    try {
      if (audioEnabled && el.muted && !el.__ecoVmInitUnmuted) {
        el.muted = false;
        el.__ecoVmInitUnmuted = true;
      }
      const ctx = getMediaCaptureContext();
      if (!ctx || !ctx.__ecoVmTap || !origConnect) return;

      const tryCaptureStream = () => {
        try {
          const fn = el.captureStream || el.mozCaptureStream;
          if (typeof fn === 'function') {
            const stream = fn.call(el);
            const audioTracks = stream && typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
            if (audioTracks.length > 0 && !el.__ecoVmStreamSrc) {
              const src = ctx.createMediaStreamSource(stream);
              hookedNodes.add(src);
              keepAlive.push(stream, src);
              origConnect.call(src, ctx.__ecoVmTap);
              el.__ecoVmStreamSrc = src;
              el.__ecoVmStreamAttached = true;
              return true;
            }
          }
        } catch {}
        return false;
      };

      const attachElementSource = () => {
        if (el.__ecoVmElementSrc || el.__ecoVmStreamAttached) return true;
        if (isCrossOriginOpaqueMedia(el) && tryCaptureStream()) return true;
        try {
          const mediaSrc = ctx.createMediaElementSource(el);
          hookedNodes.add(mediaSrc);
          keepAlive.push(mediaSrc);
          origConnect.call(mediaSrc, ctx.__ecoVmTap);
          origConnect.call(mediaSrc, ctx.destination);
          el.__ecoVmElementSrc = mediaSrc;
          el.__ecoVmStreamAttached = true;
          return true;
        } catch {
          return tryCaptureStream();
        }
      };

      attachElementSource();
      el.addEventListener('play', () => {
        if (mediaCtx && mediaCtx.state === 'suspended') mediaCtx.resume().catch(() => {});
        attachElementSource();
      }, { passive: true });
      el.addEventListener('playing', () => {
        if (mediaCtx && mediaCtx.state === 'suspended') mediaCtx.resume().catch(() => {});
        attachElementSource();
      }, { passive: true });
    } catch {}
  }

  if (OrigAudioCtx && origConnect) {
    const WrappedAudioCtx = function(...args) {
      const ctx = new OrigAudioCtx(...args);
      attachTapToContext(ctx);
      return ctx;
    };
    WrappedAudioCtx.prototype = OrigAudioCtx.prototype;
    Object.setPrototypeOf(WrappedAudioCtx, OrigAudioCtx);
    window.AudioContext = WrappedAudioCtx;
    if (window.webkitAudioContext) window.webkitAudioContext = WrappedAudioCtx;

    window.AudioNode.prototype.connect = function(...args) {
      const result = origConnect.apply(this, args);
      try {
        const target = args[0];
        if (
          !hookedNodes.has(this) &&
          target &&
          this.context &&
          target === this.context.destination
        ) {
          attachTapToContext(this.context);
          if (this.context.__ecoVmTap && target !== this.context.__ecoVmTap) {
            origConnect.call(this, this.context.__ecoVmTap);
          }
        }
      } catch {}
      return result;
    };
  }

  if (window.HTMLMediaElement && window.HTMLMediaElement.prototype.play) {
    const origPlay = window.HTMLMediaElement.prototype.play;
    window.HTMLMediaElement.prototype.play = function(...args) {
      hookMediaElement(this);
      return origPlay.apply(this, args);
    };
  }

  function scanMedia() {
    try {
      document.querySelectorAll('video, audio').forEach(hookMediaElement);
    } catch {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scanMedia, { once: true });
  } else {
    scanMedia();
  }

  try {
    const observer = new MutationObserver(() => scanMedia());
    observer.observe(document.documentElement || document, { childList: true, subtree: true });
  } catch {}
  setInterval(scanMedia, 900);

  window.__ecoVmSetAudioState = (enabled, volume) => {
    audioEnabled = Boolean(enabled);
    if (typeof volume === 'number' && Number.isFinite(volume)) {
      vmVolume = Math.max(0, Math.min(1, volume));
    }
    if (audioEnabled) {
      trackedContexts.forEach((ctx) => {
        if (ctx && ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
      });
      document.querySelectorAll('video, audio').forEach((el) => {
        hookMediaElement(el);
        try {
          if (el.muted && !el.__ecoVmInitUnmuted) {
            el.muted = false;
            el.__ecoVmInitUnmuted = true;
          }
        } catch {}
      });
    }
  };
})();
`;

function walkForBinary(dir: string, targetNames: Set<string>, maxDepth: number, depth = 0): string | null {
  if (depth > maxDepth) return null;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  // Prefer full chrome / chromium binary over headless shell when both exist
  for (const entry of entries) {
    if (entry.isFile() && targetNames.has(entry.name)) {
      const candidate = path.join(dir, entry.name);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {
        // skip non-executable
      }
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const found = walkForBinary(path.join(dir, entry.name), targetNames, maxDepth, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

export function findChromiumExecutable(): string | null {
  const envCandidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.env.CHROMIUM_PATH,
  ].filter((x): x is string => Boolean(x && x.trim()));

  for (const p of envCandidates) {
    if (fs.existsSync(p)) return p;
  }

  const systemCandidates = [
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  for (const p of systemCandidates) {
    if (fs.existsSync(p)) return p;
  }

  const searchRoots = [
    process.env.PUPPETEER_CACHE_DIR,
    '/ms-playwright',
    '/opt/render/.cache/puppeteer',
    path.join(os.tmpdir(), 'chrome-eco-browsers'),
    path.join(os.homedir(), '.cache', 'puppeteer'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(process.cwd(), '.cache', 'puppeteer'),
  ].filter((x): x is string => Boolean(x && x.trim()));

  const fullNames = new Set(['chrome', 'chromium', 'chrome-linux64']);
  const shellNames = new Set(['chrome-headless-shell']);

  for (const root of searchRoots) {
    if (!fs.existsSync(root)) continue;
    const full = walkForBinary(root, fullNames, 4);
    if (full) return full;
  }
  for (const root of searchRoots) {
    if (!fs.existsSync(root)) continue;
    const shell = walkForBinary(root, shellNames, 4);
    if (shell) return shell;
  }

  return null;
}

let chromiumInstallPromise: Promise<string | null> | null = null;

async function ensureChromiumExecutable(onStatus?: (msg: string) => void): Promise<string | null> {
  const existing = findChromiumExecutable();
  if (existing) return existing;

  if (!chromiumInstallPromise) {
    chromiumInstallPromise = (async () => {
      try {
        onStatus?.('First-time cloud setup: downloading Chromium runtime for Live VM…');
        const browsers = await import('@puppeteer/browsers');
        const platform = browsers.detectBrowserPlatform();
        if (!platform) return null;
        const cacheDir =
          process.env.PUPPETEER_CACHE_DIR?.trim() || path.join(os.tmpdir(), 'chrome-eco-browsers');
        fs.mkdirSync(cacheDir, { recursive: true });
        const buildId = await browsers.resolveBuildId(
          browsers.Browser.CHROMEHEADLESSSHELL,
          platform,
          browsers.BrowserTag.STABLE,
        );
        const installed = await browsers.install({
          browser: browsers.Browser.CHROMEHEADLESSSHELL,
          buildId,
          cacheDir,
          platform,
        });
        if (installed.executablePath && fs.existsSync(installed.executablePath)) {
          return installed.executablePath;
        }
      } catch {
        // fallback to findChromiumExecutable scan below
      }
      return findChromiumExecutable();
    })().finally(() => {
      chromiumInstallPromise = null;
    });
  }

  return chromiumInstallPromise;
}

class VmSession {
  readonly id: string;
  private browser: Browser | null = null;
  private page: Page | null = null;
  private cdp: CDPSession | null = null;
  private browserCdp: CDPSession | null = null;
  private clients = new Set<WebSocket>();
  private audioEnabled = true;
  private audioVolume = 1;
  private closed = false;
  private lastActivity = Date.now();
  private closeTimer: NodeJS.Timeout | null = null;
  private currentUrl = '';
  private currentTitle = '';
  private loading = false;
  private readonly sessionDir: string;
  private readonly downloadsDir: string;
  private readonly uploadsDir: string;
  private pendingDownloads = new Map<string, { url: string; suggestedFilename: string }>();
  private pendingChoosers = new Map<
    string,
    { backendNodeId: number; multiple: boolean; accept: string; createdAt: number }
  >();
  private readonly assertPublicUrl: AssertPublicUrlFn;
  private readonly onDownloadReady: (record: VmDownloadRecord) => void;
  private readonly onDestroy: (id: string) => void;

  constructor(
    id: string,
    assertPublicUrl: AssertPublicUrlFn,
    onDownloadReady: (record: VmDownloadRecord) => void,
    onDestroy: (id: string) => void,
  ) {
    if (!isValidVmId(id)) {
      throw new Error('Invalid VM session identifier.');
    }
    this.id = id;
    const baseDir = path.resolve(VM_FILES_ROOT, id);
    if (!baseDir.startsWith(VM_FILES_ROOT + path.sep)) {
      throw new Error('Invalid VM workspace path.');
    }
    this.sessionDir = baseDir;
    this.downloadsDir = path.resolve(baseDir, 'downloads');
    this.uploadsDir = path.resolve(baseDir, 'uploads');
    this.assertPublicUrl = assertPublicUrl;
    this.onDownloadReady = onDownloadReady;
    this.onDestroy = onDestroy;
  }

  attachClient(ws: WebSocket) {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    this.clients.add(ws);
    this.lastActivity = Date.now();
  }

  detachClient(ws: WebSocket) {
    this.clients.delete(ws);
    if (this.clients.size === 0 && !this.closed) {
      this.closeTimer = setTimeout(() => {
        if (this.clients.size === 0) {
          void this.close();
        }
      }, DISCONNECT_GRACE_MS);
    }
  }

  isIdleExpired(now: number): boolean {
    return this.clients.size === 0 && now - this.lastActivity > MAX_IDLE_SESSION_MS;
  }

  private broadcastJson(
    payload:
      | VmMetaPayload
      | VmStatusPayload
      | VmDownloadPayload
      | VmFileChooserPayload
      | VmFileUploadedPayload
      | { type: 'vm:pong' },
  ) {
    const text = JSON.stringify(payload);
    for (const client of this.clients) {
      if (client.readyState === 1) {
        try {
          client.send(text);
        } catch {
          // ignore closed socket
        }
      }
    }
  }

  private broadcastBinary(frame: Uint8Array) {
    for (const client of this.clients) {
      if (client.readyState === 1 && client.bufferedAmount < 4 * 1024 * 1024) {
        try {
          client.send(frame, { binary: true });
        } catch {
          // ignore closed socket
        }
      }
    }
  }

  private async emitMeta() {
    if (!this.page || this.closed) return;
    try {
      const url = this.page.url() || this.currentUrl;
      const title = (await this.page.title().catch(() => this.currentTitle)) || this.currentTitle || url;
      let canGoBack = false;
      let canGoForward = false;
      if (this.cdp) {
        const history = (await this.cdp.send('Page.getNavigationHistory').catch(() => null)) as
          | { currentIndex: number; entries: unknown[] }
          | null;
        if (history) {
          canGoBack = history.currentIndex > 0;
          canGoForward = history.currentIndex < history.entries.length - 1;
        }
      }
      this.currentUrl = url;
      this.currentTitle = title;
      this.broadcastJson({
        type: 'vm:meta',
        url,
        title,
        canGoBack,
        canGoForward,
        loading: this.loading,
      });
    } catch {
      // ignore transient navigation race
    }
  }

  async emitSnapshotTo(ws: WebSocket) {
    if (this.closed || ws.readyState !== 1) return;
    try {
      ws.send(
        JSON.stringify({
          type: 'vm:status',
          state: this.loading ? 'navigating' : this.page ? 'ready' : 'starting',
          message: this.loading ? `Loading ${this.currentUrl}…` : 'Live Chromium VM ready',
          audioEnabled: this.audioEnabled,
          audioBackend: 'webaudio-bridge',
          width: VM_WIDTH,
          height: VM_HEIGHT,
        } satisfies VmStatusPayload),
      );
      await this.emitMeta();
      if (this.cdp && this.page && !this.closed && ws.readyState === 1) {
        const snap = (await this.cdp
          .send('Page.captureScreenshot', { format: 'jpeg', quality: 74 })
          .catch(() => null)) as { data?: string } | null;
        if (snap?.data && ws.readyState === 1) {
          ws.send(encodeVmVideoFrame(Buffer.from(snap.data, 'base64')), { binary: true });
        }
      }
      await this.syncAudioStateToPage();
    } catch {
      // ignore closed socket on reattach
    }
  }

  async start(initialUrl: string) {
    const safeUrl = (await this.assertPublicUrl(initialUrl)).toString();
    const executablePath = await ensureChromiumExecutable((msg) => {
      this.broadcastJson({
        type: 'vm:status',
        state: 'starting',
        message: msg,
        audioEnabled: this.audioEnabled,
        audioBackend: 'webaudio-bridge',
        width: VM_WIDTH,
        height: VM_HEIGHT,
      });
    });
    if (!executablePath) {
      this.broadcastJson({
        type: 'vm:status',
        state: 'error',
        message:
          'No Chromium binary found on this server. Set CHROME_EXECUTABLE_PATH or run render-build.sh to install Chrome on Render.',
        audioEnabled: this.audioEnabled,
        audioBackend: 'webaudio-bridge',
        width: VM_WIDTH,
        height: VM_HEIGHT,
      });
      throw new Error('Chromium executable not found.');
    }

    this.broadcastJson({
      type: 'vm:status',
      state: 'starting',
      message: 'Booting live Chromium VM with audio bridge…',
      audioEnabled: this.audioEnabled,
      audioBackend: 'webaudio-bridge',
      executablePath: path.basename(executablePath),
      width: VM_WIDTH,
      height: VM_HEIGHT,
    });

    fs.mkdirSync(this.downloadsDir, { recursive: true });
    fs.mkdirSync(this.uploadsDir, { recursive: true });

    this.browser = await puppeteer.launch({
      executablePath,
      headless: true,
      defaultViewport: { width: VM_WIDTH, height: VM_HEIGHT, deviceScaleFactor: 1 },
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--lang=en-US,en',
        '--autoplay-policy=no-user-gesture-required',
        '--use-fake-ui-for-media-stream',
        '--disable-audio-output',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--enable-webgl',
        '--use-gl=angle',
        '--use-angle=swiftshader-webgl',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--disable-features=IsolateOrigins,site-per-process',
        '--window-size=1280,720',
      ],
    });

    const pages = await this.browser.pages();
    this.page = pages[0] ?? (await this.browser.newPage());
    await this.page.setViewport({ width: VM_WIDTH, height: VM_HEIGHT, deviceScaleFactor: 1 });
    await this.page.setUserAgent(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      {
        architecture: 'x86',
        bitness: '64',
        brands: [
          { brand: 'Google Chrome', version: '131' },
          { brand: 'Chromium', version: '131' },
          { brand: 'Not_A Brand', version: '24' },
        ],
        fullVersionList: [
          { brand: 'Google Chrome', version: '131.0.6778.86' },
          { brand: 'Chromium', version: '131.0.6778.86' },
          { brand: 'Not_A Brand', version: '24.0.0.0' },
        ],
        mobile: false,
        model: '',
        platform: 'Linux',
        platformVersion: '6.5.0',
      },
    );

    // Expose live PCM audio bridge binding before any page loads (bypasses CSP, works in iframes)
    await this.page.exposeFunction('__ecoVmAudioPcm', (base64Pcm: string, sampleRate: number) => {
      if (!this.audioEnabled || this.closed || typeof base64Pcm !== 'string') return;
      if (base64Pcm.length > 64_000) return;
      try {
        const pcmBytes = Buffer.from(base64Pcm, 'base64');
        if (pcmBytes.byteLength < 2) return;
        const rate = typeof sampleRate === 'number' && Number.isFinite(sampleRate) ? sampleRate : 24000;
        this.broadcastBinary(encodeVmAudioFrame(rate, 1, pcmBytes));
      } catch {
        // ignore malformed chunk
      }
    });

    await this.page.evaluateOnNewDocument(VM_AUDIO_CAPTURE_SCRIPT);

    this.page.on('load', () => {
      this.loading = false;
      void this.emitMeta();
      void this.syncAudioStateToPage();
    });
    this.page.on('framenavigated', (frame) => {
      if (frame === this.page?.mainFrame()) {
        this.currentUrl = frame.url();
        void this.emitMeta();
      }
      void this.syncAudioStateToPage();
    });
    this.page.on('frameattached', () => {
      void this.syncAudioStateToPage();
    });
    this.page.on('popup', async (popup) => {
      // Keep popups inside the same VM tab so users never lose windows
      try {
        const popupUrl = popup?.url();
        await popup?.close();
        if (popupUrl && /^https?:\/\//i.test(popupUrl)) {
          await this.navigate(popupUrl);
        }
      } catch {
        // ignore
      }
    });

    this.browserCdp = await this.browser.target().createCDPSession();
    await this.browserCdp.send('Browser.setDownloadBehavior', {
      behavior: 'allowAndName',
      downloadPath: this.downloadsDir,
      eventsEnabled: true,
    });
    this.browserCdp.on('Browser.downloadWillBegin', (ev: { guid: string; url: string; suggestedFilename?: string }) => {
      this.pendingDownloads.set(ev.guid, {
        url: ev.url || '',
        suggestedFilename: sanitizeVmFilename(ev.suggestedFilename || 'download.bin'),
      });
    });
    this.browserCdp.on(
      'Browser.downloadProgress',
      (ev: { guid: string; state: string; totalBytes?: number; receivedBytes?: number; filePath?: string }) => {
        if (ev.state === 'canceled') {
          this.pendingDownloads.delete(ev.guid);
          return;
        }
        if (ev.state !== 'completed') return;

        const info = this.pendingDownloads.get(ev.guid);
        this.pendingDownloads.delete(ev.guid);

        const candidatePath = path.resolve(ev.filePath || path.join(this.downloadsDir, path.basename(ev.guid)));
        if (!candidatePath.startsWith(this.downloadsDir + path.sep) || !fs.existsSync(candidatePath)) {
          return;
        }
        const stat = fs.statSync(candidatePath);
        if (!stat.isFile() || stat.size > MAX_DOWNLOAD_BYTES) {
          fs.rmSync(candidatePath, { force: true });
          return;
        }

        const downloadId = crypto.randomUUID().toLowerCase();
        const filename = info?.suggestedFilename || 'download.bin';
        this.onDownloadReady({
          id: downloadId,
          filePath: candidatePath,
          filename,
          bytes: stat.size,
          createdAt: Date.now(),
        });
        this.broadcastJson({
          type: 'vm:download',
          downloadId,
          filename,
          bytes: stat.size,
          url: info?.url || '',
        });
      },
    );

    this.cdp = await this.page.target().createCDPSession();
    await this.cdp.send('DOM.enable');
    await this.cdp.send('Page.enable');
    await this.cdp.send('Page.setInterceptFileChooserDialog', { enabled: true });

    this.cdp.on(
      'Page.fileChooserOpened',
      async (ev: { frameId?: string; mode?: 'selectSingle' | 'selectMultiple'; backendNodeId?: number }) => {
        if (this.closed || !this.cdp || typeof ev.backendNodeId !== 'number') return;

        let accept = '';
        try {
          const desc = (await this.cdp.send('DOM.describeNode', { backendNodeId: ev.backendNodeId })) as {
            node?: { attributes?: string[] };
          };
          const attrs = desc?.node?.attributes ?? [];
          for (let i = 0; i < attrs.length - 1; i += 2) {
            if (attrs[i].toLowerCase() === 'accept') {
              accept = attrs[i + 1] || '';
              break;
            }
          }
        } catch {
          accept = '';
        }

        // Keep chooser map bounded
        if (this.pendingChoosers.size >= 10) {
          const oldest = this.pendingChoosers.keys().next().value;
          if (oldest) this.pendingChoosers.delete(oldest);
        }

        const chooserId = crypto.randomUUID().toLowerCase();
        const multiple = ev.mode === 'selectMultiple';
        this.pendingChoosers.set(chooserId, {
          backendNodeId: ev.backendNodeId,
          multiple,
          accept,
          createdAt: Date.now(),
        });

        this.broadcastJson({
          type: 'vm:file-chooser',
          chooserId,
          multiple,
          accept,
        });
      },
    );

    this.cdp.on('Page.screencastFrame', (frame: { data: string; sessionId: number }) => {
      if (this.closed || !this.cdp) return;
      this.cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
      try {
        const jpegBuf = Buffer.from(frame.data, 'base64');
        this.broadcastBinary(encodeVmVideoFrame(jpegBuf));
      } catch {
        // ignore
      }
    });

    await this.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 74,
      maxWidth: VM_WIDTH,
      maxHeight: VM_HEIGHT,
      everyNthFrame: 1,
    });

    this.broadcastJson({
      type: 'vm:status',
      state: 'ready',
      message: 'Live Chromium VM ready',
      audioEnabled: this.audioEnabled,
      audioBackend: 'webaudio-bridge',
      executablePath: path.basename(executablePath),
      width: VM_WIDTH,
      height: VM_HEIGHT,
    });

    await this.navigate(safeUrl);
  }

  private async syncAudioStateToPage() {
    if (!this.page || this.closed) return;
    try {
      await this.page.evaluate(VM_AUDIO_CAPTURE_SCRIPT).catch(() => {});
      await this.page.evaluate(
        (enabled: boolean, volume: number) => {
          const w = window as unknown as {
            __ecoVmSetAudioState?: (e: boolean, v: number) => void;
          };
          w.__ecoVmSetAudioState?.(enabled, volume);
        },
        this.audioEnabled,
        this.audioVolume,
      );
      for (const frame of this.page.frames()) {
        if (frame === this.page.mainFrame()) continue;
        await frame.evaluate(VM_AUDIO_CAPTURE_SCRIPT).catch(() => {});
        await frame
          .evaluate(
            (enabled: boolean, volume: number) => {
              const w = window as unknown as {
                __ecoVmSetAudioState?: (e: boolean, v: number) => void;
              };
              w.__ecoVmSetAudioState?.(enabled, volume);
            },
            this.audioEnabled,
            this.audioVolume,
          )
          .catch(() => {});
      }
    } catch {
      // ignore closed/navigating frame
    }
  }

  async navigate(rawUrl: string) {
    if (!this.page || this.closed) return;
    const safeUrl = (await this.assertPublicUrl(rawUrl)).toString();
    this.loading = true;
    this.currentUrl = safeUrl;
    this.lastActivity = Date.now();
    this.broadcastJson({
      type: 'vm:status',
      state: 'navigating',
      message: `Loading ${safeUrl}…`,
      audioEnabled: this.audioEnabled,
      audioBackend: 'webaudio-bridge',
      width: VM_WIDTH,
      height: VM_HEIGHT,
    });

    try {
      await this.page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    } catch (err) {
      // Timeout or partial load still renders fine inside live Chromium
      const msg = err instanceof Error ? err.message : 'Navigation warning';
      if (!msg.toLowerCase().includes('timeout')) {
        this.broadcastJson({
          type: 'vm:status',
          state: 'error',
          message: msg,
          audioEnabled: this.audioEnabled,
          audioBackend: 'webaudio-bridge',
          width: VM_WIDTH,
          height: VM_HEIGHT,
        });
      }
    } finally {
      this.loading = false;
      this.broadcastJson({
        type: 'vm:status',
        state: 'ready',
        audioEnabled: this.audioEnabled,
        audioBackend: 'webaudio-bridge',
        width: VM_WIDTH,
        height: VM_HEIGHT,
      });
      await this.emitMeta();
      await this.syncAudioStateToPage();
    }
  }

  async handleCommand(cmd: VmClientCommand) {
    if (this.closed) return;
    this.lastActivity = Date.now();

    if (cmd.type === 'vm:ping') {
      this.broadcastJson({ type: 'vm:pong' });
      return;
    }

    if (cmd.type === 'vm:audio') {
      this.audioEnabled = cmd.enabled;
      if (typeof cmd.volume === 'number') {
        this.audioVolume = cmd.volume;
      }
      await this.syncAudioStateToPage();
      this.broadcastJson({
        type: 'vm:status',
        state: 'ready',
        audioEnabled: this.audioEnabled,
        audioBackend: 'webaudio-bridge',
        width: VM_WIDTH,
        height: VM_HEIGHT,
      });
      return;
    }

    if (cmd.type === 'vm:file-chooser-cancel') {
      this.pendingChoosers.delete(cmd.chooserId);
      return;
    }

    if (!this.page || !this.cdp) return;

    if (cmd.type === 'vm:navigate') {
      await this.navigate(cmd.url);
      return;
    }

    if (cmd.type === 'vm:back') {
      await this.page.goBack({ waitUntil: 'domcontentloaded', timeout: 10_000 }).catch(() => {});
      await this.emitMeta();
      return;
    }

    if (cmd.type === 'vm:forward') {
      await this.page.goForward({ waitUntil: 'domcontentloaded', timeout: 10_000 }).catch(() => {});
      await this.emitMeta();
      return;
    }

    if (cmd.type === 'vm:reload') {
      this.loading = true;
      await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
      this.loading = false;
      await this.emitMeta();
      await this.syncAudioStateToPage();
      return;
    }

    if (cmd.type === 'vm:paste') {
      await this.cdp.send('Input.insertText', { text: cmd.text }).catch(() => {});
      return;
    }

    if (cmd.type === 'vm:mouse') {
      if (cmd.action === 'move') {
        await this.cdp
          .send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: cmd.x,
            y: cmd.y,
          })
          .catch(() => {});
      } else if (cmd.action === 'down') {
        await this.cdp
          .send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x: cmd.x,
            y: cmd.y,
            button: cmd.button ?? 'left',
            clickCount: cmd.clickCount ?? 1,
          })
          .catch(() => {});
      } else if (cmd.action === 'up') {
        await this.cdp
          .send('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x: cmd.x,
            y: cmd.y,
            button: cmd.button ?? 'left',
            clickCount: cmd.clickCount ?? 1,
          })
          .catch(() => {});
      } else if (cmd.action === 'wheel') {
        await this.cdp
          .send('Input.dispatchMouseEvent', {
            type: 'mouseWheel',
            x: cmd.x,
            y: cmd.y,
            deltaX: cmd.deltaX ?? 0,
            deltaY: cmd.deltaY ?? 0,
          })
          .catch(() => {});
      }
      return;
    }

    if (cmd.type === 'vm:key') {
      const vk = VM_SPECIAL_KEY_CODES[cmd.key];
      const eventType =
        cmd.action === 'up'
          ? 'keyUp'
          : cmd.text && cmd.text.length === 1 && !cmd.modifiers
            ? 'keyDown'
            : 'rawKeyDown';

      await this.cdp
        .send('Input.dispatchKeyEvent', {
          type: eventType,
          key: cmd.key,
          code: cmd.code,
          modifiers: cmd.modifiers ?? 0,
          windowsVirtualKeyCode: vk,
          nativeVirtualKeyCode: vk,
          text: cmd.action === 'down' ? cmd.text : undefined,
        })
        .catch(() => {});

      if (cmd.action === 'down' && cmd.key === 'Enter') {
        await this.cdp
          .send('Input.dispatchKeyEvent', {
            type: 'char',
            text: '\r',
          })
          .catch(() => {});
      }
    }
  }

  async submitUploadedFiles(
    chooserId: string,
    files: Array<{ name: string; buffer: Buffer }>,
  ): Promise<string[]> {
    if (this.closed || !this.cdp) {
      throw new Error('VM session is closed.');
    }
    const chooser = this.pendingChoosers.get(chooserId);
    if (!chooser) {
      throw new Error('File chooser request expired or was not found.');
    }
    if (files.length === 0) {
      throw new Error('Please choose at least one file to import.');
    }
    if (files.length > MAX_UPLOAD_FILES) {
      throw new Error(`At most ${MAX_UPLOAD_FILES} files can be imported at once.`);
    }
    if (!chooser.multiple && files.length > 1) {
      throw new Error('This file input accepts only a single file.');
    }

    let totalBytes = 0;
    for (const f of files) {
      totalBytes += f.buffer.byteLength;
      if (totalBytes > MAX_UPLOAD_TOTAL_BYTES) {
        throw new Error('Imported files exceed the 20 MB upload cap.');
      }
    }

    fs.mkdirSync(this.uploadsDir, { recursive: true });
    const batchDir = path.resolve(this.uploadsDir, chooserId);
    if (!batchDir.startsWith(this.uploadsDir + path.sep)) {
      throw new Error('Invalid upload path.');
    }
    fs.mkdirSync(batchDir, { recursive: true });

    const writtenPaths: string[] = [];
    const filenames: string[] = [];
    for (let i = 0; i < files.length; i += 1) {
      const safeName = sanitizeVmFilename(files[i].name, `upload-${i + 1}.bin`);
      const targetPath = path.resolve(batchDir, safeName);
      if (!targetPath.startsWith(batchDir + path.sep)) {
        throw new Error('Invalid file path.');
      }
      fs.writeFileSync(targetPath, files[i].buffer);
      writtenPaths.push(targetPath);
      filenames.push(safeName);
    }

    this.pendingChoosers.delete(chooserId);
    await this.cdp.send('DOM.setFileInputFiles', {
      files: writtenPaths,
      backendNodeId: chooser.backendNodeId,
    });
    this.lastActivity = Date.now();
    this.broadcastJson({
      type: 'vm:file-uploaded',
      chooserId,
      filenames,
    });
    return filenames;
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    this.pendingChoosers.clear();
    this.pendingDownloads.clear();
    this.broadcastJson({
      type: 'vm:status',
      state: 'closed',
      audioEnabled: false,
      audioBackend: 'webaudio-bridge',
      width: VM_WIDTH,
      height: VM_HEIGHT,
    });
    for (const client of this.clients) {
      try {
        client.close();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    try {
      await this.cdp?.send('Page.stopScreencast').catch(() => {});
      await this.cdp?.detach().catch(() => {});
      await this.browserCdp?.detach().catch(() => {});
    } catch {
      // ignore
    }
    try {
      await this.browser?.close().catch(() => {});
    } catch {
      // ignore
    }
    // Remove upload staging files immediately; completed downloads remain valid until TTL expiry
    try {
      if (fs.existsSync(this.uploadsDir)) {
        fs.rmSync(this.uploadsDir, { recursive: true, force: true });
      }
    } catch {
      // ignore cleanup error
    }
    this.cdp = null;
    this.browserCdp = null;
    this.page = null;
    this.browser = null;
    this.onDestroy(this.id);
  }
}

export class VmSessionManager {
  private sessions = new Map<string, VmSession>();
  private downloads = new Map<string, VmDownloadRecord>();
  private cleanupTimer: NodeJS.Timeout;
  private readonly assertPublicUrl: AssertPublicUrlFn;

  constructor(assertPublicUrl: AssertPublicUrlFn) {
    this.assertPublicUrl = assertPublicUrl;
    this.cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const session of this.sessions.values()) {
        if (session.isIdleExpired(now)) {
          void session.close();
        }
      }
      this.pruneDownloads(now);
    }, 30_000);
    this.cleanupTimer.unref?.();
  }

  private registerDownload(record: VmDownloadRecord) {
    this.downloads.set(record.id, record);
    this.pruneDownloads(Date.now());
  }

  private pruneDownloads(now: number) {
    for (const [id, rec] of this.downloads.entries()) {
      if (now - rec.createdAt > DOWNLOAD_TTL_MS || this.downloads.size > MAX_STORED_DOWNLOADS) {
        this.downloads.delete(id);
        try {
          if (fs.existsSync(rec.filePath)) {
            fs.rmSync(rec.filePath, { force: true });
          }
        } catch {
          // ignore
        }
      }
    }
  }

  getDownloadRecord(downloadId: string): VmDownloadRecord | null {
    if (!isValidVmId(downloadId)) return null;
    const rec = this.downloads.get(downloadId);
    if (!rec) return null;
    const resolved = path.resolve(rec.filePath);
    if (!resolved.startsWith(VM_FILES_ROOT + path.sep) || !fs.existsSync(resolved)) {
      this.downloads.delete(downloadId);
      return null;
    }
    return rec;
  }

  async submitUploadedFiles(
    sessionId: string,
    chooserId: string,
    files: Array<{ name: string; buffer: Buffer }>,
  ): Promise<string[]> {
    if (!isValidVmId(sessionId) || !isValidVmId(chooserId)) {
      throw new Error('Invalid VM upload parameters.');
    }
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error('VM session is no longer active.');
    }
    return session.submitUploadedFiles(chooserId, files);
  }

  getStatus() {
    const exe = findChromiumExecutable();
    return {
      available: Boolean(exe),
      executable: exe ? path.basename(exe) : null,
      activeSessions: this.sessions.size,
      maxSessions: MAX_CONCURRENT_SESSIONS,
      audioBackend: 'webaudio-bridge',
    };
  }

  async attachWebSocket(ws: WebSocket, sessionId: string, initialUrl: string) {
    let session = this.sessions.get(sessionId);
    let isNew = false;

    if (!session) {
      if (this.sessions.size >= MAX_CONCURRENT_SESSIONS) {
        // Evict the oldest session so users can always open a new VM tab
        const oldestKey = this.sessions.keys().next().value;
        if (oldestKey) {
          await this.sessions.get(oldestKey)?.close();
        }
      }
      session = new VmSession(
        sessionId,
        this.assertPublicUrl,
        (rec) => this.registerDownload(rec),
        (id) => {
          this.sessions.delete(id);
        },
      );
      this.sessions.set(sessionId, session);
      isNew = true;
    }

    session.attachClient(ws);

    ws.on('message', async (data) => {
      try {
        const text = typeof data === 'string' ? data : data.toString('utf8');
        const parsed = JSON.parse(text) as unknown;
        const { sanitizeVmCommand } = await import('../src/utils/vmUtils.ts');
        const cmd = sanitizeVmCommand(parsed);
        if (cmd) {
          await session!.handleCommand(cmd);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'VM command error';
        if (ws.readyState === 1) {
          ws.send(
            JSON.stringify({
              type: 'vm:status',
              state: 'error',
              message: msg,
              audioEnabled: true,
              audioBackend: 'webaudio-bridge',
              width: VM_WIDTH,
              height: VM_HEIGHT,
            }),
          );
        }
      }
    });

    ws.on('close', () => {
      session?.detachClient(ws);
    });

    if (isNew) {
      try {
        await session.start(initialUrl);
      } catch {
        await session.close();
      }
    } else {
      void session.emitSnapshotTo(ws);
    }
  }

  async closeAll() {
    clearInterval(this.cleanupTimer);
    await Promise.all(Array.from(this.sessions.values()).map((s) => s.close()));
    this.downloads.clear();
    try {
      if (fs.existsSync(VM_FILES_ROOT)) {
        fs.rmSync(VM_FILES_ROOT, { recursive: true, force: true });
      }
    } catch {
      // ignore cleanup error
    }
  }
}
