import { useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { RELEASE_CHANNELS } from '../data/ecoData';
import type { BrowserSettings, ReleaseChannel } from '../types';
import { ChannelLogo } from './ChannelLogo';

interface SettingsViewProps {
  settings: BrowserSettings;
  onUpdateSettings: (partial: Partial<BrowserSettings>) => void;
  onResetAllData: () => void;
}

export function SettingsView({
  settings,
  onUpdateSettings,
  onResetAllData,
}: SettingsViewProps) {
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  return (
    <main className="w-full max-w-[920px] mx-auto px-5 sm:px-8 py-8">
      <div className="pb-6 border-b" style={{ borderColor: 'var(--border)' }}>
        <h1 className="text-[28px] font-bold tracking-[-0.02em]">
          Browser Settings
        </h1>
        <p className="mt-1 text-[14.5px]" style={{ color: 'var(--ink-secondary)' }}>
          Choose your release channel, background tab hibernation delay, and sustainability privacy defaults.
        </p>
      </div>

      {/* Release Channels lineup */}
      <section className="mt-8">
        <h2 className="text-[18px] font-bold">Release Channels (Eco Lineup)</h2>
        <p className="mt-1 text-[13.5px]" style={{ color: 'var(--ink-secondary)' }}>
          Switch channels to preview how Chrome Eco, Chrome Sprout, and Chrome Seed look and feel across your browser chrome.
        </p>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
          {RELEASE_CHANNELS.map((channel) => {
            const active = settings.channel === channel.id;
            return (
              <button
                key={channel.id}
                type="button"
                onClick={() => onUpdateSettings({ channel: channel.id as ReleaseChannel })}
                aria-pressed={active}
                className="text-left rounded-2xl border p-5 flex flex-col justify-between transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: active ? channel.swatchAccent : 'var(--border)',
                  boxShadow: active ? `0 0 0 1px ${channel.swatchAccent}` : 'none',
                }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <ChannelLogo channel={channel.id} size={48} />
                    {active ? (
                      <span
                        className="inline-flex items-center gap-1 text-[12px] font-semibold"
                        style={{ color: channel.swatchAccent }}
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Active
                      </span>
                    ) : (
                      <span className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
                        {channel.tier}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-3 text-[17px] font-bold" style={{ color: 'var(--ink)' }}>
                    {channel.name}
                  </h3>
                  <div className="text-[12px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                    {channel.tier} · {channel.cadence}
                  </div>
                  <p className="mt-2.5 text-[13px] leading-[1.52]" style={{ color: 'var(--ink-secondary)' }}>
                    {channel.description}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t flex items-center gap-2 text-[11.5px] font-mono" style={{ borderColor: 'var(--border)', color: 'var(--ink-muted)' }}>
                  <span
                    className="w-3.5 h-3.5 rounded-full border"
                    style={{ backgroundColor: channel.swatchBg, borderColor: 'var(--border)' }}
                  />
                  <span>v{channel.version}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Carbon, hibernation & privacy toggles */}
      <section className="mt-10 pt-8 border-t space-y-5" style={{ borderColor: 'var(--border)' }}>
        <h2 className="text-[18px] font-bold">Sustainability & Privacy Controls</h2>

        <div
          className="rounded-xl border divide-y divide-[var(--border)]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          {/* Auto-hibernate timer */}
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-[14.5px] font-semibold">Auto-hibernate background tabs</div>
              <div className="text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
                Automatically sleep inactive tabs to cut estimated tab carbon emissions.
              </div>
            </div>
            <div
              className="inline-flex items-center gap-1 p-1 rounded-lg shrink-0 w-fit"
              style={{ backgroundColor: 'var(--surface-muted)' }}
              role="group"
              aria-label="Auto hibernate timeout"
            >
              {([30, 60, 120, 0] as const).map((sec) => {
                const active = settings.autoHibernateSeconds === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onUpdateSettings({ autoHibernateSeconds: sec })}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap"
                    style={{
                      backgroundColor: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--ink)' : 'var(--ink-secondary)',
                    }}
                  >
                    {sec === 0 ? 'Off' : `${sec}s`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Toggle helper */}
          {[
            {
              key: 'adBlockerEnabled' as const,
              title: 'Block tracking ads & plant trees',
              desc: 'Blocks invasive third-party trackers and plants 1 virtual tree for every 1,000 ads blocked.',
              checked: settings.adBlockerEnabled,
            },
            {
              key: 'ecoAdNetworkEnabled' as const,
              title: 'Privacy-safe climate-partner ads',
              desc: 'Allow lightweight, non-tracking partner ads in search results where 100% of net profits fund nonprofits.',
              checked: settings.ecoAdNetworkEnabled,
            },
            {
              key: 'greenBadgesEnabled' as const,
              title: 'Green Brand verification badges',
              desc: 'Display a leaf badge next to websites and stores verified for sustainability, B-Corp status, or carbon neutrality.',
              checked: settings.greenBadgesEnabled,
            },
          ].map((item) => (
            <div key={item.key} className="p-5 flex items-center justify-between gap-4">
              <div>
                <div className="text-[14.5px] font-semibold">{item.title}</div>
                <div className="text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
                  {item.desc}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={item.checked}
                aria-label={item.title}
                onClick={() => onUpdateSettings({ [item.key]: !item.checked })}
                className="relative w-11 h-6 rounded-full transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  backgroundColor: item.checked ? 'var(--accent)' : 'var(--border-strong)',
                }}
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform"
                  style={{
                    transform: item.checked ? 'translateX(20px)' : 'translateX(0)',
                  }}
                />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Keyboard shortcuts & reset */}
      <section className="mt-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-6 border-t" style={{ borderColor: 'var(--border)' }}>
        <div className="text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
          Shortcuts: <span className="font-mono">Ctrl/Cmd + T</span> new tab · <span className="font-mono">Ctrl/Cmd + L</span> focus address bar
        </div>

        <button
          type="button"
          onClick={() => setConfirmResetOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[13px] font-medium border transition-colors hover:bg-[var(--surface-subtle)] w-fit"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--ink)' }}
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Reset browser demo data
        </button>
      </section>

      {/* Reset confirmation modal */}
      {confirmResetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-dialog-title"
          onClick={() => setConfirmResetOpen(false)}
        >
          <div
            className="w-full max-w-[400px] rounded-2xl border p-6 shadow-xl"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="reset-dialog-title" className="text-[18px] font-bold">
              Reset Chrome Eco demo data?
            </h3>
            <p className="mt-2 text-[13.5px]" style={{ color: 'var(--ink-secondary)' }}>
              This restores the starting tree counter (1,248), tabs, blocked ads, and default Chrome Eco (Stable) settings.
            </p>
            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="flex-1 py-2 rounded-lg text-sm font-medium border hover:bg-[var(--surface-subtle)]"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetAllData();
                  setConfirmResetOpen(false);
                }}
                className="flex-1 py-2 rounded-lg text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Reset data
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
