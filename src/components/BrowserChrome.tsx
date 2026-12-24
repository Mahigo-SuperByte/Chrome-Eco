import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Leaf,
  Moon,
  MoreVertical,
  Plus,
  RotateCw,
  ShieldCheck,
  TreePine,
  X,
} from 'lucide-react';
import { RELEASE_CHANNELS } from '../data/ecoData';
import type { BrowserSettings, BrowserTab, EcoImpactState, ReleaseChannel } from '../types';
import { formatCarbon, formatCountdown, formatNumber } from '../utils/ecoEngine';
import { ChannelLogo } from './ChannelLogo';

interface BrowserChromeProps {
  tabs: BrowserTab[];
  activeTab: BrowserTab;
  omniboxValue: string;
  onOmniboxChange: (value: string) => void;
  onOmniboxSubmit: (value: string) => void;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: () => void;
  onBack: () => void;
  onForward: () => void;
  onReload: () => void;
  onNavigateInternal: (url: string) => void;
  onHibernateAllBackground: () => void;
  onSimulateAdBlocks: (count: number) => void;
  onChangeChannel: (channel: ReleaseChannel) => void;
  impact: EcoImpactState;
  settings: BrowserSettings;
  omniboxInputRef: React.RefObject<HTMLInputElement | null>;
}

export function BrowserChrome({
  tabs,
  activeTab,
  omniboxValue,
  onOmniboxChange,
  onOmniboxSubmit,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onBack,
  onForward,
  onReload,
  onNavigateInternal,
  onHibernateAllBackground,
  onSimulateAdBlocks,
  onChangeChannel,
  impact,
  settings,
  omniboxInputRef,
}: BrowserChromeProps) {
  const [shieldOpen, setShieldOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const shieldRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (shieldRef.current && !shieldRef.current.contains(event.target as Node)) {
        setShieldOpen(false);
      }
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShieldOpen(false);
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const canGoBack = activeTab.historyIndex > 0;
  const canGoForward = activeTab.historyIndex < activeTab.history.length - 1;
  const activeChannel =
    RELEASE_CHANNELS.find((c) => c.id === settings.channel) ?? RELEASE_CHANNELS[0];

  const liveCarbonRate = tabs
    .filter((t) => !t.isHibernated)
    .reduce((sum, t) => sum + t.carbonPerMin, 0);
  const hibernatedCount = tabs.filter((t) => t.isHibernated).length;
  const backgroundAwakeCount = tabs.filter((t) => t.id !== activeTab.id && !t.isHibernated).length;

  return (
    <header
      className="shrink-0 select-none border-b"
      style={{
        backgroundColor: 'var(--shell-strip)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Tab strip */}
      <div className="flex items-end gap-1.5 px-3 pt-2 min-h-[42px]">
        {/* Window controls matching browser frame */}
        <div
          className="hidden sm:flex items-center gap-1.5 pb-2.5 pr-2 shrink-0"
          aria-hidden="true"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-[#b5c2b2]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#b5c2b2]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#b5c2b2]" />
        </div>

        {/* Tab list */}
        <div
          role="tablist"
          aria-label="Open browser tabs"
          className="flex items-end gap-1 overflow-x-auto tab-strip-scroll flex-1 min-w-0"
        >
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            const remainingSeconds =
              settings.autoHibernateSeconds > 0
                ? settings.autoHibernateSeconds - tab.backgroundIdleSeconds
                : null;

            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                className="group relative flex items-center gap-1.5 h-[34px] min-w-[120px] max-w-[240px] flex-1 px-3 rounded-t-xl transition-colors duration-150 shrink-0"
                style={{
                  backgroundColor: isActive ? 'var(--shell-tab-active)' : 'transparent',
                  color: isActive
                    ? 'var(--ink)'
                    : tab.isHibernated
                      ? 'var(--ink-muted)'
                      : 'var(--ink-secondary)',
                }}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className="flex items-center gap-2 flex-1 min-w-0 text-left h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
                  title={
                    tab.isHibernated
                      ? `${tab.title} (Hibernated — click to wake)`
                      : `${tab.title} (${formatCarbon(tab.carbonPerMin)}/min)`
                  }
                >
                  {tab.isHibernated ? (
                    <Moon
                      className="w-3.5 h-3.5 shrink-0 opacity-75"
                      style={{ color: 'var(--ink-muted)' }}
                      aria-hidden="true"
                    />
                  ) : (
                    <Leaf
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: 'var(--accent)' }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="text-[12.5px] font-medium truncate">
                    {tab.title}
                  </span>
                  {!isActive && !tab.isHibernated && remainingSeconds !== null && remainingSeconds <= 20 && (
                    <span
                      className="ml-auto text-[10px] font-mono tabular-nums shrink-0 opacity-75"
                      aria-label={`Hibernating in ${formatCountdown(remainingSeconds)}`}
                    >
                      {formatCountdown(remainingSeconds)}
                    </span>
                  )}
                  {!isActive && tab.isHibernated && (
                    <span className="ml-auto text-[10px] shrink-0 opacity-75">
                      Zzz
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  aria-label={`Close tab ${tab.title}`}
                  className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 hover:bg-black/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={onNewTab}
            aria-label="Open new tab"
            className="mb-1 ml-0.5 w-7 h-7 rounded-full flex items-center justify-center shrink-0 hover:bg-[var(--shell-tab-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Channel name quiet label */}
        <button
          type="button"
          onClick={() => onNavigateInternal('chrome://settings')}
          className="hidden md:flex items-center gap-1.5 mb-1.5 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 hover:bg-black/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          style={{ color: 'var(--ink-secondary)' }}
          title="Switch release channel"
        >
          <span>{activeChannel.name}</span>
          <span aria-hidden="true" className="opacity-50">·</span>
          <span className="opacity-75">{activeChannel.tier}</span>
        </button>
      </div>

      {/* Navigation toolbar */}
      <div
        className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5"
        style={{ backgroundColor: 'var(--shell-toolbar)' }}
      >
        {/* History buttons */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onBack}
            disabled={!canGoBack}
            aria-label="Go back"
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-colors disabled:opacity-35 hover:bg-black/5 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onForward}
            disabled={!canGoForward}
            aria-label="Go forward"
            className="hidden sm:flex w-8 h-8 rounded-full items-center justify-center transition-colors disabled:opacity-35 hover:bg-black/5 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onReload}
            aria-label="Reload tab"
            className="hidden sm:flex w-8 h-8 rounded-full items-center justify-center transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            style={{ color: 'var(--ink-secondary)' }}
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Omnibox */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onOmniboxSubmit(omniboxValue);
          }}
          className="flex-1 min-w-0 flex items-center gap-2 h-[34px] px-3 rounded-full border transition-colors focus-within:bg-white focus-within:border-[var(--accent)]"
          style={{
            backgroundColor: 'var(--shell-omnibox)',
            borderColor: 'transparent',
          }}
        >
          <span
            className="flex items-center justify-center shrink-0"
            title={
              activeTab.isGreenVerified
                ? activeTab.greenBadgeLabel ?? 'Verified Sustainable'
                : 'Eco protection active'
            }
          >
            <Leaf className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          </span>
          <input
            ref={omniboxInputRef}
            type="text"
            value={omniboxValue}
            onChange={(e) => onOmniboxChange(e.target.value)}
            aria-label="Address and eco search bar"
            placeholder="Search the web to plant trees or enter URL"
            className="w-full min-w-0 bg-transparent text-[13px] outline-none placeholder:text-[var(--ink-muted)]"
            style={{ color: 'var(--ink)' }}
          />
          {settings.greenBadgesEnabled && activeTab.isGreenVerified && activeTab.kind === 'webpage' && (
            <span
              className="hidden sm:inline text-[11px] font-medium whitespace-nowrap shrink-0"
              style={{ color: 'var(--accent-ink)' }}
            >
              {activeTab.greenBadgeLabel ?? 'Verified Green'}
            </span>
          )}
        </form>

        {/* Right utility actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Eco Shield popover trigger */}
          <div className="relative" ref={shieldRef}>
            <button
              type="button"
              onClick={() => {
                setShieldOpen((prev) => !prev);
                setMenuOpen(false);
              }}
              aria-label="Open carbon and ad blocker controls"
              aria-expanded={shieldOpen}
              className="w-8 h-8 rounded-full flex items-center justify-center transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{ color: 'var(--ink-secondary)' }}
            >
              <ShieldCheck className="w-4 h-4" />
            </button>

            {shieldOpen && (
              <div
                className="absolute right-0 top-10 z-50 w-[304px] rounded-xl border shadow-lg p-4 animate-gentle-rise"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--ink)',
                }}
              >
                <div className="flex items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
                  <div>
                    <div className="text-sm font-semibold">Tab Carbon & Ad Shield</div>
                    <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                      {hibernatedCount} hibernated · {backgroundAwakeCount} awake in background
                    </div>
                  </div>
                  <span className="text-xs font-mono font-medium tabular-nums" style={{ color: 'var(--accent-ink)' }}>
                    {formatCarbon(liveCarbonRate)}/m
                  </span>
                </div>

                <div className="py-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--ink-secondary)' }}>Ads blocked toward next tree</span>
                    <span className="font-mono font-medium tabular-nums">
                      {formatNumber(impact.adsTowardNextTree)} / 1,000
                    </span>
                  </div>
                  <div
                    className="h-2 w-full rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--surface-muted)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${(impact.adsTowardNextTree / 1000) * 100}%`,
                        backgroundColor: 'var(--accent)',
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span style={{ color: 'var(--ink-secondary)' }}>CO₂e saved by hibernation</span>
                    <span className="font-mono font-medium tabular-nums" style={{ color: 'var(--accent-ink)' }}>
                      {formatCarbon(impact.totalCarbonSavedGrams)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
                  <button
                    type="button"
                    onClick={() => {
                      onHibernateAllBackground();
                    }}
                    disabled={backgroundAwakeCount === 0}
                    className="w-full py-2 px-3 rounded-lg text-xs font-medium border transition-colors disabled:opacity-45 hover:bg-[var(--surface-subtle)]"
                    style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                  >
                    Hibernate background tabs ({backgroundAwakeCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => onSimulateAdBlocks(250)}
                    className="w-full py-2 px-3 rounded-lg text-xs font-medium transition-colors hover:opacity-90"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-ink)' }}
                  >
                    Block 250 tracker ads (demo)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShieldOpen(false);
                      onNavigateInternal('chrome://carbon');
                    }}
                    className="w-full py-1.5 text-xs font-medium underline-offset-2 hover:underline"
                    style={{ color: 'var(--accent-ink)' }}
                  >
                    Open Tab Carbon Monitor
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Tree Counter chip matching screenshot */}
          <button
            type="button"
            onClick={() => onNavigateInternal('chrome://receipts')}
            aria-label={`${formatNumber(impact.treesPlanted)} trees planted. Open monthly financial receipts`}
            className="flex items-center gap-1.5 h-[30px] px-3 rounded-full text-[12.5px] font-semibold tabular-nums whitespace-nowrap shrink-0 transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-ink)',
            }}
          >
            <TreePine className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <span>{formatNumber(impact.treesPlanted)} Trees</span>
          </button>

          {/* Profile & Channel menu */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => {
                setMenuOpen((prev) => !prev);
                setShieldOpen(false);
              }}
              aria-label="Open browser menu and release channels"
              aria-expanded={menuOpen}
              className="w-8 h-8 rounded-full flex items-center justify-center transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{ color: 'var(--ink-secondary)' }}
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div
                className="absolute right-0 top-10 z-50 w-[260px] rounded-xl border shadow-lg py-2 animate-gentle-rise"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--ink)',
                }}
              >
                <div className="px-3 py-1.5 text-[11px] font-semibold" style={{ color: 'var(--ink-muted)' }}>
                  Chrome Eco Pages
                </div>
                {[
                  { label: 'New Tab', url: 'chrome://newtab' },
                  { label: 'Tab Carbon & Hibernation', url: 'chrome://carbon' },
                  { label: 'Website Mirrors', url: 'chrome://mirrors' },
                  { label: 'Monthly Financial Receipts', url: 'chrome://receipts' },
                  { label: 'EcoShop Tree-Back', url: 'chrome://ecoshop' },
                  { label: 'Settings', url: 'chrome://settings' },
                ].map((item) => (
                  <button
                    key={item.url}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onNavigateInternal(item.url);
                    }}
                    className="w-full text-left px-3 py-2 text-xs font-medium hover:bg-[var(--surface-subtle)] transition-colors"
                  >
                    {item.label}
                  </button>
                ))}

                <div className="my-1.5 border-t" style={{ borderColor: 'var(--border)' }} />
                <div className="px-3 py-1.5 text-[11px] font-semibold" style={{ color: 'var(--ink-muted)' }}>
                  Release Channel
                </div>
                {RELEASE_CHANNELS.map((channel) => {
                  const selected = settings.channel === channel.id;
                  return (
                    <button
                      key={channel.id}
                      type="button"
                      onClick={() => {
                        onChangeChannel(channel.id);
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[var(--surface-subtle)] transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <ChannelLogo channel={channel.id} size={18} />
                        <span className="font-medium">{channel.name}</span>
                        <span style={{ color: 'var(--ink-muted)' }}>· {channel.tier}</span>
                      </span>
                      {selected && <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
