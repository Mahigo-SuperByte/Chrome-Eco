import { useEffect, useState } from 'react';
import { ExternalLink, MonitorPlay, Play, RefreshCw, Search, Youtube } from 'lucide-react';
import type { YouTubeVideoItem } from '../utils/mediaUtils';

const YOUTUBE_CATEGORIES = [
  { id: 'featured', label: 'Explore', query: '' },
  { id: 'nature', label: 'Climate & Nature', query: 'reforestation climate solutions' },
  { id: 'science', label: 'Science', query: 'science documentary' },
  { id: 'tech', label: 'Technology', query: 'technology news' },
  { id: 'music', label: 'Music', query: 'live acoustic music' },
  { id: 'news', label: 'World News', query: 'world news today' },
];

interface YouTubeLiveViewProps {
  mode: 'home' | 'search' | 'watch';
  query?: string;
  videoId?: string;
  onNavigateInTab: (url: string, title?: string) => void;
  onUpdateTitle: (title: string) => void;
  onOpenInVm?: () => void;
}

interface YouTubeApiResponse {
  query: string;
  videos: YouTubeVideoItem[];
  currentVideo?: {
    title: string;
    channel: string;
    thumbnailUrl: string;
  } | null;
  searchTimeMs: number;
}

export function YouTubeLiveView({
  mode,
  query = '',
  videoId = '',
  onNavigateInTab,
  onUpdateTitle,
  onOpenInVm,
}: YouTubeLiveViewProps) {
  const [draft, setDraft] = useState(query);
  const [videos, setVideos] = useState<YouTubeVideoItem[]>([]);
  const [currentVideo, setCurrentVideo] = useState<{
    title: string;
    channel: string;
    thumbnailUrl: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    setDraft(query);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const requestQuery =
      mode === 'watch'
        ? currentVideo?.title || 'nature science documentary'
        : mode === 'search'
          ? query
          : '';

    fetch('/api/youtube', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: mode === 'watch' ? '' : requestQuery,
        videoId: mode === 'watch' ? videoId : '',
      }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body?.error || `YouTube fetch failed (${res.status}).`);
        }
        return body as YouTubeApiResponse;
      })
      .then((data) => {
        setVideos(data.videos ?? []);
        if (mode === 'watch' && data.currentVideo) {
          setCurrentVideo(data.currentVideo);
          onUpdateTitle(`${data.currentVideo.title} — YouTube`);
        } else if (mode === 'search' && query) {
          setCurrentVideo(null);
          onUpdateTitle(`${query} — YouTube`);
        } else {
          setCurrentVideo(null);
          onUpdateTitle('YouTube');
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setLoading(false);
        setError(err instanceof Error ? err.message : 'Unable to reach YouTube right now.');
      });

    return () => controller.abort();
    // Intentionally exclude currentVideo?.title to avoid refetch loops after oEmbed resolves
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, query, videoId, reloadTick]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) {
      onNavigateInTab('https://www.youtube.com/', 'YouTube');
      return;
    }
    onNavigateInTab(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(cleaned)}`,
      `${cleaned} — YouTube`,
    );
  };

  const directUrl =
    mode === 'watch' && videoId
      ? `https://www.youtube.com/watch?v=${videoId}`
      : mode === 'search' && query
        ? `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
        : 'https://www.youtube.com/';

  return (
    <div className="h-full overflow-y-auto bg-[#0f0f0f] text-[#f1f1f1]">
      {/* YouTube-style top bar */}
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-[#0f0f0f]/95 backdrop-blur border-b border-white/10">
        <button
          type="button"
          onClick={() => onNavigateInTab('https://www.youtube.com/', 'YouTube')}
          className="inline-flex items-center gap-2 text-[17px] font-bold tracking-[-0.02em] text-white shrink-0"
        >
          <span className="inline-flex items-center justify-center w-7 h-5 rounded-md bg-[#ff0033]">
            <Play className="w-3 h-3 fill-white text-white ml-0.5" aria-hidden="true" />
          </span>
          <span>YouTube</span>
        </button>

        <form
          onSubmit={handleSubmit}
          className="flex-1 max-w-[560px] flex items-center rounded-full border border-white/15 bg-[#121212] overflow-hidden focus-within:border-white/35"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Search YouTube"
            placeholder="Search real YouTube videos..."
            className="flex-1 min-w-0 px-4 py-2 bg-transparent text-[14px] text-white placeholder:text-white/45 outline-none"
          />
          <button
            type="submit"
            aria-label="Submit YouTube search"
            className="px-4 py-2 bg-white/10 hover:bg-white/15 text-white border-l border-white/10 transition-colors"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>

        <div className="flex items-center gap-3 shrink-0">
          {onOpenInVm && (
            <button
              type="button"
              onClick={onOpenInVm}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#2d8a42] hover:bg-[#359d4c] text-xs font-semibold text-white whitespace-nowrap transition-colors"
            >
              <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Live VM (Sound)</span>
            </button>
          )}
          <a
            href={directUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-white/75 hover:text-white shrink-0 whitespace-nowrap"
          >
            <Youtube className="w-4 h-4 text-[#ff0033]" aria-hidden="true" />
            <span className="hidden sm:inline">Open on YouTube</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>
      </header>

      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-5">
        {/* Watch Player Mode */}
        {mode === 'watch' && videoId && (
          <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6">
            <div>
              <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black shadow-2xl">
                <iframe
                  key={videoId}
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0`}
                  title={currentVideo?.title || 'YouTube Video Player'}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="w-full h-full border-0"
                />
              </div>

              <div className="mt-4">
                <h1 className="text-[20px] font-bold leading-snug text-white">
                  {currentVideo?.title || 'Playing YouTube video'}
                </h1>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-white/10">
                  <span className="text-[14px] font-semibold text-white/85">
                    {currentVideo?.channel || 'YouTube'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {onOpenInVm && (
                      <button
                        type="button"
                        onClick={onOpenInVm}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#2d8a42] hover:bg-[#359d4c] text-xs font-semibold text-white transition-colors"
                      >
                        <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
                        Play in Live VM (Sound)
                      </button>
                    )}
                    <a
                      href={directUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
                    >
                      Watch on YouTube.com
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>
            </div>

            <aside aria-label="Up next videos" className="space-y-3">
              <h2 className="text-[13px] font-semibold text-white/75 uppercase tracking-wider">
                Up next
              </h2>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex gap-2.5 animate-pulse">
                    <div className="w-40 aspect-video rounded-lg bg-white/10 shrink-0" />
                    <div className="flex-1 space-y-2 py-1">
                      <div className="h-3 bg-white/10 rounded w-full" />
                      <div className="h-2.5 bg-white/10 rounded w-2/3" />
                    </div>
                  </div>
                ))
              ) : (
                videos.slice(0, 10).map((v) => (
                  <button
                    key={v.videoId}
                    type="button"
                    onClick={() => onNavigateInTab(v.url, `${v.title} — YouTube`)}
                    className="w-full flex gap-2.5 text-left group rounded-lg hover:bg-white/5 p-1 transition-colors"
                  >
                    <div className="relative w-40 aspect-video rounded-lg overflow-hidden bg-white/10 shrink-0">
                      <img
                        src={v.thumbnailUrl}
                        alt={v.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                      />
                      {v.duration && (
                        <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[10px] font-mono text-white">
                          {v.duration}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-white leading-snug line-clamp-2">
                        {v.title}
                      </div>
                      <div className="mt-1 text-[11.5px] text-white/60 truncate">{v.channel}</div>
                      <div className="text-[11px] text-white/50 truncate">
                        {[v.views, v.published].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </aside>
          </section>
        )}

        {/* Home & Search Grid Mode */}
        {mode !== 'watch' && (
          <>
            <div className="flex flex-wrap items-center gap-2 mb-5">
              {YOUTUBE_CATEGORIES.map((cat) => {
                const isActive =
                  (mode === 'home' && !cat.query) ||
                  (mode === 'search' && cat.query.toLowerCase() === query.toLowerCase());
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      if (!cat.query) {
                        onNavigateInTab('https://www.youtube.com/', 'YouTube');
                      } else {
                        onNavigateInTab(
                          `https://www.youtube.com/results?search_query=${encodeURIComponent(cat.query)}`,
                          `${cat.query} — YouTube`,
                        );
                      }
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-white text-[#0f0f0f]'
                        : 'bg-white/10 text-white/90 hover:bg-white/20'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {mode === 'search' && query && (
              <p className="text-[13px] text-white/65 mb-4">
                Live YouTube results for <strong className="text-white">“{query}”</strong>
              </p>
            )}

            {error && !loading && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5 flex items-center justify-between gap-4">
                <p className="text-sm text-red-200">{error}</p>
                <button
                  type="button"
                  onClick={() => setReloadTick((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white text-[#0f0f0f] text-xs font-semibold shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry
                </button>
              </div>
            )}

            {loading ? (
              <section
                aria-busy="true"
                aria-label="Loading YouTube videos"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-7"
              >
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="animate-pulse">
                    <div className="aspect-video w-full rounded-xl bg-white/10" />
                    <div className="mt-3 space-y-2">
                      <div className="h-3.5 bg-white/10 rounded w-5/6" />
                      <div className="h-3 bg-white/10 rounded w-1/2" />
                    </div>
                  </div>
                ))}
              </section>
            ) : (
              <section
                aria-label="YouTube videos"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-7"
              >
                {videos.map((v) => (
                  <article key={v.videoId} className="group">
                    <button
                      type="button"
                      onClick={() => onNavigateInTab(v.url, `${v.title} — YouTube`)}
                      className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-xl"
                    >
                      <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-white/10">
                        <img
                          src={v.thumbnailUrl}
                          alt={v.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                        {v.duration && (
                          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-mono font-medium text-white">
                            {v.duration}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2.5 text-[14.5px] font-semibold leading-snug text-white line-clamp-2 group-hover:text-white/90">
                        {v.title}
                      </h3>
                      <div className="mt-1 text-[12.5px] text-white/65 truncate">{v.channel}</div>
                      {(v.views || v.published) && (
                        <div className="text-[12px] text-white/50 truncate">
                          {[v.views, v.published].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </button>
                  </article>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
