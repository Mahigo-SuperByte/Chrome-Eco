import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Loader2,
  Maximize2,
  MonitorPlay,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  computePcm16Rms,
  mapCanvasPointToVm,
  parseVmBinaryFrame,
} from '../utils/vmUtils';

interface VmBrowserViewProps {
  tabId: string;
  initialUrl: string;
  fallbackReason?: string | null;
  onExitToProxy: () => void;
  onUpdateTabMeta: (tabId: string, title: string, url?: string) => void;
  onNotify?: (message: string) => void;
}

const VM_WIDTH = 1280;
const VM_HEIGHT = 720;

interface VmStatusMsg {
  type: 'vm:status';
  state: 'starting' | 'ready' | 'navigating' | 'error' | 'closed';
  message?: string;
  audioEnabled?: boolean;
  executablePath?: string;
}

interface VmMetaMsg {
  type: 'vm:meta';
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
}

function getModifiersBitmask(e: React.KeyboardEvent): number {
  let mask = 0;
  if (e.altKey) mask |= 1;
  if (e.ctrlKey) mask |= 2;
  if (e.metaKey) mask |= 4;
  if (e.shiftKey) mask |= 8;
  return mask;
}

function mapMouseButton(button: number): 'left' | 'right' | 'middle' {
  if (button === 2) return 'right';
  if (button === 1) return 'middle';
  return 'left';
}

export function VmBrowserView({
  tabId,
  initialUrl,
  fallbackReason,
  onExitToProxy,
  onUpdateTabMeta,
}: VmBrowserViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const sessionIdRef = useRef<string>(
    `vm-${tabId.replace(/[^a-z0-9]/gi, '').toLowerCase()}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 48),
  );

  // Audio playback graph refs (Web Audio API PCM jitter buffer)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const nextAudioTimeRef = useRef<number>(0);
  const lastMoveSentRef = useRef<number>(0);
  const latestUrlRef = useRef<string>(initialUrl);
  const lastClickRef = useRef<{ time: number; x: number; y: number; count: number }>({
    time: 0,
    x: 0,
    y: 0,
    count: 1,
  });

  const [vmState, setVmState] = useState<'connecting' | 'starting' | 'ready' | 'navigating' | 'error'>('connecting');
  const [statusMessage, setStatusMessage] = useState<string>('Connecting to Puppeteer Live VM…');
  const [currentUrl, setCurrentUrl] = useState<string>(initialUrl);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [audioLevel, setAudioLevel] = useState(0);
  const [reconnectTick, setReconnectTick] = useState(0);
  const [isCanvasFocused, setIsCanvasFocused] = useState(false);
  const audioDecayTimerRef = useRef<number | null>(null);
  const audioEnabledRef = useRef(audioEnabled);
  const volumeRef = useRef(volume);
  audioEnabledRef.current = audioEnabled;
  volumeRef.current = volume;

  const ensureAudioContext = useCallback(() => {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;

    if (!audioCtxRef.current) {
      const ctx = new Ctx();
      const gain = ctx.createGain();
      gain.gain.value = audioEnabledRef.current ? volumeRef.current : 0;
      gain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
      nextAudioTimeRef.current = ctx.currentTime;
    }

    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => setAudioUnlocked(true))
        .catch(() => {});
    } else if (ctx.state === 'running') {
      setAudioUnlocked(true);
    }
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = audioEnabledRef.current ? volumeRef.current : 0;
    }
    return ctx;
  }, []);

  const playPcmChunk = useCallback(
    (payload: Uint8Array, sampleRate: number) => {
      if (!audioEnabledRef.current || payload.byteLength < 2) return;
      const evenLen = payload.byteLength - (payload.byteLength % 2);
      if (evenLen <= 0) return;

      const copy = payload.slice(0, evenLen);
      const pcm16 = new Int16Array(copy.buffer, copy.byteOffset, evenLen / 2);
      const rms = computePcm16Rms(pcm16);
      setAudioLevel(rms);
      if (audioDecayTimerRef.current) {
        window.clearTimeout(audioDecayTimerRef.current);
      }
      audioDecayTimerRef.current = window.setTimeout(() => setAudioLevel(0), 220);

      const ctx = audioCtxRef.current;
      const gain = gainNodeRef.current;
      if (!ctx || !gain || ctx.state !== 'running') return;

      const floatData = new Float32Array(pcm16.length);
      for (let i = 0; i < pcm16.length; i += 1) {
        floatData[i] = pcm16[i] / 32768;
      }

      const audioBuffer = ctx.createBuffer(1, floatData.length, sampleRate);
      audioBuffer.copyToChannel(floatData, 0);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(gain);

      const now = ctx.currentTime;
      if (nextAudioTimeRef.current < now || nextAudioTimeRef.current - now > 0.6) {
        nextAudioTimeRef.current = now + 0.04;
      }
      source.start(nextAudioTimeRef.current);
      nextAudioTimeRef.current += audioBuffer.duration;
    },
    [],
  );

  const sendCommand = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  // Connect WebSocket to Puppeteer Live VM server
  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const wsUrl = `${proto}://${window.location.host}/api/vm/ws?sessionId=${encodeURIComponent(
      sessionIdRef.current,
    )}&url=${encodeURIComponent(latestUrlRef.current)}`;

    setVmState('connecting');
    setStatusMessage('Booting Puppeteer Live VM with audio stream…');

    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    let decodingBusy = false;
    let pendingVideoBytes: Uint8Array | null = null;

    const drawLatestFrame = () => {
      if (decodingBusy || !pendingVideoBytes) return;
      const bytes = pendingVideoBytes;
      pendingVideoBytes = null;
      decodingBusy = true;

      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: 'image/jpeg',
      });

      createImageBitmap(blob)
        .then((bitmap) => {
          const canvas = canvasRef.current;
          if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(bitmap, 0, 0, VM_WIDTH, VM_HEIGHT);
            }
          }
          bitmap.close();
          setHasFrame(true);
        })
        .catch(() => {
          // ignore malformed frame
        })
        .finally(() => {
          decodingBusy = false;
          if (pendingVideoBytes) {
            drawLatestFrame();
          }
        });
    };

    ws.onopen = () => {
      sendCommand({ type: 'vm:audio', enabled: audioEnabledRef.current, volume: volumeRef.current });
    };

    ws.onmessage = (event) => {
      if (typeof event.data === 'string') {
        try {
          const msg = JSON.parse(event.data) as VmStatusMsg | VmMetaMsg;
          if (msg.type === 'vm:status') {
            if (msg.state === 'closed') {
              setVmState('error');
              setStatusMessage('VM session closed. Click Reload VM to restart.');
            } else {
              setVmState(msg.state);
              if (msg.message) setStatusMessage(msg.message);
            }
          } else if (msg.type === 'vm:meta') {
            setCurrentUrl(msg.url);
            latestUrlRef.current = msg.url;
            setCanGoBack(msg.canGoBack);
            setCanGoForward(msg.canGoForward);
            onUpdateTabMeta(tabId, msg.title || msg.url, msg.url);
          }
        } catch {
          // ignore malformed JSON
        }
        return;
      }

      if (event.data instanceof ArrayBuffer) {
        const frame = parseVmBinaryFrame(event.data);
        if (!frame) return;
        if (frame.kind === 'video') {
          pendingVideoBytes = frame.payload;
          drawLatestFrame();
        } else if (frame.kind === 'audio') {
          playPcmChunk(frame.payload, frame.sampleRate ?? 24000);
        }
      }
    };

    ws.onerror = () => {
      setVmState('error');
      setStatusMessage('Lost connection to Puppeteer Live VM server.');
    };

    ws.onclose = () => {
      setVmState((prev) => (prev === 'error' ? prev : 'error'));
      setStatusMessage((prev) =>
        prev.includes('No Chromium') ? prev : 'VM connection closed. Click Retry to reconnect.',
      );
    };

    const pingTimer = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'vm:ping' }));
      }
    }, 20_000);

    return () => {
      window.clearInterval(pingTimer);
      if (audioDecayTimerRef.current) {
        window.clearTimeout(audioDecayTimerRef.current);
      }
      ws.close();
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
    };
    // Reconnect only when explicitly retried or tab changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, reconnectTick]);

  // Navigate existing live VM when user changes tab URL via omnibox
  useEffect(() => {
    if (initialUrl && initialUrl !== latestUrlRef.current) {
      latestUrlRef.current = initialUrl;
      setCurrentUrl(initialUrl);
      sendCommand({ type: 'vm:navigate', url: initialUrl });
    }
  }, [initialUrl, sendCommand]);

  // Clean up Web Audio context on unmount
  useEffect(() => {
    return () => {
      audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
      gainNodeRef.current = null;
    };
  }, []);

  const toggleSound = () => {
    const next = !audioEnabled;
    setAudioEnabled(next);
    if (next) {
      ensureAudioContext();
    } else if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = 0;
      setAudioLevel(0);
    }
    sendCommand({ type: 'vm:audio', enabled: next, volume });
  };

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    if (clamped > 0 && !audioEnabled) {
      setAudioEnabled(true);
      ensureAudioContext();
    }
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = clamped;
    }
    sendCommand({ type: 'vm:audio', enabled: clamped > 0, volume: clamped });
  };

  const getCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    return mapCanvasPointToVm(clientX, clientY, canvas.getBoundingClientRect(), VM_WIDTH, VM_HEIGHT);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const now = performance.now();
    if (now - lastMoveSentRef.current < 28) return;
    lastMoveSentRef.current = now;
    const { x, y } = getCoords(e.clientX, e.clientY);
    sendCommand({ type: 'vm:mouse', action: 'move', x, y });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    canvasRef.current?.focus();
    ensureAudioContext();
    const { x, y } = getCoords(e.clientX, e.clientY);
    const now = performance.now();
    const prev = lastClickRef.current;
    const sameSpot = Math.hypot(x - prev.x, y - prev.y) < 12;
    const clickCount = now - prev.time < 420 && sameSpot ? Math.min(3, prev.count + 1) : 1;
    lastClickRef.current = { time: now, x, y, count: clickCount };

    sendCommand({
      type: 'vm:mouse',
      action: 'down',
      x,
      y,
      button: mapMouseButton(e.button),
      clickCount,
    });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const { x, y } = getCoords(e.clientX, e.clientY);
    sendCommand({
      type: 'vm:mouse',
      action: 'up',
      x,
      y,
      button: mapMouseButton(e.button),
      clickCount: lastClickRef.current.count,
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const { x, y } = getCoords(e.clientX, e.clientY);
    sendCommand({
      type: 'vm:mouse',
      action: 'wheel',
      x,
      y,
      deltaX: e.deltaX,
      deltaY: e.deltaY,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    ensureAudioContext();
    // Allow browser-level paste shortcut to trigger onPaste handler cleanly
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const isChar = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    sendCommand({
      type: 'vm:key',
      action: 'down',
      key: e.key,
      code: e.code,
      text: isChar ? e.key : undefined,
      modifiers: getModifiersBitmask(e),
    });
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;
    e.preventDefault();
    e.stopPropagation();
    sendCommand({
      type: 'vm:key',
      action: 'up',
      key: e.key,
      code: e.code,
      modifiers: getModifiersBitmask(e),
    });
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLCanvasElement>) => {
    const text = e.clipboardData?.getData('text');
    if (text) {
      e.preventDefault();
      sendCommand({ type: 'vm:paste', text });
    }
  };

  const handleFullscreen = () => {
    containerRef.current?.requestFullscreen?.().catch(() => {});
  };

  const reasonLabel =
    fallbackReason === 'spa'
      ? 'Auto-emulated (interactive web app)'
      : fallbackReason === 'firewall' || fallbackReason === 'ratelimit'
        ? 'Auto-emulated (site blocked proxy)'
        : fallbackReason === 'youtube'
          ? 'Live VM with Sound'
          : 'Live VM Emulation';

  return (
    <div ref={containerRef} className="h-full flex flex-col min-h-0 bg-[#101411] text-white">
      {/* Compact VM Control Bar */}
      <div
        className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3.5 py-1.5 border-b text-[12px]"
        style={{ backgroundColor: '#161d17', borderColor: 'rgba(255,255,255,0.1)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <MonitorPlay className="w-3.5 h-3.5 shrink-0 text-[#52c469]" aria-hidden="true" />
          <span className="font-semibold whitespace-nowrap text-white">Puppeteer Live VM</span>
          <span className="text-white/35" aria-hidden="true">·</span>
          <span className="text-white/70 truncate max-w-[260px]">{reasonLabel}</span>

          <div className="hidden md:flex items-center gap-1 ml-2 pl-2 border-l border-white/10">
            <button
              type="button"
              disabled={!canGoBack}
              onClick={() => sendCommand({ type: 'vm:back' })}
              aria-label="VM back"
              className="p-1 rounded hover:bg-white/10 disabled:opacity-35"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              onClick={() => sendCommand({ type: 'vm:forward' })}
              aria-label="VM forward"
              className="p-1 rounded hover:bg-white/10 disabled:opacity-35"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => sendCommand({ type: 'vm:reload' })}
              aria-label="VM reload"
              className="p-1 rounded hover:bg-white/10"
            >
              <RotateCw className={`w-3.5 h-3.5 ${vmState === 'navigating' ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Live Sound Bridge Controls + Actions */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center gap-2 px-2 py-0.5 rounded-md bg-white/5 border border-white/10">
            <button
              type="button"
              onClick={toggleSound}
              aria-label={audioEnabled ? 'Mute VM sound' : 'Unmute VM sound'}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-white hover:text-[#7ee08f] whitespace-nowrap"
            >
              {audioEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-[#52c469]" aria-hidden="true" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-white/50" aria-hidden="true" />
              )}
              <span>{audioEnabled ? (audioUnlocked ? 'Sound On' : 'Click to Hear') : 'Muted'}</span>
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audioEnabled ? volume : 0}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="VM volume"
              className="w-16 h-1 accent-[#52c469] cursor-pointer"
            />
            <div
              className="w-8 h-1.5 rounded-full bg-white/15 overflow-hidden"
              title="Live VM audio output level"
            >
              <div
                className="h-full bg-[#52c469] transition-all duration-75"
                style={{ width: `${Math.min(100, Math.round(audioLevel * 280))}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleFullscreen}
            className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-white/75 hover:text-white whitespace-nowrap"
          >
            <Maximize2 className="w-3 h-3" aria-hidden="true" />
            Fullscreen
          </button>

          <button
            type="button"
            onClick={onExitToProxy}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-white/15 text-[11px] font-medium text-white/85 hover:bg-white/10 whitespace-nowrap"
          >
            Use Proxy
          </button>

          <a
            href={currentUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7ee08f] hover:underline whitespace-nowrap"
          >
            Open
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Live VM Canvas Viewport */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center bg-[#0b0f0c] overflow-hidden select-none">
        <canvas
          ref={canvasRef}
          width={VM_WIDTH}
          height={VM_HEIGHT}
          tabIndex={0}
          aria-label="Interactive Puppeteer Live VM browser screen"
          onFocus={() => setIsCanvasFocused(true)}
          onBlur={() => setIsCanvasFocused(false)}
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onWheel={handleWheel}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onPaste={handlePaste}
          onContextMenu={(e) => e.preventDefault()}
          className={`max-w-full max-h-full w-auto h-full object-contain outline-none cursor-default ${
            isCanvasFocused ? 'ring-1 ring-[#52c469]/60' : ''
          }`}
        />

        {/* Startup / Connecting overlay */}
        {!hasFrame && vmState !== 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0f1410]/95 p-6 text-center">
            <Loader2 className="w-7 h-7 animate-spin text-[#52c469]" aria-hidden="true" />
            <div className="text-sm font-semibold text-white">{statusMessage}</div>
            <div className="text-xs text-white/55 font-mono truncate max-w-md">{currentUrl}</div>
          </div>
        )}

        {/* Error / Reconnect overlay */}
        {vmState === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0f1410]/95 p-6 text-center">
            <AlertTriangle className="w-7 h-7 text-amber-400" aria-hidden="true" />
            <div className="text-sm font-semibold text-white max-w-md">{statusMessage}</div>
            <div className="flex items-center gap-2.5 mt-1">
              <button
                type="button"
                onClick={() => setReconnectTick((t) => t + 1)}
                className="px-4 py-1.5 rounded-lg bg-[#2d8a42] text-white text-xs font-semibold hover:bg-[#349c4b]"
              >
                Retry Live VM
              </button>
              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-1.5 rounded-lg border border-white/20 text-white text-xs font-semibold hover:bg-white/10"
              >
                Open directly
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
