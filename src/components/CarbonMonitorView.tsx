import { Moon, Play, ShieldCheck, TreePine } from 'lucide-react';
import type { BrowserSettings, BrowserTab, EcoImpactState } from '../types';
import { formatCarbon, formatCountdown, formatNumber } from '../utils/ecoEngine';

interface CarbonMonitorViewProps {
  tabs: BrowserTab[];
  activeTabId: string;
  impact: EcoImpactState;
  settings: BrowserSettings;
  onSelectTab: (tabId: string) => void;
  onHibernateTab: (tabId: string) => void;
  onWakeTab: (tabId: string) => void;
  onHibernateAllBackground: () => void;
  onUpdateTimeout: (timeout: 30 | 60 | 120 | 0) => void;
  onSimulateAdBlocks: (count: number) => void;
}

export function CarbonMonitorView({
  tabs,
  activeTabId,
  impact,
  settings,
  onSelectTab,
  onHibernateTab,
  onWakeTab,
  onHibernateAllBackground,
  onUpdateTimeout,
  onSimulateAdBlocks,
}: CarbonMonitorViewProps) {
  const totalLiveRate = tabs
    .filter((t) => !t.isHibernated)
    .reduce((sum, t) => sum + t.carbonPerMin, 0);
  const hibernatedCount = tabs.filter((t) => t.isHibernated).length;
  const awakeBackgroundCount = tabs.filter((t) => t.id !== activeTabId && !t.isHibernated).length;

  return (
    <main className="w-full max-w-[1040px] mx-auto px-5 sm:px-8 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b" style={{ borderColor: 'var(--border)' }}>
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">
            Tab Carbon & Hibernation
          </h1>
          <p className="mt-1 text-[14.5px]" style={{ color: 'var(--ink-secondary)' }}>
            Tracks estimated CO₂e per open tab, automatically hibernates idle background tabs, and plants 1 tree per 1,000 ads blocked.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onHibernateAllBackground}
            disabled={awakeBackgroundCount === 0}
            className="px-4 py-2 rounded-lg text-[13px] font-semibold border transition-colors disabled:opacity-45 hover:bg-[var(--surface-subtle)] whitespace-nowrap"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--ink)',
            }}
          >
            Hibernate background ({awakeBackgroundCount})
          </button>
          <button
            type="button"
            onClick={() => onSimulateAdBlocks(250)}
            className="px-4 py-2 rounded-lg text-[13px] font-semibold text-white transition-colors whitespace-nowrap"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Block 250 ads (demo)
          </button>
        </div>
      </div>

      {/* Top 4 metrics row */}
      <section className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Current burn rate',
            value: `${formatCarbon(totalLiveRate)}/m`,
            sub: `${tabs.length - hibernatedCount} active ${tabs.length - hibernatedCount === 1 ? 'tab' : 'tabs'}`,
          },
          {
            label: 'CO₂e saved sleeping',
            value: formatCarbon(impact.totalCarbonSavedGrams),
            sub: `${hibernatedCount} ${hibernatedCount === 1 ? 'tab' : 'tabs'} hibernated now`,
          },
          {
            label: 'Total ads blocked',
            value: formatNumber(impact.totalAdsBlocked),
            sub: `${formatNumber(impact.treesFromAds)} trees planted from ads`,
          },
          {
            label: 'Auto-hibernate rule',
            value: settings.autoHibernateSeconds === 0 ? 'Off' : `${settings.autoHibernateSeconds}s`,
            sub: 'Background idle threshold',
          },
        ].map((metric) => (
          <div
            key={metric.label}
            className="rounded-xl border p-4"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              {metric.label}
            </div>
            <div className="mt-1 text-[22px] font-bold font-mono tabular-nums tracking-[-0.02em]">
              {metric.value}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
              {metric.sub}
            </div>
          </div>
        ))}
      </section>

      {/* Ad-block tree threshold + auto-hibernate timer selector */}
      <section className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div
          className="rounded-xl border p-5"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <h2 className="text-[15px] font-semibold">1,000 Blocked Ads = 1 Virtual Tree</h2>
            </div>
            <span className="font-mono text-[13px] font-semibold tabular-nums" style={{ color: 'var(--accent-ink)' }}>
              {formatNumber(impact.adsTowardNextTree)} / 1,000
            </span>
          </div>
          <div
            className="mt-3 h-2.5 w-full rounded-full overflow-hidden"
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
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px]" style={{ color: 'var(--ink-secondary)' }}>
            <span>
              {formatNumber(1000 - impact.adsTowardNextTree)} more blocked ads plant your next tree.
            </span>
            <button
              type="button"
              onClick={() => onSimulateAdBlocks(1000)}
              className="font-semibold underline underline-offset-2"
              style={{ color: 'var(--accent-ink)' }}
            >
              Simulate +1,000 ads
            </button>
          </div>
        </div>

        <div
          className="rounded-xl border p-5 flex flex-col justify-between"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex items-center gap-2">
            <TreePine className="w-4 h-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 className="text-[15px] font-semibold">Background Hibernation Timer</h2>
          </div>
          <div
            className="mt-3 inline-flex items-center gap-1 p-1 rounded-lg w-fit"
            style={{ backgroundColor: 'var(--surface-muted)' }}
            role="group"
            aria-label="Select auto-hibernate delay"
          >
            {([30, 60, 120, 0] as const).map((option) => {
              const selected = settings.autoHibernateSeconds === option;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => onUpdateTimeout(option)}
                  className="px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap"
                  style={{
                    backgroundColor: selected ? 'var(--surface)' : 'transparent',
                    color: selected ? 'var(--ink)' : 'var(--ink-secondary)',
                  }}
                >
                  {option === 0 ? 'Disabled' : `${option}s`}
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-[12.5px]" style={{ color: 'var(--ink-secondary)' }}>
            Inactive background tabs pause memory and script emissions automatically when the countdown hits zero.
          </p>
        </div>
      </section>

      {/* Open tabs table */}
      <section
        className="mt-6 rounded-xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
          <h2 className="text-[15px] font-semibold">Open Tabs ({tabs.length})</h2>
          <span className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
            Updates every second
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr
                className="border-b text-[12px]"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--ink-muted)',
                }}
              >
                <th className="py-2.5 px-5 font-medium">Tab</th>
                <th className="py-2.5 px-4 font-medium">State</th>
                <th className="py-2.5 px-4 font-medium text-right">Burn Rate</th>
                <th className="py-2.5 px-4 font-medium text-right">Session CO₂e</th>
                <th className="py-2.5 px-4 font-medium text-right">Data</th>
                <th className="py-2.5 px-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {tabs.map((tab, idx) => {
                const isActive = tab.id === activeTabId;
                const remaining =
                  settings.autoHibernateSeconds > 0
                    ? settings.autoHibernateSeconds - tab.backgroundIdleSeconds
                    : null;

                return (
                  <tr
                    key={tab.id}
                    className={`hover:bg-[var(--surface-subtle)]/60 transition-colors ${idx > 0 ? 'border-t' : ''}`}
                    style={idx > 0 ? { borderColor: 'var(--border)' } : undefined}
                  >
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => onSelectTab(tab.id)}
                        className="text-left group"
                      >
                        <div className="font-semibold group-hover:text-[var(--accent-ink)]">
                          {tab.title}
                        </div>
                        <div className="text-[11.5px] font-mono truncate max-w-[260px]" style={{ color: 'var(--ink-muted)' }}>
                          {tab.url}
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isActive ? (
                        <span className="font-medium" style={{ color: 'var(--accent-ink)' }}>
                          Active tab
                        </span>
                      ) : tab.isHibernated ? (
                        <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--ink-muted)' }}>
                          <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                          Hibernated · saved {formatCarbon(tab.savedCarbonGrams)}
                        </span>
                      ) : (
                        <span className="font-mono tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                          {remaining !== null
                            ? `Sleeping in ${formatCountdown(remaining)}`
                            : 'Background (awake)'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {tab.isHibernated ? (
                        <span style={{ color: 'var(--accent-ink)' }}>0.00 g/m</span>
                      ) : (
                        `${tab.carbonPerMin.toFixed(2)} g/m`
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCarbon(tab.totalCarbonGrams)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {tab.dataTransferredMb.toFixed(2)} MB
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      {isActive ? (
                        <span className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
                          In view
                        </span>
                      ) : tab.isHibernated ? (
                        <button
                          type="button"
                          onClick={() => onWakeTab(tab.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold hover:bg-[var(--surface-muted)]"
                          style={{ color: 'var(--accent-ink)' }}
                        >
                          <Play className="w-3 h-3" aria-hidden="true" />
                          Wake
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onHibernateTab(tab.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border hover:bg-[var(--surface-muted)]"
                          style={{ borderColor: 'var(--border)', color: 'var(--ink)' }}
                        >
                          <Moon className="w-3 h-3" aria-hidden="true" />
                          Hibernate
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
