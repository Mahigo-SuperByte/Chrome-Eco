import { useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  Clock,
  Download,
  ExternalLink,
  Globe,
  Leaf,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { formatCarbon } from '../utils/ecoEngine';
import { formatBytes, type MirrorSnapshotMeta } from '../utils/mirrorUtils';

interface MirrorsViewProps {
  onOpenMirrorInTab: (mirror: MirrorSnapshotMeta) => void;
  onOpenLiveSite: (url: string, title?: string) => void;
  onNotify: (message: string) => void;
}

const SAMPLE_MIRROR_URLS = [
  { label: 'Example.com', url: 'https://example.com' },
  { label: 'Wikipedia: Reforestation', url: 'https://en.wikipedia.org/wiki/Reforestation' },
  { label: 'Trees.org', url: 'https://trees.org' },
];

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function MirrorsView({ onOpenMirrorInTab, onOpenLiveSite, onNotify }: MirrorsViewProps) {
  const [mirrors, setMirrors] = useState<MirrorSnapshotMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [urlInput, setUrlInput] = useState('');
  const [mirroringUrl, setMirroringUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadMirrors = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/mirrors');
      if (!res.ok) throw new Error('Could not load saved mirrors.');
      const data = (await res.json()) as { mirrors?: MirrorSnapshotMeta[] };
      setMirrors(Array.isArray(data.mirrors) ? data.mirrors : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch mirror library.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMirrors();
  }, []);

  const triggerMirror = async (rawTarget: string) => {
    const trimmed = rawTarget.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

    setErrorMsg(null);
    setMirroringUrl(normalized);
    try {
      const res = await fetch('/api/mirror', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalized }),
      });
      const data = (await res.json()) as MirrorSnapshotMeta & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not mirror this website.');
      }
      setMirrors((prev) => [data, ...prev.filter((m) => m.id !== data.id)]);
      setUrlInput('');
      onNotify(`Mirrored ${data.domain} — ${data.assetsMirrored} assets saved offline`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Mirroring failed.');
    } finally {
      setMirroringUrl(null);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void triggerMirror(urlInput);
  };

  const handleDelete = async (mirror: MirrorSnapshotMeta) => {
    setDeletingId(mirror.id);
    try {
      const res = await fetch(`/api/mirrors/${encodeURIComponent(mirror.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Could not delete mirror.');
      setMirrors((prev) => prev.filter((m) => m.id !== mirror.id));
      onNotify(`Deleted mirror for ${mirror.domain}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete mirror.');
    } finally {
      setDeletingId(null);
    }
  };

  const totalBytes = mirrors.reduce((sum, m) => sum + m.bytes, 0);
  const totalAssets = mirrors.reduce((sum, m) => sum + m.assetsMirrored, 0);
  const totalCarbonSaved = mirrors.reduce((sum, m) => sum + m.carbonSavedGrams, 0);

  return (
    <div
      className="min-h-full px-5 sm:px-8 py-8"
      style={{ backgroundColor: 'var(--canvas)', color: 'var(--ink)' }}
    >
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--accent-ink)' }}>
              <Archive className="w-4 h-4" aria-hidden="true" />
              Offline Website Mirroring
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Website Mirrors</h1>
            <p className="text-sm max-w-2xl" style={{ color: 'var(--ink-secondary)' }}>
              Save self-contained offline snapshots of any website with CSS and images bundled and tracking scripts stripped.
              Open mirrors anytime for fast, zero-tracker, lower-carbon browsing or download them as standalone HTML files.
            </p>
          </div>
        </header>

        {/* Mirror URL capture form */}
        <section
          className="rounded-2xl border p-4 sm:p-5 space-y-3"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Globe
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--ink-muted)' }}
                aria-hidden="true"
              />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Enter any website URL to mirror (e.g. wikipedia.org/wiki/Forest)"
                aria-label="Website URL to mirror"
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border text-sm outline-none focus:ring-2 focus:ring-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--canvas)',
                  borderColor: 'var(--border)',
                  color: 'var(--ink)',
                }}
              />
            </div>
            <button
              type="submit"
              disabled={Boolean(mirroringUrl) || !urlInput.trim()}
              className="h-11 px-5 rounded-xl text-sm font-semibold text-white inline-flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 whitespace-nowrap"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {mirroringUrl ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Mirroring…
                </>
              ) : (
                <>
                  <Archive className="w-4 h-4" aria-hidden="true" />
                  Mirror Website
                </>
              )}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--ink-muted)' }}>
            <span>Quick mirror:</span>
            {SAMPLE_MIRROR_URLS.map((sample) => (
              <button
                key={sample.url}
                type="button"
                disabled={Boolean(mirroringUrl)}
                onClick={() => void triggerMirror(sample.url)}
                className="px-2.5 py-1 rounded-md border font-medium hover:bg-[var(--surface-subtle)] transition-colors disabled:opacity-50"
                style={{ borderColor: 'var(--border)', color: 'var(--ink-secondary)' }}
              >
                {sample.label}
              </button>
            ))}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border px-3.5 py-2.5 text-xs font-medium"
              style={{
                backgroundColor: '#fef2f2',
                borderColor: '#fecaca',
                color: '#991b1b',
              }}
            >
              {errorMsg}
            </div>
          )}
        </section>

        {/* Summary KPI strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Saved Mirrors', value: String(mirrors.length), sub: 'Up to 25 kept on server' },
            { label: 'Offline Size', value: formatBytes(totalBytes), sub: 'Self-contained HTML' },
            { label: 'Assets Bundled', value: String(totalAssets), sub: 'Stylesheets & images' },
            { label: 'Est. CO₂e Saved', value: formatCarbon(totalCarbonSaved), sub: 'Per repeat view' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl border p-4"
              style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
            >
              <div className="text-xs font-medium" style={{ color: 'var(--ink-muted)' }}>
                {stat.label}
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums">{stat.value}</div>
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                {stat.sub}
              </div>
            </div>
          ))}
        </section>

        {/* Mirror snapshot list */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Saved Snapshots</h2>
            <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              {mirrors.length} {mirrors.length === 1 ? 'page' : 'pages'}
            </span>
          </div>

          {loading ? (
            <div
              className="rounded-2xl border p-12 flex items-center justify-center gap-2 text-sm"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                color: 'var(--ink-secondary)',
              }}
            >
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              Loading saved mirrors…
            </div>
          ) : mirrors.length === 0 ? (
            <div
              className="rounded-2xl border p-10 text-center space-y-2"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <Archive
                className="w-8 h-8 mx-auto"
                style={{ color: 'var(--ink-muted)' }}
                aria-hidden="true"
              />
              <h3 className="text-base font-semibold">No website mirrors yet</h3>
              <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--ink-secondary)' }}>
                Click <strong>Mirror</strong> in the toolbar while browsing any website, or paste a URL above to capture your first offline snapshot.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {mirrors.map((mirror) => (
                <article
                  key={mirror.id}
                  className="rounded-2xl border p-4 flex flex-col justify-between gap-4 transition-shadow hover:shadow-sm"
                  style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold truncate">{mirror.title}</h3>
                        <p className="text-xs font-mono truncate" style={{ color: 'var(--ink-muted)' }}>
                          {mirror.domain}
                        </p>
                      </div>
                      <span
                        className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap"
                        style={{ color: 'var(--accent-ink)' }}
                      >
                        <Leaf className="w-3 h-3" aria-hidden="true" />
                        -{formatCarbon(mirror.carbonSavedGrams)}
                      </span>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      <span className="inline-flex items-center gap-1 font-sans">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {formatRelativeTime(mirror.createdAt)}
                      </span>
                      <span>{formatBytes(mirror.bytes)}</span>
                      <span>
                        {mirror.assetsMirrored}/{Math.max(mirror.assetsMirrored, mirror.assetsTotal)} assets
                      </span>
                      <span className="inline-flex items-center gap-1 font-sans">
                        <ShieldCheck className="w-3 h-3" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                        {mirror.adsBlocked} trackers stripped
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
                    <button
                      type="button"
                      onClick={() => onOpenMirrorInTab(mirror)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                      Open Mirror
                    </button>
                    <a
                      href={`/api/mirrors/${encodeURIComponent(mirror.id)}?download=1`}
                      className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-subtle)]"
                      style={{ borderColor: 'var(--border)', color: 'var(--ink-secondary)' }}
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      Download
                    </a>
                    <button
                      type="button"
                      onClick={() => onOpenLiveSite(mirror.finalUrl, mirror.title)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      Live Site
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(mirror)}
                      disabled={deletingId === mirror.id}
                      aria-label={`Delete mirror for ${mirror.domain}`}
                      className="ml-auto p-1.5 rounded-lg hover:bg-[#fef2f2] text-[var(--ink-muted)] hover:text-[#991b1b] transition-colors disabled:opacity-50"
                    >
                      {deletingId === mirror.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
