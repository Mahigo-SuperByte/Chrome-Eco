import { useState } from 'react';
import {
  ArrowRight,
  CloudSun,
  Globe,
  Mic,
  Search,
  Settings,
  ShoppingCart,
  TreePine,
  X,
} from 'lucide-react';
import {
  NEW_TAB_SHORTCUTS,
  RELEASE_CHANNELS,
  SPOTLIGHT_STORIES,
} from '../data/ecoData';
import type {
  BrowserSettings,
  BrowserTab,
  EcoImpactState,
  ReforestationProject,
  ShortcutItem,
  SpotlightStory,
} from '../types';
import { formatCarbon, formatNumber } from '../utils/ecoEngine';
import { ChannelLogo } from './ChannelLogo';
import { WorldProjectsMap } from './WorldProjectsMap';

interface NewTabViewProps {
  impact: EcoImpactState;
  settings: BrowserSettings;
  tabs: BrowserTab[];
  onSearch: (query: string) => void;
  onNavigate: (url: string) => void;
  onOpenCarbonMonitor: () => void;
  onOpenReceipts: () => void;
  onSimulateAdBlocks: (count: number) => void;
}

function ShortcutGlyph({ iconKey }: { iconKey: ShortcutItem['iconKey'] }) {
  switch (iconKey) {
    case 'wikipedia':
      return (
        <span
          className="text-[20px] font-serif font-semibold leading-none select-none"
          style={{ color: 'var(--ink)' }}
        >
          W
        </span>
      );
    case 'ecosia':
      return <Globe className="w-5 h-5" style={{ color: '#2b7a9b' }} aria-hidden="true" />;
    case 'weather':
      return <CloudSun className="w-5 h-5" style={{ color: '#c48b20' }} aria-hidden="true" />;
    case 'trees':
      return <TreePine className="w-5 h-5" style={{ color: 'var(--accent)' }} aria-hidden="true" />;
    case 'ecoshop':
      return <ShoppingCart className="w-5 h-5" style={{ color: 'var(--accent)' }} aria-hidden="true" />;
    case 'settings':
      return <Settings className="w-5 h-5" style={{ color: 'var(--ink-secondary)' }} aria-hidden="true" />;
  }
}

export function NewTabView({
  impact,
  settings,
  tabs,
  onSearch,
  onNavigate,
  onOpenCarbonMonitor,
  onOpenReceipts,
  onSimulateAdBlocks,
}: NewTabViewProps) {
  const [searchInput, setSearchInput] = useState('');
  const [selectedProject, setSelectedProject] = useState<ReforestationProject | null>(null);
  const [activeStory, setActiveStory] = useState<SpotlightStory | null>(null);
  const [voiceNoteVisible, setVoiceNoteVisible] = useState(false);

  const channelConfig =
    RELEASE_CHANNELS.find((c) => c.id === settings.channel) ?? RELEASE_CHANNELS[0];

  const liveRatePerMin = tabs
    .filter((t) => !t.isHibernated)
    .reduce((sum, t) => sum + t.carbonPerMin, 0);
  const hibernatedCount = tabs.filter((t) => t.isHibernated).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) return;
    onSearch(q);
    setSearchInput('');
  };

  return (
    <main className="w-full max-w-[960px] mx-auto px-5 sm:px-8 pt-12 pb-16">
      {/* Centered Hero matching attached Chrome Eco mockup */}
      <section className="flex flex-col items-center text-center">
        <ChannelLogo channel={settings.channel} size={84} className="mb-3 drop-shadow-sm" />
        <h1
          className="text-[36px] sm:text-[42px] font-bold tracking-[-0.025em] leading-[1.1]"
          style={{ color: 'var(--ink)' }}
        >
          {channelConfig.name}
        </h1>
        <p
          className="mt-1.5 text-[15px] sm:text-[16px] font-normal"
          style={{ color: 'var(--ink-secondary)' }}
        >
          The browser that plants forests
        </p>

        {/* Floating search bar */}
        <form
          onSubmit={handleSubmit}
          className="mt-7 w-full max-w-[560px] flex items-center gap-3 h-[48px] px-4 rounded-full border shadow-[0_2px_10px_rgba(26,45,28,0.06)] transition-shadow focus-within:shadow-[0_4px_18px_rgba(45,138,66,0.14)]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <Search className="w-[18px] h-[18px] shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Search the web to plant trees"
            placeholder="Search the web to plant trees..."
            className="flex-1 min-w-0 bg-transparent text-[14.5px] outline-none placeholder:text-[var(--ink-muted)]"
            style={{ color: 'var(--ink)' }}
          />
          {searchInput.trim() ? (
            <button
              type="submit"
              aria-label="Submit eco search"
              className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-white transition-colors"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setVoiceNoteVisible((prev) => !prev)}
              aria-label="Voice search information"
              className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 hover:bg-[var(--surface-subtle)] transition-colors"
              style={{ color: 'var(--accent)' }}
            >
              <Mic className="w-[18px] h-[18px]" />
            </button>
          )}
        </form>

        {voiceNoteVisible && (
          <p className="mt-2 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Try searching <button type="button" onClick={() => onSearch('reforestation kenya')} className="underline hover:text-[var(--accent-ink)]">reforestation kenya</button> or <button type="button" onClick={() => onSearch('mangroves')} className="underline hover:text-[var(--accent-ink)]">mangroves</button> to fund your next tree.
          </p>
        )}

        {/* Quick shortcuts row */}
        <nav
          aria-label="Quick shortcuts"
          className="mt-7 grid grid-cols-3 sm:grid-cols-6 gap-4 sm:gap-6 w-full max-w-[540px]"
        >
          {NEW_TAB_SHORTCUTS.map((shortcut) => (
            <button
              key={shortcut.id}
              type="button"
              onClick={() => onNavigate(shortcut.url)}
              className="group flex flex-col items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-xl py-1"
            >
              <span
                className="w-12 h-12 rounded-full flex items-center justify-center transition-transform duration-150 group-hover:-translate-y-0.5"
                style={{ backgroundColor: 'var(--surface-muted)' }}
              >
                <ShortcutGlyph iconKey={shortcut.iconKey} />
              </span>
              <span
                className="text-[12px] font-medium whitespace-nowrap"
                style={{ color: 'var(--ink-secondary)' }}
              >
                {shortcut.label}
              </span>
            </button>
          ))}
        </nav>
      </section>

      {/* Balanced 2-Column Cards matching screenshot */}
      <section className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
        {/* Left: Your Impact card */}
        <div
          className="rounded-2xl border p-6 flex flex-col justify-between shadow-[0_2px_12px_rgba(26,45,28,0.04)]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div>
            <div
              className="text-[12px] font-semibold tracking-[0.02em]"
              style={{ color: 'var(--ink-muted)' }}
            >
              Your Impact
            </div>
            <div
              data-testid="hero-trees-planted"
              className="mt-2 text-[32px] font-bold tracking-[-0.02em] leading-[1.15] tabular-nums"
              style={{ color: 'var(--accent)' }}
            >
              {formatNumber(impact.treesPlanted)} Trees Planted
            </div>
            <p className="mt-1.5 text-[14px]" style={{ color: 'var(--ink-secondary)' }}>
              You have funded {formatNumber(impact.treesPlanted)} trees through web searches, blocked ads, and eco shopping.
            </p>
          </div>

          <div className="mt-6">
            <div className="flex items-center justify-between text-[12px] font-semibold mb-2 tabular-nums">
              <span style={{ color: 'var(--ink-muted)' }}>
                Ads to bonus tree: {formatNumber(impact.adsTowardNextTree)}/1,000
              </span>
              <span style={{ color: 'var(--ink)' }}>
                {impact.nextTreeProgressPercent}% to Tree {formatNumber(impact.treesPlanted + 1)}
              </span>
            </div>
            <div
              className="h-2.5 w-full rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--surface-muted)' }}
              role="progressbar"
              aria-valuenow={impact.nextTreeProgressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progress toward next planted tree"
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${impact.nextTreeProgressPercent}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>

            <button
              type="button"
              onClick={onOpenReceipts}
              className="mt-5 w-full h-[40px] rounded-xl border text-[13.5px] font-semibold transition-colors hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--ink)',
              }}
            >
              View Monthly Financial Receipts
            </button>
          </div>
        </div>

        {/* Right: Active Projects Map card */}
        <div
          className="rounded-2xl border p-6 flex flex-col justify-between shadow-[0_2px_12px_rgba(26,45,28,0.04)]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div
              className="text-[12px] font-semibold tracking-[0.02em]"
              style={{ color: 'var(--ink-muted)' }}
            >
              Active Projects
            </div>
            <span className="text-[12px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
              5 verified regions
            </span>
          </div>

          <WorldProjectsMap
            selectedProjectId={selectedProject?.id ?? null}
            onSelectProject={setSelectedProject}
            compact
          />
        </div>
      </section>

      {/* Quiet Tab Carbon & Ad-Block Summary Strip */}
      <section
        className="mt-16 pt-8 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="grid grid-cols-3 gap-6 sm:gap-10">
          <div>
            <div className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              Active tab footprint
            </div>
            <div className="mt-0.5 text-[16px] font-semibold font-mono tabular-nums">
              {formatCarbon(liveRatePerMin)}/min
            </div>
          </div>
          <div>
            <div className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              Hibernated tabs
            </div>
            <div className="mt-0.5 text-[16px] font-semibold tabular-nums">
              {hibernatedCount} · {settings.autoHibernateSeconds === 0 ? 'Auto off' : `${settings.autoHibernateSeconds}s rule`}
            </div>
          </div>
          <div>
            <div className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              Ads blocked
            </div>
            <div className="mt-0.5 text-[16px] font-semibold font-mono tabular-nums">
              {formatNumber(impact.totalAdsBlocked)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onSimulateAdBlocks(250)}
            className="text-[13px] font-medium px-3 py-2 rounded-lg transition-colors hover:bg-[var(--surface-muted)] whitespace-nowrap"
            style={{ color: 'var(--accent-ink)' }}
          >
            Simulate +250 ads
          </button>
          <button
            type="button"
            onClick={onOpenCarbonMonitor}
            className="text-[13px] font-semibold px-3.5 py-2 rounded-lg border transition-colors hover:bg-[var(--surface-subtle)] whitespace-nowrap"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--ink)',
            }}
          >
            Manage tabs
          </button>
        </div>
      </section>

      {/* Eco-Spotlight Feed (replaces clickbait news) */}
      <section className="mt-10 pt-8 border-t" style={{ borderColor: 'var(--border)' }}>
        <div className="flex items-baseline justify-between gap-4 mb-5">
          <div>
            <h2 className="text-[20px] font-bold tracking-[-0.015em]">
              Eco-Spotlight Feed
            </h2>
            <p className="text-[13.5px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
              Reforestation milestones, wildlife recovery, and grassroots climate wins.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('chrome://ecoshop')}
            className="text-[13px] font-medium hover:underline whitespace-nowrap shrink-0"
            style={{ color: 'var(--accent-ink)' }}
          >
            Explore EcoShop
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
          {SPOTLIGHT_STORIES.map((story) => (
            <article
              key={story.id}
              className="border-b pb-5 flex flex-col justify-between"
              style={{ borderColor: 'var(--border)' }}
            >
              <div>
                <div
                  className="flex items-center gap-1.5 text-[12px]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <span>{story.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{story.region}</span>
                  <span aria-hidden="true">·</span>
                  <span>{story.date}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveStory(story)}
                  className="mt-1.5 text-left text-[15.5px] font-semibold leading-[1.35] hover:text-[var(--accent-ink)] transition-colors focus-visible:outline-none focus-visible:underline"
                  style={{ color: 'var(--ink)' }}
                >
                  {story.title}
                </button>
                <p className="mt-1.5 text-[13.5px] leading-[1.55]" style={{ color: 'var(--ink-secondary)' }}>
                  {story.summary}
                </p>
              </div>
              <div className="mt-3 flex items-center justify-between text-[12px]">
                <span style={{ color: 'var(--ink-muted)' }}>
                  {story.source} · {story.readTime}
                </span>
                <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--accent-ink)' }}>
                  {story.metricValue}
                </span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Spotlight Reader Modal */}
      {activeStory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="spotlight-modal-title"
          onClick={() => setActiveStory(null)}
        >
          <div
            className="w-full max-w-[600px] max-h-[85vh] overflow-y-auto eco-scroll rounded-2xl border p-6 sm:p-7 shadow-xl animate-gentle-rise"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
                {activeStory.category} · {activeStory.region} · {activeStory.date}
              </div>
              <button
                type="button"
                onClick={() => setActiveStory(null)}
                aria-label="Close article"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--surface-subtle)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <h3 id="spotlight-modal-title" className="mt-2 text-[22px] font-bold leading-[1.25]">
              {activeStory.title}
            </h3>
            <div
              className="mt-4 py-3 border-y flex items-center justify-between text-[13px]"
              style={{ borderColor: 'var(--border)' }}
            >
              <span style={{ color: 'var(--ink-secondary)' }}>{activeStory.metricLabel}</span>
              <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--accent-ink)' }}>
                {activeStory.metricValue}
              </span>
            </div>
            <div className="mt-4 space-y-3.5 text-[14.5px] leading-[1.68]" style={{ color: 'var(--ink-secondary)' }}>
              {activeStory.body.map((paragraph, i) => (
                <p key={i}>{paragraph}</p>
              ))}
            </div>
            <div className="mt-6 flex items-center justify-between">
              <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                Source: {activeStory.source}
              </span>
              <button
                type="button"
                onClick={() => setActiveStory(null)}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-white transition-colors"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Done reading
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
