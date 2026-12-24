import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Download,
  ExternalLink,
  Gamepad2,
  Leaf,
  Loader2,
  Maximize2,
  MonitorPlay,
  RotateCw,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import { ECO_STORES } from '../data/ecoData';
import type { BrowserSettings, BrowserTab, EcoImpactState, EcoStore } from '../types';
import { extractDomain, formatCarbon, formatCurrency } from '../utils/ecoEngine';
import {
  parseGoogleSearchUrl,
  parseScratchOrTurboWarpUrl,
  parseYouTubeUrl,
  shouldUseDirectEmbed,
} from '../utils/mediaUtils';
import { formatBytes, type MirrorSnapshotMeta } from '../utils/mirrorUtils';
import { makeProxyAssetUrl } from '../utils/proxyUtils';
import { shouldAutoFallbackToVm } from '../utils/vmUtils';
import { ScratchHubView } from './ScratchHubView';
import { SearchView } from './SearchView';
import { VmBrowserView } from './VmBrowserView';
import { YouTubeLiveView } from './YouTubeLiveView';

interface WebPageViewProps {
  tab: BrowserTab;
  impact: EcoImpactState;
  settings: BrowserSettings;
  reloadNonce: number;
  initialMirror?: MirrorSnapshotMeta | null;
  onSetActiveMirror?: (tabId: string, mirror: MirrorSnapshotMeta | null) => void;
  onOpenMirrorsLibrary?: () => void;
  onNotify?: (message: string) => void;
  onNavigateInTab: (url: string, title?: string) => void;
  onOpenNewTab: (url: string, title?: string) => void;
  onNewSearch: (query: string) => void;
  onUpdateTabMeta: (tabId: string, title: string, adsBlockedFromPage: number) => void;
  onLogPurchase: (store: EcoStore, amountUsd: number) => void;
}

const IFRAME_FEATURE_POLICY =
  'autoplay; fullscreen; gamepad; xr-spatial-tracking; pointer-lock; accelerometer; gyroscope; clipboard-read; clipboard-write; web-share';

export function WebPageView({
  tab,
  impact,
  settings,
  reloadNonce,
  initialMirror = null,
  onSetActiveMirror,
  onOpenMirrorsLibrary,
  onNotify,
  onNavigateInTab,
  onOpenNewTab,
  onNewSearch,
  onUpdateTabMeta,
  onLogPurchase,
}: WebPageViewProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [localReload, setLocalReload] = useState(0);
  const [modeOverride, setModeOverride] = useState<'auto' | 'direct' | 'proxy' | 'vm'>('auto');
  const [vmFallbackReason, setVmFallbackReason] = useState<string | null>(null);
  const [isMirroring, setIsMirroring] = useState(false);
  const [mirrorError, setMirrorError] = useState<string | null>(null);
  const reportedAdsRef = useRef<Set<string>>(new Set());

  const activeMirror =
    initialMirror &&
    (initialMirror.finalUrl === tab.url || initialMirror.url === tab.url)
      ? initialMirror
      : null;

  const domain = extractDomain(tab.url);
  const matchingStore = ECO_STORES.find(
    (s) => domain.includes(s.domain.replace('www.', '')) || s.domain.includes(domain),
  );

  const youtubeTarget = parseYouTubeUrl(tab.url);
  const googleSearchTarget = parseGoogleSearchUrl(tab.url);
  const scratchTarget = parseScratchOrTurboWarpUrl(tab.url);

  const autoVm =
    !activeMirror &&
    scratchTarget?.kind !== 'hub' &&
    scratchTarget?.kind !== 'embed' &&
    shouldAutoFallbackToVm(tab.url);

  const isVmMode =
    !activeMirror &&
    (modeOverride === 'vm' || (modeOverride === 'auto' && autoVm));

  const autoDirect = shouldUseDirectEmbed(tab.url);
  const isDirectMode =
    modeOverride === 'direct' || (modeOverride === 'auto' && autoDirect);

  const iframeSrc = activeMirror
    ? `/api/mirrors/${encodeURIComponent(activeMirror.id)}`
    : scratchTarget?.kind === 'embed'
      ? scratchTarget.embedUrl
      : isDirectMode
        ? tab.url
        : makeProxyAssetUrl(tab.url, '/api/proxy');

  useEffect(() => {
    setModeOverride('auto');
    setVmFallbackReason(null);
    setMirrorError(null);
  }, [tab.url]);

  useEffect(() => {
    setIsLoading(true);
  }, [iframeSrc, reloadNonce, localReload]);

  useEffect(() => {
    if (googleSearchTarget) {
      onUpdateTabMeta(tab.id, `${googleSearchTarget.query} — Search`, 0);
    } else if (scratchTarget?.kind === 'hub') {
      onUpdateTabMeta(tab.id, 'Scratch & TurboWarp Hub', 0);
    } else if (scratchTarget?.kind === 'embed') {
      onUpdateTabMeta(tab.id, `TurboWarp #${scratchTarget.projectId}`, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleSearchTarget?.query, scratchTarget?.kind, scratchTarget?.kind === 'embed' ? scratchTarget.projectId : '', tab.id]);

  useEffect(() => {
    if (!activeMirror && (isVmMode || scratchTarget?.kind === 'hub' || isDirectMode)) {
      return;
    }

    const handleMessage = (event: MessageEvent) => {
      // Only accept bridge events coming directly from this tab's iframe
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      const payload = event.data as
        | { type?: 'eco-page-meta'; title?: string; url?: string; adsBlocked?: number }
        | { type?: 'eco-mirror-meta'; title?: string; url?: string; capturedAt?: string }
        | { type?: 'eco-vm-fallback'; reason?: string; url?: string }
        | { type?: 'eco-navigate'; url?: string; newTab?: boolean }
        | null;

      if (!payload || typeof payload !== 'object') return;

      if (payload.type === 'eco-vm-fallback') {
        setModeOverride((prev) => {
          if (prev === 'auto') {
            setVmFallbackReason(payload.reason || 'spa');
            onNotify?.('Switched to Puppeteer Live VM for full compatibility and sound.');
            return 'vm';
          }
          return prev;
        });
        return;
      }

      if (payload.type === 'eco-mirror-meta') {
        const cleanTitle =
          typeof payload.title === 'string' && payload.title.trim()
            ? `${payload.title.trim()} (Mirror)`
            : tab.title;
        onUpdateTabMeta(tab.id, cleanTitle, 0);
        return;
      }

      if (payload.type === 'eco-page-meta') {
        const key = `${tab.id}::${payload.url ?? tab.url}`;
        const ads =
          typeof payload.adsBlocked === 'number' && !reportedAdsRef.current.has(key)
            ? payload.adsBlocked
            : 0;
        if (ads > 0) {
          reportedAdsRef.current.add(key);
        }
        const cleanTitle =
          typeof payload.title === 'string' && payload.title.trim()
            ? payload.title.trim()
            : tab.title;
        onUpdateTabMeta(tab.id, cleanTitle, ads);
      } else if (payload.type === 'eco-navigate' && typeof payload.url === 'string') {
        if (payload.url.startsWith('http://') || payload.url.startsWith('https://')) {
          if (payload.newTab) {
            onOpenNewTab(payload.url);
          } else {
            onNavigateInTab(payload.url);
          }
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [
    youtubeTarget,
    googleSearchTarget,
    scratchTarget,
    isDirectMode,
    tab.id,
    tab.title,
    tab.url,
    onNavigateInTab,
    onOpenNewTab,
    onUpdateTabMeta,
  ]);

  const handleMirrorCurrentPage = async () => {
    if (isMirroring) return;
    setIsMirroring(true);
    setMirrorError(null);
    try {
      const res = await fetch('/api/mirror', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: tab.url }),
      });
      const data = (await res.json()) as MirrorSnapshotMeta & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not mirror this website.');
      }
      onSetActiveMirror?.(tab.id, data);
      onUpdateTabMeta(tab.id, `${data.title} (Mirror)`, data.adsBlocked);
      onNotify?.(`Mirrored ${data.domain} — ${data.assetsMirrored} assets saved offline`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to create website mirror.';
      setMirrorError(message);
      onNotify?.(message);
    } finally {
      setIsMirroring(false);
    }
  };

  const handleFullscreen = () => {
    const el = iframeRef.current;
    if (!el) return;
    if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  // Live Puppeteer VM Browser Mode (auto-fallback for SPAs/firewalls/demoqa/google or user-selected for YouTube & sound)
  if (isVmMode) {
    return (
      <VmBrowserView
        key={tab.id}
        tabId={tab.id}
        initialUrl={tab.url}
        fallbackReason={vmFallbackReason || (youtubeTarget ? 'youtube' : autoVm ? 'spa' : null)}
        onExitToProxy={() => {
          setVmFallbackReason(null);
          setModeOverride('proxy');
        }}
        onUpdateTabMeta={(id, title) => onUpdateTabMeta(id, title, 0)}
        onNotify={onNotify}
      />
    );
  }

  // Dedicated Scratch & TurboWarp Hub (when visiting scratch.mit.edu homepage or bare turbowarp.org)
  if (scratchTarget?.kind === 'hub') {
    return (
      <ScratchHubView
        initialUrl={tab.url}
        onLaunchProject={(projectId, title) =>
          onNavigateInTab(`https://turbowarp.org/${projectId}/embed`, title || `TurboWarp #${projectId}`)
        }
      />
    );
  }

  // Dedicated TurboWarp official /embed WebGL player (prevents "Invalid TurboWarp Embed :(")
  if (scratchTarget?.kind === 'embed') {
    return (
      <div className="h-full flex flex-col min-h-0">
        <div
          className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 border-b text-[12px]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Gamepad2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <span className="font-semibold" style={{ color: 'var(--ink)' }}>
              TurboWarp WebGL Embed
            </span>
            <span aria-hidden="true" style={{ color: 'var(--ink-muted)' }}>·</span>
            <span className="font-mono truncate" style={{ color: 'var(--ink-secondary)' }}>
              turbowarp.org/{scratchTarget.projectId}/embed
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateInTab('https://scratch.mit.edu/', 'Scratch & TurboWarp Hub')}
              className="font-medium hover:underline whitespace-nowrap"
              style={{ color: 'var(--ink-secondary)' }}
            >
              Browse projects
            </button>
            <button
              type="button"
              onClick={handleFullscreen}
              className="inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap"
              style={{ color: 'var(--ink-secondary)' }}
            >
              <Maximize2 className="w-3 h-3" aria-hidden="true" />
              Fullscreen
            </button>
            <a
              href={`https://scratch.mit.edu/projects/${scratchTarget.projectId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap"
              style={{ color: 'var(--accent-ink)' }}
            >
              Scratch page
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </div>
        </div>
        <div className="relative flex-1 min-h-0 bg-[#111]">
          <iframe
            key={`${tab.id}-${scratchTarget.embedUrl}-${reloadNonce}-${localReload}`}
            ref={iframeRef}
            src={scratchTarget.embedUrl}
            title={tab.title || `TurboWarp Project ${scratchTarget.projectId}`}
            allow={IFRAME_FEATURE_POLICY}
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => setIsLoading(false)}
            className="w-full h-full border-0 block"
          />
        </div>
      </div>
    );
  }

  // Live YouTube experience (browse, search, and play real YouTube videos)
  if (youtubeTarget) {
    return (
      <div className="h-full flex flex-col min-h-0">
        <div
          className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 border-b text-[12px]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <span className="font-mono truncate" style={{ color: 'var(--ink-secondary)' }}>
              {domain}
            </span>
            <span aria-hidden="true" style={{ color: 'var(--ink-muted)' }}>·</span>
            <span className="font-mono tabular-nums whitespace-nowrap" style={{ color: 'var(--ink-muted)' }}>
              Privacy-enhanced player · {formatCarbon(tab.carbonPerMin)}/m
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setVmFallbackReason('youtube');
                setModeOverride('vm');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-[#2d8a42] text-white text-[11px] font-semibold hover:bg-[#359d4c] whitespace-nowrap"
            >
              <MonitorPlay className="w-3 h-3" aria-hidden="true" />
              Live VM (Sound)
            </button>
            <a
              href={tab.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap"
              style={{ color: 'var(--accent-ink)' }}
            >
              Open directly
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </div>
        </div>
        <div className="flex-1 min-h-0">
          <YouTubeLiveView
            mode={youtubeTarget.kind}
            query={youtubeTarget.kind === 'search' ? youtubeTarget.query : ''}
            videoId={youtubeTarget.kind === 'watch' ? youtubeTarget.videoId : ''}
            onNavigateInTab={onNavigateInTab}
            onUpdateTitle={(title) => onUpdateTabMeta(tab.id, title, 0)}
            onOpenInVm={() => {
              setVmFallbackReason('youtube');
              setModeOverride('vm');
            }}
          />
        </div>
      </div>
    );
  }

  // Google Search live fallback (Google blocks embedded /search frames with JS anti-bot redirects)
  if (googleSearchTarget) {
    return (
      <div className="h-full overflow-y-auto eco-scroll" style={{ backgroundColor: 'var(--canvas)' }}>
        <SearchView
          query={googleSearchTarget.query}
          initialMode={googleSearchTarget.isImages ? 'images' : 'all'}
          impact={impact}
          settings={settings}
          noticeBanner={
            <div
              className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--border)',
                color: 'var(--accent-ink)',
              }}
            >
              <span>
                Google blocks embedded search results — showing live results for{' '}
                <strong>“{googleSearchTarget.query}”</strong> in Eco Search.
              </span>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setVmFallbackReason('spa');
                    setModeOverride('vm');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold text-white whitespace-nowrap"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <MonitorPlay className="w-3 h-3" aria-hidden="true" />
                  Open in Live VM
                </button>
                <a
                  href={tab.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold hover:underline whitespace-nowrap"
                >
                  Open on Google
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>
          }
          onNewSearch={(q) => onNewSearch(q)}
          onOpenWebsiteNewTab={(url, title) => onOpenNewTab(url, title)}
        />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Compact live page / offline mirror status ribbon */}
      <div
        className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 border-b text-[12px]"
        style={{
          backgroundColor: activeMirror ? 'var(--accent-soft)' : 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
          {isLoading ? (
            <Loader2
              className="w-3.5 h-3.5 animate-spin shrink-0"
              style={{ color: 'var(--accent)' }}
              aria-hidden="true"
            />
          ) : activeMirror ? (
            <span
              className="inline-flex items-center gap-1 font-semibold whitespace-nowrap"
              style={{ color: 'var(--accent-ink)' }}
            >
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              Offline Mirror
            </span>
          ) : isDirectMode ? (
            <span
              className="inline-flex items-center gap-1 font-semibold whitespace-nowrap"
              style={{ color: 'var(--accent-ink)' }}
            >
              <Gamepad2 className="w-3.5 h-3.5" aria-hidden="true" />
              Direct WebGL Mode
            </span>
          ) : settings.greenBadgesEnabled && tab.isGreenVerified ? (
            <span
              className="inline-flex items-center gap-1 font-semibold whitespace-nowrap"
              style={{ color: 'var(--accent-ink)' }}
            >
              <Leaf className="w-3.5 h-3.5" aria-hidden="true" />
              {tab.greenBadgeLabel ?? 'Verified Sustainable'}
            </span>
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          )}

          <span aria-hidden="true" style={{ color: 'var(--ink-muted)' }}>·</span>
          <span className="font-mono truncate max-w-[240px]" style={{ color: 'var(--ink-secondary)' }}>
            {activeMirror ? activeMirror.domain : domain}
          </span>
          <span aria-hidden="true" style={{ color: 'var(--ink-muted)' }}>·</span>
          <span className="font-mono tabular-nums whitespace-nowrap" style={{ color: 'var(--ink-muted)' }}>
            {activeMirror
              ? `${activeMirror.assetsMirrored} assets · ${formatBytes(activeMirror.bytes)} · ${activeMirror.adsBlocked} trackers stripped`
              : isDirectMode
                ? `Native GPU/WASM · ${formatCarbon(tab.carbonPerMin)}/m`
                : `${tab.adsBlocked} trackers blocked · ${formatCarbon(tab.carbonPerMin)}/m`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {activeMirror ? (
            <>
              <button
                type="button"
                onClick={() => onSetActiveMirror?.(tab.id, null)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold bg-white hover:bg-[var(--surface-subtle)] whitespace-nowrap"
                style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
              >
                Live View
              </button>
              <button
                type="button"
                onClick={() => {
                  setVmFallbackReason(null);
                  setModeOverride('vm');
                }}
                title="Emulate this website inside Puppeteer Live VM with real audio, mouse, and keyboard"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold hover:bg-[var(--surface-subtle)] whitespace-nowrap"
                style={{ borderColor: 'var(--border)', color: 'var(--accent-ink)' }}
              >
                <MonitorPlay className="w-3 h-3" aria-hidden="true" />
                Live VM
              </button>
              <button
                type="button"
                onClick={() => void handleMirrorCurrentPage()}
                disabled={isMirroring}
                className="inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap disabled:opacity-60"
                style={{ color: 'var(--accent-ink)' }}
              >
                {isMirroring ? (
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCw className="w-3 h-3" aria-hidden="true" />
                )}
                Re-mirror
              </button>
              <a
                href={`/api/mirrors/${encodeURIComponent(activeMirror.id)}?download=1`}
                className="inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap"
                style={{ color: 'var(--accent-ink)' }}
              >
                <Download className="w-3 h-3" aria-hidden="true" />
                Download
              </a>
              {onOpenMirrorsLibrary && (
                <button
                  type="button"
                  onClick={onOpenMirrorsLibrary}
                  className="hidden sm:inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  All Mirrors
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handleMirrorCurrentPage()}
                disabled={isMirroring}
                title="Save an offline self-contained mirror snapshot of this website"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold hover:bg-[var(--surface-subtle)] whitespace-nowrap disabled:opacity-60"
                style={{ borderColor: 'var(--border)', color: 'var(--accent-ink)' }}
              >
                {isMirroring ? (
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Archive className="w-3 h-3" aria-hidden="true" />
                )}
                {isMirroring ? 'Mirroring…' : 'Mirror'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setVmFallbackReason(null);
                  setModeOverride('vm');
                }}
                title="Emulate this website inside Puppeteer Live VM with sound, clicks, downloads, and uploads"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold hover:bg-[var(--surface-subtle)] whitespace-nowrap"
                style={{ borderColor: 'var(--border)', color: 'var(--accent-ink)' }}
              >
                <MonitorPlay className="w-3 h-3" aria-hidden="true" />
                Live VM
              </button>
              <button
                type="button"
                onClick={() => setModeOverride(isDirectMode ? 'proxy' : 'direct')}
                title={
                  isDirectMode
                    ? 'Switch to ad-blocking proxy mode'
                    : 'Switch to Direct WebGL Mode for 3D websites and games'
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold hover:bg-[var(--surface-subtle)] whitespace-nowrap"
                style={{ borderColor: 'var(--border)', color: 'var(--ink-secondary)' }}
              >
                <Gamepad2 className="w-3 h-3" aria-hidden="true" />
                {isDirectMode ? 'Use Proxy' : 'Game / 3D Mode'}
              </button>
              <button
                type="button"
                onClick={handleFullscreen}
                title="Fullscreen tab viewport"
                className="hidden sm:inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap"
                style={{ color: 'var(--ink-secondary)' }}
              >
                <Maximize2 className="w-3 h-3" aria-hidden="true" />
                Fullscreen
              </button>
              <button
                type="button"
                onClick={() => setLocalReload((n) => n + 1)}
                className="inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap"
                style={{ color: 'var(--ink-secondary)' }}
              >
                <RotateCw className="w-3 h-3" aria-hidden="true" />
                Refetch
              </button>
            </>
          )}
          <a
            href={tab.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium hover:underline whitespace-nowrap"
            style={{ color: 'var(--accent-ink)' }}
          >
            Open directly
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>
      </div>

      {mirrorError && !activeMirror && (
        <div
          role="alert"
          className="shrink-0 flex items-center justify-between gap-3 px-4 py-2 border-b text-[12px]"
          style={{
            backgroundColor: '#fef2f2',
            borderColor: '#fecaca',
            color: '#991b1b',
          }}
        >
          <span>Mirror failed: {mirrorError}</span>
          <button
            type="button"
            onClick={() => setMirrorError(null)}
            className="font-semibold hover:underline whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Tree-Back shopping ribbon if domain matches a verified EcoShop partner */}
      {matchingStore && (
        <div
          className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b text-[12.5px]"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--border)',
            color: 'var(--accent-ink)',
          }}
        >
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Tree-Back active on {matchingStore.name}:</strong> {matchingStore.treeBackRate} + {matchingStore.plasticGramsPerPurchase}g plastic removed.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onLogPurchase(matchingStore, matchingStore.samplePriceUsd)}
            className="px-3 py-1 rounded-md text-xs font-semibold text-white whitespace-nowrap"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Log order ({formatCurrency(matchingStore.samplePriceUsd)})
          </button>
        </div>
      )}

      {/* Real website rendered in either Direct WebGL Mode or ad-blocking sandboxed proxy mode */}
      <div className="relative flex-1 min-h-0 bg-white">
        {isLoading && (
          <div
            className="absolute top-0 left-0 right-0 h-0.5 z-10 overflow-hidden"
            style={{ backgroundColor: 'var(--surface-muted)' }}
          >
            <div
              className="h-full w-1/3 animate-pulse"
              style={{ backgroundColor: 'var(--accent)' }}
            />
          </div>
        )}
        {activeMirror ? (
          <iframe
            key={`${tab.id}-mirror-${activeMirror.id}-${reloadNonce}-${localReload}`}
            ref={iframeRef}
            src={iframeSrc}
            title={`${activeMirror.title} (Mirror)`}
            sandbox="allow-scripts allow-popups"
            referrerPolicy="no-referrer"
            onLoad={() => setIsLoading(false)}
            className="w-full h-full border-0 block bg-white"
          />
        ) : isDirectMode ? (
          <iframe
            key={`${tab.id}-direct-${iframeSrc}-${reloadNonce}-${localReload}`}
            ref={iframeRef}
            src={iframeSrc}
            title={tab.title || domain}
            allow={IFRAME_FEATURE_POLICY}
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => setIsLoading(false)}
            className="w-full h-full border-0 block bg-white"
          />
        ) : (
          <iframe
            key={`${tab.id}-proxy-${iframeSrc}-${reloadNonce}-${localReload}`}
            ref={iframeRef}
            src={iframeSrc}
            title={tab.title || domain}
            sandbox="allow-scripts allow-forms allow-popups allow-pointer-lock allow-modals allow-downloads"
            allow={IFRAME_FEATURE_POLICY}
            allowFullScreen
            referrerPolicy="no-referrer"
            onLoad={() => setIsLoading(false)}
            className="w-full h-full border-0 block bg-white"
          />
        )}
      </div>
    </div>
  );
}


