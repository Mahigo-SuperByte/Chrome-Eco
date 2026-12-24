import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Image as ImageIcon,
  Leaf,
  RefreshCw,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { BrowserSettings, EcoImpactState } from '../types';
import { formatCarbon, formatNumber } from '../utils/ecoEngine';
import { makeProxyAssetUrl } from '../utils/proxyUtils';
import type { LiveSearchResponse } from '../utils/searchUtils';
import { ChannelLogo } from './ChannelLogo';

const SEARCH_HISTORY_KEY = 'chrome-eco-search-history-v1';

type SearchTabMode = LiveSearchResponse['mode'] | 'images';

interface LiveImageItem {
  id: string;
  title: string;
  imageUrl: string;
  thumbnailUrl: string;
  sourceUrl: string;
  domain: string;
  width?: number;
  height?: number;
}

interface LiveImageResponse {
  query: string;
  images: LiveImageItem[];
  searchTimeMs: number;
  sourceCount: number;
}

const SEARCH_MODES: Array<{ id: SearchTabMode; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'images', label: 'Images' },
  { id: 'climate', label: 'Eco & Climate' },
  { id: 'news', label: 'News' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'reference', label: 'Reference' },
];

const STARTER_QUERIES = [
  'latest reforestation projects 2026',
  'ocean plastic cleanup breakthroughs',
  'mangrove forests',
  'solar and wind energy news today',
];

interface SearchViewProps {
  query: string;
  impact: EcoImpactState;
  settings: BrowserSettings;
  initialMode?: SearchTabMode;
  noticeBanner?: React.ReactNode;
  onNewSearch: (query: string) => void;
  onOpenWebsiteNewTab: (
    url: string,
    title: string,
    adsBlocked: number,
    isGreen: boolean,
    badgeLabel?: string,
  ) => void;
}

function readSearchHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(query: string) {
  const clean = query.trim();
  if (!clean) return;
  try {
    const existing = readSearchHistory().filter((q) => q.toLowerCase() !== clean.toLowerCase());
    window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify([clean, ...existing].slice(0, 6)));
  } catch {
    // Ignore storage failures
  }
}

function ResilientSearchImage({
  src,
  fallbackSrc,
  alt,
  className = '',
}: {
  src: string;
  fallbackSrc: string;
  alt: string;
  className?: string;
}) {
  const [stage, setStage] = useState<'direct' | 'proxy' | 'failed'>('direct');

  useEffect(() => {
    setStage('direct');
  }, [src]);

  if (stage === 'failed') {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center gap-1.5 text-xs ${className}`}
        style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--ink-muted)' }}
      >
        <ImageIcon className="w-5 h-5 opacity-60" aria-hidden="true" />
        <span className="px-2 text-center truncate max-w-full">Preview unavailable</span>
      </div>
    );
  }

  return (
    <img
      src={stage === 'direct' ? src : makeProxyAssetUrl(fallbackSrc)}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setStage((prev) => (prev === 'direct' ? 'proxy' : 'failed'))}
      className={className}
    />
  );
}

export function SearchView({
  query,
  impact,
  settings,
  initialMode = 'all',
  noticeBanner,
  onNewSearch,
  onOpenWebsiteNewTab,
}: SearchViewProps) {
  const [draft, setDraft] = useState(query);
  const [mode, setMode] = useState<SearchTabMode>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<LiveSearchResponse | null>(null);
  const [imageData, setImageData] = useState<LiveImageResponse | null>(null);
  const [selectedImage, setSelectedImage] = useState<LiveImageItem | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readSearchHistory());
  const [retryTick, setRetryTick] = useState(0);

  const webCacheRef = useRef<Map<string, LiveSearchResponse>>(new Map());
  const imageCacheRef = useRef<Map<string, LiveImageResponse>>(new Map());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setDraft(query);
  }, [query]);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setData(null);
      setImageData(null);
      setError(null);
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (mode === 'images') {
      const cacheKey = trimmed.toLowerCase();
      const cached = imageCacheRef.current.get(cacheKey);
      if (cached && retryTick === 0) {
        setImageData(cached);
        setError(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      fetch('/api/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: trimmed }),
        signal: controller.signal,
      })
        .then(async (res) => {
          const body = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(body?.error || `Image search failed (${res.status}).`);
          }
          return body as LiveImageResponse;
        })
        .then((payload) => {
          imageCacheRef.current.set(cacheKey, payload);
          setImageData(payload);
          setLoading(false);
          setRetryTick(0);
          saveSearchHistory(trimmed);
          setRecentSearches(readSearchHistory());
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setLoading(false);
          setError(err instanceof Error ? err.message : 'Unable to load searched images.');
        });

      return () => controller.abort();
    }

    // Web search modes
    const cacheKey = `${mode}::${trimmed.toLowerCase()}`;
    const cached = webCacheRef.current.get(cacheKey);
    if (cached && retryTick === 0) {
      setData(cached);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: trimmed, mode }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body?.error || `Search request failed (${res.status}).`);
        }
        return body as LiveSearchResponse;
      })
      .then((payload) => {
        webCacheRef.current.set(cacheKey, payload);
        setData(payload);
        setLoading(false);
        setRetryTick(0);
        saveSearchHistory(trimmed);
        setRecentSearches(readSearchHistory());
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setLoading(false);
        setError(err instanceof Error ? err.message : 'Unable to reach Chrome Eco Search.');
      });

    return () => controller.abort();
  }, [query, mode, retryTick]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    if (cleaned.toLowerCase() === query.trim().toLowerCase()) {
      setRetryTick((t) => t + 1);
    } else {
      onNewSearch(cleaned);
    }
  };

  return (
    <main className={`w-full mx-auto px-5 sm:px-8 py-7 ${mode === 'images' ? 'max-w-[1180px]' : 'max-w-[920px]'}`}>
      {/* Search Engine Header */}
      <div
        className="flex flex-col sm:flex-row sm:items-center gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="flex items-center gap-2.5 shrink-0">
          <ChannelLogo channel={settings.channel} size={30} />
          <span
            className="text-[16px] font-bold tracking-[-0.015em] whitespace-nowrap"
            style={{ color: 'var(--ink)' }}
          >
            Eco Search
          </span>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 flex items-center gap-2.5 h-[44px] px-4 rounded-full border shadow-[0_1px_6px_rgba(26,45,28,0.05)] focus-within:border-[var(--accent)]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Chrome Eco Search query"
            placeholder="Search the live web or images to plant trees..."
            className="flex-1 min-w-0 bg-transparent text-[14px] outline-none placeholder:text-[var(--ink-muted)]"
            style={{ color: 'var(--ink)' }}
          />
          <button
            type="submit"
            disabled={loading}
            className="text-xs font-semibold px-3.5 py-1.5 rounded-full text-white shrink-0 transition-opacity disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Search
          </button>
        </form>

        <div className="text-[12.5px] tabular-nums shrink-0 whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>
          <span className="font-semibold" style={{ color: 'var(--accent-ink)' }}>
            {formatNumber(impact.treesPlanted)} trees
          </span>{' '}
          · {impact.nextTreeProgressPercent}%
        </div>
      </div>

      {noticeBanner && <div className="mt-4">{noticeBanner}</div>}

      {/* Mode tabs including Images */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg"
          style={{ backgroundColor: 'var(--surface-muted)' }}
          role="group"
          aria-label="Search focus"
        >
          {SEARCH_MODES.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--surface)' : 'transparent',
                  color: active ? 'var(--ink)' : 'var(--ink-secondary)',
                }}
              >
                {item.id === 'images' && <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />}
                {item.label}
              </button>
            );
          })}
        </div>

        {mode === 'images' && imageData && !loading && (
          <p className="text-[12px] font-mono tabular-nums" style={{ color: 'var(--ink-muted)' }}>
            {imageData.sourceCount} images · {(imageData.searchTimeMs / 1000).toFixed(2)}s
          </p>
        )}

        {mode !== 'images' && data && !loading && (
          <p className="text-[12px] font-mono tabular-nums" style={{ color: 'var(--ink-muted)' }}>
            {data.sourceCount} live results · {(data.searchTimeMs / 1000).toFixed(2)}s
          </p>
        )}
      </div>

      {/* Empty Search Landing */}
      {!query.trim() && (
        <section className="mt-12 text-center max-w-[600px] mx-auto">
          <h1 className="text-[26px] font-bold tracking-[-0.02em]">
            Search the live web with Chrome Eco
          </h1>
          <p className="mt-2 text-[14.5px]" style={{ color: 'var(--ink-secondary)' }}>
            Click any result to open and render the real website in a new tab, or switch to Images to browse live photos.
          </p>

          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {(recentSearches.length > 0 ? recentSearches : STARTER_QUERIES).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onNewSearch(q)}
                className="px-3.5 py-2 rounded-full border text-[13px] font-medium transition-colors hover:bg-[var(--surface-subtle)]"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--ink)',
                }}
              >
                {q}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Loading skeletons */}
      {loading && mode === 'images' && (
        <section className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4" aria-busy="true" aria-label="Loading searched images">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className="rounded-xl overflow-hidden border animate-pulse"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <div className="aspect-[4/3] w-full" style={{ backgroundColor: 'var(--surface-muted)' }} />
              <div className="p-2.5 space-y-1.5">
                <div className="h-3 w-4/5 rounded" style={{ backgroundColor: 'var(--surface-muted)' }} />
                <div className="h-2.5 w-1/2 rounded" style={{ backgroundColor: 'var(--surface-muted)' }} />
              </div>
            </div>
          ))}
        </section>
      )}

      {loading && mode !== 'images' && (
        <section className="mt-6 space-y-5" aria-busy="true" aria-label="Loading live search results">
          <div
            className="rounded-xl border p-5 space-y-2.5 animate-pulse"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <div className="h-3.5 w-32 rounded" style={{ backgroundColor: 'var(--surface-muted)' }} />
            <div className="h-4 w-full rounded" style={{ backgroundColor: 'var(--surface-muted)' }} />
          </div>
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="space-y-2 py-2 animate-pulse">
              <div className="h-3 w-48 rounded" style={{ backgroundColor: 'var(--surface-muted)' }} />
              <div className="h-5 w-3/4 rounded" style={{ backgroundColor: 'var(--surface-muted)' }} />
              <div className="h-4 w-full rounded" style={{ backgroundColor: 'var(--surface-muted)' }} />
            </div>
          ))}
        </section>
      )}

      {/* Error state */}
      {error && !loading && (
        <section
          role="alert"
          className="mt-6 rounded-xl border p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: '#e5b8b8',
          }}
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
                Search unavailable
              </h2>
              <p className="mt-0.5 text-[13.5px]" style={{ color: 'var(--ink-secondary)' }}>
                {error}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRetryTick((t) => t + 1)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white shrink-0"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry
          </button>
        </section>
      )}

      {/* IMAGES TAB RESULTS */}
      {mode === 'images' && imageData && !loading && !error && (
        <section className="mt-6" aria-label="Image search results">
          {imageData.images.length === 0 ? (
            <div className="py-14 text-center">
              <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
                No images found for “{imageData.query}”. Try another search term.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {imageData.images.map((img) => (
                <article
                  key={img.id}
                  className="group rounded-xl border overflow-hidden flex flex-col transition-shadow hover:shadow-md"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedImage(img)}
                    aria-label={`View image: ${img.title}`}
                    className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <ResilientSearchImage
                      src={img.thumbnailUrl}
                      fallbackSrc={img.imageUrl}
                      alt={img.title}
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  </button>
                  <div className="p-2.5 flex flex-col gap-0.5 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenWebsiteNewTab(img.sourceUrl, img.title, 4, false)
                      }
                      className="text-left text-[12.5px] font-semibold truncate hover:underline"
                      style={{ color: 'var(--ink)' }}
                      title={img.title}
                    >
                      {img.title}
                    </button>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                      <span className="truncate">{img.domain}</span>
                      {img.width && img.height && (
                        <span className="shrink-0 tabular-nums">
                          {img.width}×{img.height}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* WEB SEARCH RESULTS */}
      {mode !== 'images' && data && !loading && !error && (
        <>
          {data.summary && (
            <section
              data-testid="search-overview"
              className="mt-6 rounded-xl border p-5"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="flex items-center gap-2 text-[12px] font-semibold" style={{ color: 'var(--accent-ink)' }}>
                <Leaf className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chrome Eco Search Overview</span>
              </div>
              <p className="mt-2 text-[14.5px] leading-[1.62]" style={{ color: 'var(--ink)' }}>
                {data.summary}
              </p>
            </section>
          )}

          {/* Privacy-safe climate partner ad */}
          {settings.ecoAdNetworkEnabled && data.partnerAd && (
            <div
              className="mt-5 rounded-xl border p-4"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
                {data.partnerAd.fundingNote}
              </div>
              <button
                type="button"
                onClick={() =>
                  onOpenWebsiteNewTab(
                    data.partnerAd!.url,
                    data.partnerAd!.title,
                    0,
                    true,
                    'B-Corp · Climate Neutral',
                  )
                }
                className="mt-1 text-left text-[16px] font-semibold hover:underline"
                style={{ color: 'var(--accent-ink)' }}
              >
                {data.partnerAd.title}
              </button>
              <p className="mt-1 text-[13.5px] leading-[1.52]" style={{ color: 'var(--ink-secondary)' }}>
                {data.partnerAd.description}
              </p>
              <div className="mt-1.5 text-[12px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                {data.partnerAd.domain}
              </div>
            </div>
          )}

          {/* Live Web Results list — clicking opens REAL fetched website in NEW tab */}
          <section className="mt-6 divide-y divide-[var(--border)]" aria-label="Live web search results">
            {data.results.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
                  No live web results returned for “{data.query}”. Try a broader query.
                </p>
              </div>
            ) : (
              data.results.map((item) => (
                <article key={item.id} className="py-5 first:pt-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                    <span className="font-mono" style={{ color: 'var(--ink-muted)' }}>
                      {item.domain}
                    </span>
                    {settings.greenBadgesEnabled && item.isGreenVerified && (
                      <>
                        <span aria-hidden="true" style={{ color: 'var(--ink-muted)' }}>·</span>
                        <span
                          className="inline-flex items-center gap-1 font-medium"
                          style={{ color: 'var(--accent-ink)' }}
                        >
                          <Leaf className="w-3 h-3" aria-hidden="true" />
                          {item.greenBadgeLabel}
                        </span>
                      </>
                    )}
                    {item.isEcoShopPartner && item.treeBackRate && (
                      <>
                        <span aria-hidden="true" style={{ color: 'var(--ink-muted)' }}>·</span>
                        <span
                          className="inline-flex items-center gap-1 font-medium"
                          style={{ color: 'var(--ink-secondary)' }}
                        >
                          <ShoppingBag className="w-3 h-3" aria-hidden="true" />
                          Tree-Back: {item.treeBackRate}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="mt-1 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenWebsiteNewTab(
                          item.url,
                          item.title,
                          item.typicalAdsBlocked,
                          item.isGreenVerified,
                          item.greenBadgeLabel,
                        )
                      }
                      className="text-left text-[17.5px] font-semibold hover:underline focus-visible:outline-none focus-visible:underline"
                      style={{ color: 'var(--ink)' }}
                    >
                      {item.title}
                    </button>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open outside Chrome Eco"
                      aria-label={`Open ${item.title} directly in a new system tab`}
                      className="opacity-40 hover:opacity-90 transition-opacity shrink-0"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>

                  <p
                    className="mt-1 text-[14px] leading-[1.58] max-w-[70ch]"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    {item.snippet}
                  </p>

                  <div className="mt-2 flex flex-wrap items-center gap-x-2 text-[12px] font-mono tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                    <span>Est. {formatCarbon(item.estimatedCarbonPerLoad)} / load</span>
                    <span aria-hidden="true">·</span>
                    <span>Opens live in new tab</span>
                  </div>
                </article>
              ))
            )}
          </section>

          {/* Related searches */}
          {data.relatedQueries.length > 0 && (
            <section className="mt-8 pt-6 border-t" style={{ borderColor: 'var(--border)' }}>
              <h2 className="text-[14px] font-semibold mb-3" style={{ color: 'var(--ink)' }}>
                Related searches
              </h2>
              <div className="flex flex-wrap gap-2">
                {data.relatedQueries.map((rq) => (
                  <button
                    key={rq}
                    type="button"
                    onClick={() => onNewSearch(rq)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-[13px] transition-colors hover:bg-[var(--surface-subtle)]"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--ink)',
                    }}
                  >
                    <Search className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
                    <span>{rq}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* Image Lightbox Modal */}
      {selectedImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="image-lightbox-title"
          onClick={() => setSelectedImage(null)}
        >
          <div
            className="w-full max-w-[860px] max-h-[90vh] flex flex-col rounded-2xl border overflow-hidden shadow-2xl animate-gentle-rise"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between gap-3 px-4 py-3 border-b shrink-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="min-w-0">
                <h3 id="image-lightbox-title" className="text-[15px] font-semibold truncate">
                  {selectedImage.title}
                </h3>
                <div className="text-[12px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                  {selectedImage.domain}
                  {selectedImage.width && selectedImage.height
                    ? ` · ${selectedImage.width}×${selectedImage.height}`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                aria-label="Close image preview"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--surface-subtle)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-[260px] bg-[#141a15] flex items-center justify-center overflow-hidden p-4">
              <ResilientSearchImage
                src={selectedImage.imageUrl}
                fallbackSrc={selectedImage.thumbnailUrl}
                alt={selectedImage.title}
                className="max-h-[60vh] w-auto max-w-full object-contain rounded"
              />
            </div>

            <div
              className="px-4 py-3 border-t flex flex-wrap items-center justify-end gap-2.5 shrink-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <a
                href={selectedImage.imageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border hover:bg-[var(--surface-subtle)]"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--ink)' }}
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                Open image file
              </a>
              <button
                type="button"
                onClick={() => {
                  const img = selectedImage;
                  setSelectedImage(null);
                  onOpenWebsiteNewTab(img.sourceUrl, img.title, 4, false);
                }}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Visit website in new tab
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
