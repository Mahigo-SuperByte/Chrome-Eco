import { extractSafeHostname } from './searchUtils.ts';

export const VM_FRAME_VIDEO = 0x01;
export const VM_FRAME_AUDIO = 0x02;

export const VM_AUTO_FALLBACK_DOMAINS = [
  'demoqa.com',
  'google.com',
  'accounts.google.com',
  'maps.google.com',
  'youtube.com',
  'youtu.be',
  'music.youtube.com',
  'reddit.com',
  'old.reddit.com',
  'x.com',
  'twitter.com',
  'github.com',
  'linkedin.com',
  'instagram.com',
  'facebook.com',
  'tiktok.com',
  'discord.com',
  'twitch.tv',
  'open.spotify.com',
  'spotify.com',
  'figma.com',
  'notion.so',
  'canva.com',
  'netflix.com',
  'ecosia.org',
  'bing.com',
];

/**
 * Returns true when a URL belongs to an interactive SPA, bot-protected, media, or complex web app
 * that breaks inside an opaque-origin proxy iframe and should emulate in the Puppeteer Live VM.
 */
export function shouldAutoFallbackToVm(rawUrl: string): boolean {
  const host = extractSafeHostname(rawUrl).toLowerCase();
  if (!host) return false;

  // Preserve specialized Scratch / TurboWarp WebGL embed handler
  if (host === 'scratch.mit.edu' || host === 'turbowarp.org') {
    return false;
  }

  return VM_AUTO_FALLBACK_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

/**
 * Detects client-side SPA shells or JS-blocked challenge pages that fail inside a proxy iframe.
 */
export function isSpaShellHtml(rawHtml: string): boolean {
  if (!rawHtml) return false;
  const hasEmptyRoot =
    /<div\s+id=(?:"|')(?:root|app|__next|___gatsby)(?:"|')[^>]*>\s*<\/div>/i.test(rawHtml);
  const hasModuleEntry = /<script\b[^>]*type=(?:"|')module(?:"|')[^>]*>/i.test(rawHtml);
  const strippedText = rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (hasEmptyRoot && (hasModuleEntry || strippedText.length < 220)) {
    return true;
  }

  if (
    strippedText.length < 400 &&
    /enable javascript|turn javascript on|javascript is required|checking if the site connection is secure|just a moment\.\.\./i.test(
      strippedText,
    )
  ) {
    return true;
  }

  return false;
}

export function isValidVmId(id: string): boolean {
  return /^[a-z0-9-]{6,64}$/i.test(id.trim());
}

export function makeStableVmSessionId(tabId: string): string {
  const cleaned = tabId.replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'default';
  const base = cleaned.startsWith('vm-') ? cleaned : `vm-${cleaned}`;
  return base.slice(0, 64).padEnd(8, '0');
}

export function sanitizeVmFilename(rawName: string, fallback: string = 'download.bin'): string {
  const base = rawName.split(/[\\/]/).pop()?.trim() ?? '';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._ -]+/g, '_')
    .replace(/^\.+/, '')
    .replace(/\s+/g, '_')
    .slice(0, 120);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  return cleaned;
}

/**
 * Encodes a signed 16-bit PCM audio chunk into a compact binary WebSocket frame:
 * [0] = 0x02 (audio marker), [1..4] = uint32LE sampleRate, [5] = uint8 channels, [6..] = PCM16LE.
 */
export function encodeVmAudioFrame(
  sampleRate: number,
  channels: number,
  pcm16Bytes: Uint8Array,
): Uint8Array {
  const out = new Uint8Array(6 + pcm16Bytes.byteLength);
  out[0] = VM_FRAME_AUDIO;
  const view = new DataView(out.buffer);
  view.setUint32(1, Math.max(8000, Math.min(96000, Math.round(sampleRate))), true);
  out[5] = Math.max(1, Math.min(2, Math.round(channels)));
  out.set(pcm16Bytes, 6);
  return out;
}

/**
 * Encodes a JPEG screencast frame into a compact binary WebSocket frame:
 * [0] = 0x01 (video marker), [1..] = JPEG bytes.
 */
export function encodeVmVideoFrame(jpegBytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(1 + jpegBytes.byteLength);
  out[0] = VM_FRAME_VIDEO;
  out.set(jpegBytes, 1);
  return out;
}

export interface ParsedVmBinaryFrame {
  kind: 'video' | 'audio';
  payload: Uint8Array;
  sampleRate?: number;
  channels?: number;
}

export function parseVmBinaryFrame(buffer: ArrayBuffer | Uint8Array): ParsedVmBinaryFrame | null {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 2) return null;

  const kindByte = bytes[0];
  if (kindByte === VM_FRAME_VIDEO) {
    return { kind: 'video', payload: bytes.subarray(1) };
  }
  if (kindByte === VM_FRAME_AUDIO && bytes.byteLength >= 8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const sampleRate = view.getUint32(1, true);
    const channels = bytes[5] || 1;
    return {
      kind: 'audio',
      sampleRate,
      channels,
      payload: bytes.subarray(6),
    };
  }
  return null;
}

/**
 * Computes normalized RMS audio amplitude (0..1) from signed 16-bit PCM samples.
 */
export function computePcm16Rms(pcm16: Int16Array): number {
  if (pcm16.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < pcm16.length; i += 1) {
    const s = pcm16[i] / 32768;
    sumSq += s * s;
  }
  return Math.min(1, Math.sqrt(sumSq / pcm16.length));
}

export function mapCanvasPointToVm(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  vmWidth: number = 1280,
  vmHeight: number = 720,
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: 0, y: 0 };
  }
  const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const relY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  return {
    x: Math.round(relX * vmWidth),
    y: Math.round(relY * vmHeight),
  };
}

export type VmClientCommand =
  | { type: 'vm:navigate'; url: string }
  | { type: 'vm:back' }
  | { type: 'vm:forward' }
  | { type: 'vm:reload' }
  | { type: 'vm:mouse'; action: 'move' | 'down' | 'up' | 'wheel'; x: number; y: number; button?: 'left' | 'right' | 'middle'; clickCount?: number; deltaX?: number; deltaY?: number }
  | { type: 'vm:key'; action: 'down' | 'up'; key: string; code?: string; text?: string; modifiers?: number }
  | { type: 'vm:paste'; text: string }
  | { type: 'vm:audio'; enabled: boolean; volume?: number }
  | { type: 'vm:file-chooser-cancel'; chooserId: string }
  | { type: 'vm:ping' };

export function sanitizeVmCommand(raw: unknown): VmClientCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === 'string' ? obj.type : '';

  if (type === 'vm:ping') return { type: 'vm:ping' };
  if (type === 'vm:back') return { type: 'vm:back' };
  if (type === 'vm:forward') return { type: 'vm:forward' };
  if (type === 'vm:reload') return { type: 'vm:reload' };

  if (type === 'vm:file-chooser-cancel' && typeof obj.chooserId === 'string' && isValidVmId(obj.chooserId)) {
    return { type: 'vm:file-chooser-cancel', chooserId: obj.chooserId.trim() };
  }

  if (type === 'vm:navigate' && typeof obj.url === 'string' && obj.url.trim().length <= 2048) {
    return { type: 'vm:navigate', url: obj.url.trim() };
  }

  if (type === 'vm:paste' && typeof obj.text === 'string') {
    return { type: 'vm:paste', text: obj.text.slice(0, 8192) };
  }

  if (type === 'vm:audio' && typeof obj.enabled === 'boolean') {
    const vol =
      typeof obj.volume === 'number' && Number.isFinite(obj.volume)
        ? Math.max(0, Math.min(1, obj.volume))
        : undefined;
    return { type: 'vm:audio', enabled: obj.enabled, volume: vol };
  }

  if (type === 'vm:mouse') {
    const action = obj.action;
    if (action !== 'move' && action !== 'down' && action !== 'up' && action !== 'wheel') {
      return null;
    }
    const x = typeof obj.x === 'number' && Number.isFinite(obj.x) ? Math.max(0, Math.min(2560, Math.round(obj.x))) : 0;
    const y = typeof obj.y === 'number' && Number.isFinite(obj.y) ? Math.max(0, Math.min(1440, Math.round(obj.y))) : 0;
    const button =
      obj.button === 'right' || obj.button === 'middle' || obj.button === 'left'
        ? obj.button
        : 'left';
    const clickCount =
      typeof obj.clickCount === 'number' && Number.isFinite(obj.clickCount)
        ? Math.max(1, Math.min(3, Math.round(obj.clickCount)))
        : 1;
    const deltaX =
      typeof obj.deltaX === 'number' && Number.isFinite(obj.deltaX)
        ? Math.max(-1200, Math.min(1200, obj.deltaX))
        : 0;
    const deltaY =
      typeof obj.deltaY === 'number' && Number.isFinite(obj.deltaY)
        ? Math.max(-1200, Math.min(1200, obj.deltaY))
        : 0;
    return { type: 'vm:mouse', action, x, y, button, clickCount, deltaX, deltaY };
  }

  if (type === 'vm:key') {
    const action = obj.action;
    if (action !== 'down' && action !== 'up') return null;
    if (typeof obj.key !== 'string' || !obj.key || obj.key.length > 32) return null;
    const code = typeof obj.code === 'string' && obj.code.length <= 32 ? obj.code : undefined;
    const text = typeof obj.text === 'string' && obj.text.length <= 4 ? obj.text : undefined;
    const modifiers =
      typeof obj.modifiers === 'number' && Number.isFinite(obj.modifiers)
        ? Math.max(0, Math.min(15, Math.round(obj.modifiers)))
        : 0;
    return { type: 'vm:key', action, key: obj.key, code, text, modifiers };
  }

  return null;
}

export const VM_SPECIAL_KEY_CODES: Record<string, number> = {
  Backspace: 8,
  Tab: 9,
  Enter: 13,
  Shift: 16,
  Control: 17,
  Alt: 18,
  Escape: 27,
  ' ': 32,
  PageUp: 33,
  PageDown: 34,
  End: 35,
  Home: 36,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Insert: 45,
  Delete: 46,
  Meta: 91,
};
