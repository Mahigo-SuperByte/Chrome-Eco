import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserChrome } from './components/BrowserChrome';
import { CarbonMonitorView } from './components/CarbonMonitorView';
import { EcoShopView } from './components/EcoShopView';
import { MirrorsView } from './components/MirrorsView';
import { NewTabView } from './components/NewTabView';
import { ReceiptsView } from './components/ReceiptsView';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';
import { WebPageView } from './components/WebPageView';
import { INITIAL_IMPACT, RELEASE_CHANNELS, SEARCH_CORPUS } from './data/ecoData';
import type { MirrorSnapshotMeta } from './utils/mirrorUtils';
import type {
  BrowserSettings,
  BrowserTab,
  EcoImpactState,
  EcoStore,
  HistoryEntry,
  ReleaseChannel,
} from './types';
import {
  SEARCH_TREE_PROGRESS_STEP,
  applyAdBlocks,
  applyTreeProgress,
  estimateTabCarbonPerMin,
  extractDomain,
  formatNumber,
  hibernateTabRecord,
  parseOmniboxInput,
  tickBrowserTabs,
  wakeTabRecord,
} from './utils/ecoEngine';

const STORAGE_KEY = 'chrome-eco-state-v1';

const DEFAULT_SETTINGS: BrowserSettings = {
  channel: 'eco',
  autoHibernateSeconds: 30,
  ecoAdNetworkEnabled: true,
  greenBadgesEnabled: true,
  adBlockerEnabled: true,
};

function createTab(
  id: string,
  entry: HistoryEntry,
  adBlockerEnabled: boolean,
  overrides: Partial<BrowserTab> = {},
): BrowserTab {
  return {
    id,
    title: entry.title,
    url: entry.url,
    kind: entry.kind,
    query: entry.query,
    history: [entry],
    historyIndex: 0,
    carbonPerMin: estimateTabCarbonPerMin(entry.url, adBlockerEnabled),
    totalCarbonGrams: 0,
    savedCarbonGrams: 0,
    dataTransferredMb: entry.kind === 'newtab' ? 0.18 : 0.72,
    adsBlocked: 0,
    isHibernated: false,
    backgroundIdleSeconds: 0,
    activeSeconds: 0,
    isGreenVerified: true,
    greenBadgeLabel: entry.url.startsWith('eco://') ? 'Chrome Eco Built-in' : 'Verified Sustainable',
    domain: extractDomain(entry.url),
    ...overrides,
  };
}

function createInitialTabs(adBlockerEnabled: boolean): BrowserTab[] {
  return [
    createTab('tab-home', { url: 'eco://newtab', title: 'New Tab', kind: 'newtab' }, adBlockerEnabled, {
      totalCarbonGrams: 0.08,
      activeSeconds: 18,
    }),
    createTab(
      'tab-wiki',
      { url: 'https://en.wikipedia.org/wiki/Reforestation', title: 'Reforestation — Wikipedia', kind: 'webpage' },
      adBlockerEnabled,
      {
        totalCarbonGrams: 0.42,
        backgroundIdleSeconds: 16,
        adsBlocked: 4,
        dataTransferredMb: 0.94,
        greenBadgeLabel: 'Green-hosted',
      },
    ),
  ];
}

interface PersistedState {
  tabs: BrowserTab[];
  activeTabId: string;
  impact: EcoImpactState;
  settings: BrowserSettings;
}

function loadInitialState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (parsed.tabs && parsed.tabs.length > 0 && parsed.impact && parsed.settings) {
        const migrateUrl = (u: string) => u.replace(/^chrome:\/\//i, 'eco://');
        const migratedTabs = parsed.tabs.map((t) => ({
          ...t,
          url: migrateUrl(t.url),
          history: Array.isArray(t.history)
            ? t.history.map((h) => ({ ...h, url: migrateUrl(h.url) }))
            : t.history,
        }));
        const activeExists = migratedTabs.some((t) => t.id === parsed.activeTabId);
        return {
          tabs: migratedTabs,
          activeTabId: activeExists ? (parsed.activeTabId as string) : migratedTabs[0].id,
          impact: parsed.impact,
          settings: { ...DEFAULT_SETTINGS, ...parsed.settings },
        };
      }
    }
  } catch {
    // Ignore storage parse failures and fall back to defaults
  }

  return {
    tabs: createInitialTabs(true),
    activeTabId: 'tab-home',
    impact: INITIAL_IMPACT,
    settings: DEFAULT_SETTINGS,
  };
}

export default function App() {
  const initialRef = useRef<PersistedState | null>(null);
  if (!initialRef.current) {
    initialRef.current = loadInitialState();
  }

  const [tabs, setTabs] = useState<BrowserTab[]>(initialRef.current.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(initialRef.current.activeTabId);
  const [impact, setImpact] = useState<EcoImpactState>(initialRef.current.impact);
  const [settings, setSettings] = useState<BrowserSettings>(initialRef.current.settings);
  const [omniboxValue, setOmniboxValue] = useState<string>(
    () =>
      initialRef.current?.tabs.find((t) => t.id === initialRef.current?.activeTabId)?.url ??
      'eco://newtab',
  );
  const [toast, setToast] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const omniboxInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [activeMirrorsByTab, setActiveMirrorsByTab] = useState<Record<string, MirrorSnapshotMeta>>({});

  const setActiveMirrorForTab = useCallback((tabId: string, mirror: MirrorSnapshotMeta | null) => {
    setActiveMirrorsByTab((prev) => {
      if (!mirror) {
        if (!(tabId in prev)) return prev;
        const next = { ...prev };
        delete next[tabId];
        return next;
      }
      return { ...prev, [tabId]: mirror };
    });
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  // Persist to localStorage
  useEffect(() => {
    try {
      const payload: PersistedState = { tabs, activeTabId, impact, settings };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }, [tabs, activeTabId, impact, settings]);

  // Keep document title & channel data attribute synchronized
  useEffect(() => {
    const channelCfg = RELEASE_CHANNELS.find((c) => c.id === settings.channel) ?? RELEASE_CHANNELS[0];
    document.documentElement.setAttribute('data-channel', settings.channel);
    document.title = `${channelCfg.name} — The browser that plants forests`;
  }, [settings.channel]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  // Keep omnibox synced when active tab URL changes
  useEffect(() => {
    if (activeTab) {
      setOmniboxValue(activeTab.url);
    }
  }, [activeTab?.id, activeTab?.url]);

  // 1-second timer driving live tab carbon tracking & 30s background hibernation
  useEffect(() => {
    const timer = window.setInterval(() => {
      setTabs((currentTabs) => {
        const result = tickBrowserTabs(
          currentTabs,
          activeTabId,
          settings.autoHibernateSeconds,
          1,
          Date.now(),
        );
        if (result.carbonSavedDeltaGrams > 0) {
          setImpact((prev) => ({
            ...prev,
            totalCarbonSavedGrams: prev.totalCarbonSavedGrams + result.carbonSavedDeltaGrams,
          }));
        }
        if (result.newlyHibernatedTabs.length > 0) {
          const names = result.newlyHibernatedTabs.map((t) => t.title).join(', ');
          showToast(`Hibernated ${names} to save carbon emissions`);
        }
        return result.tabs;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [activeTabId, settings.autoHibernateSeconds, showToast]);

  const creditAdBlocks = useCallback(
    (count: number, sourceLabel?: string) => {
      if (count <= 0) return;
      setImpact((prev) => {
        const update = applyAdBlocks(prev.totalAdsBlocked, count);
        const nextTreesPlanted = prev.treesPlanted + update.newlyPlantedTrees;
        const nextTreesFromAds = prev.treesFromAds + update.newlyPlantedTrees;

        if (update.newlyPlantedTrees > 0) {
          showToast(
            `Blocked ${formatNumber(update.totalAdsBlocked)} ads — planted ${update.newlyPlantedTrees} virtual ${update.newlyPlantedTrees === 1 ? 'tree' : 'trees'}!`,
          );
        } else if (sourceLabel) {
          showToast(`${sourceLabel}: blocked ${count} tracker ads`);
        }

        return {
          ...prev,
          totalAdsBlocked: update.totalAdsBlocked,
          adsTowardNextTree: update.adsTowardNextTree,
          treesPlanted: nextTreesPlanted,
          treesFromAds: nextTreesFromAds,
          recentEvents:
            update.newlyPlantedTrees > 0
              ? [
                  {
                    id: `ev-${Date.now()}`,
                    timestamp: 'Just now',
                    kind: 'tree_ads' as const,
                    label: `${update.newlyPlantedTrees} virtual ${update.newlyPlantedTrees === 1 ? 'tree' : 'trees'} planted from ad blocks`,
                    detail: `Reached ${formatNumber(update.totalAdsBlocked)} tracker ads blocked`,
                  },
                  ...prev.recentEvents,
                ].slice(0, 8)
              : prev.recentEvents,
        };
      });
    },
    [showToast],
  );

  const navigateActiveTab = useCallback(
    (
      entry: HistoryEntry,
      options?: { adsBlockedOnLoad?: number; isGreenVerified?: boolean; badgeLabel?: string; isSearch?: boolean },
    ) => {
      const adsBlockedOnLoad = settings.adBlockerEnabled ? (options?.adsBlockedOnLoad ?? 6) : 0;

      setTabs((prevTabs) =>
        prevTabs.map((tab) => {
          if (tab.id !== activeTabId) return tab;
          const truncatedHistory = tab.history.slice(0, tab.historyIndex + 1);
          const nextHistory = [...truncatedHistory, entry];
          const knownGreen = SEARCH_CORPUS.find((s) => entry.url.includes(s.domain));

          return {
            ...tab,
            title: entry.title,
            url: entry.url,
            kind: entry.kind,
            query: entry.query,
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
            carbonPerMin: estimateTabCarbonPerMin(entry.url, settings.adBlockerEnabled),
            adsBlocked: tab.adsBlocked + adsBlockedOnLoad,
            isHibernated: false,
            backgroundIdleSeconds: 0,
            isGreenVerified:
              options?.isGreenVerified ??
              knownGreen?.isGreenVerified ??
              entry.url.startsWith('eco://'),
            greenBadgeLabel:
              options?.badgeLabel ??
              knownGreen?.greenBadgeLabel ??
              (entry.url.startsWith('eco://') ? 'Chrome Eco Built-in' : 'Eco Shield Protected'),
            domain: extractDomain(entry.url),
          };
        }),
      );

      if (options?.isSearch) {
        setImpact((prev) => {
          const progress = applyTreeProgress(
            prev.treesPlanted,
            prev.nextTreeProgressPercent,
            SEARCH_TREE_PROGRESS_STEP,
          );
          const adUpdate = settings.adBlockerEnabled
            ? applyAdBlocks(prev.totalAdsBlocked, 14)
            : { totalAdsBlocked: prev.totalAdsBlocked, adsTowardNextTree: prev.adsTowardNextTree, newlyPlantedTrees: 0 };

          const totalNewTrees = progress.newlyPlantedTrees + adUpdate.newlyPlantedTrees;
          if (totalNewTrees > 0) {
            showToast(`Tree ${formatNumber(prev.treesPlanted + totalNewTrees)} planted from your eco search!`);
          }

          return {
            ...prev,
            treesPlanted: progress.treesPlanted + adUpdate.newlyPlantedTrees,
            nextTreeProgressPercent: progress.nextTreeProgressPercent,
            totalSearches: prev.totalSearches + 1,
            totalAdsBlocked: adUpdate.totalAdsBlocked,
            adsTowardNextTree: adUpdate.adsTowardNextTree,
            treesFromAds: prev.treesFromAds + adUpdate.newlyPlantedTrees,
          };
        });
      } else if (adsBlockedOnLoad > 0) {
        creditAdBlocks(adsBlockedOnLoad);
      }
    },
    [activeTabId, settings.adBlockerEnabled, creditAdBlocks, showToast],
  );

  const openUrlInNewTab = useCallback(
    (
      url: string,
      title?: string,
      adsBlockedOnLoad: number = 0,
      isGreenVerified?: boolean,
      badgeLabel?: string,
    ) => {
      const domain = extractDomain(url);
      const knownGreen = SEARCH_CORPUS.find((s) => url.includes(s.domain));
      const newId = `tab-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const newTab = createTab(
        newId,
        {
          url,
          title: title || domain,
          kind: 'webpage',
        },
        settings.adBlockerEnabled,
        {
          adsBlocked: settings.adBlockerEnabled ? adsBlockedOnLoad : 0,
          isGreenVerified: isGreenVerified ?? knownGreen?.isGreenVerified ?? false,
          greenBadgeLabel: badgeLabel ?? knownGreen?.greenBadgeLabel,
          domain,
        },
      );
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newId);
      if (settings.adBlockerEnabled && adsBlockedOnLoad > 0) {
        creditAdBlocks(adsBlockedOnLoad);
      }
    },
    [settings.adBlockerEnabled, creditAdBlocks],
  );

  const openMirrorInNewTab = useCallback(
    (mirror: MirrorSnapshotMeta) => {
      const newId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newTab = createTab(
        newId,
        {
          url: mirror.finalUrl,
          title: `${mirror.title} (Mirror)`,
          kind: 'webpage',
        },
        settings.adBlockerEnabled,
        {
          adsBlocked: 0,
          isGreenVerified: false,
          greenBadgeLabel: 'Eco Shield Protected',
          domain: mirror.domain,
        },
      );
      setActiveMirrorsByTab((prev) => ({ ...prev, [newId]: mirror }));
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newId);
    },
    [settings.adBlockerEnabled],
  );

  const handleUpdateTabMeta = useCallback(
    (tabId: string, realTitle: string, adsBlockedFromPage: number) => {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId
            ? {
                ...t,
                title: realTitle || t.title,
                adsBlocked: t.adsBlocked + (settings.adBlockerEnabled ? adsBlockedFromPage : 0),
              }
            : t,
        ),
      );
      if (settings.adBlockerEnabled && adsBlockedFromPage > 0) {
        creditAdBlocks(adsBlockedFromPage);
      }
    },
    [settings.adBlockerEnabled, creditAdBlocks],
  );

  const handleOmniboxSubmit = useCallback(
    (rawValue: string) => {
      const parsed = parseOmniboxInput(rawValue);
      if (parsed.kind === 'webpage') {
        openUrlInNewTab(parsed.url, parsed.title);
        return;
      }
      navigateActiveTab(
        {
          url: parsed.url,
          title: parsed.title,
          kind: parsed.kind,
          query: parsed.query,
        },
        {
          isSearch: parsed.kind === 'search',
          adsBlockedOnLoad: 0,
        },
      );
    },
    [navigateActiveTab, openUrlInNewTab],
  );

  const handleNewTab = useCallback(() => {
    const newId = `tab-${Date.now()}`;
    const tab = createTab(
      newId,
      { url: 'eco://newtab', title: 'New Tab', kind: 'newtab' },
      settings.adBlockerEnabled,
    );
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(newId);
  }, [settings.adBlockerEnabled]);

  // Keyboard shortcuts: Cmd/Ctrl+T, Cmd/Ctrl+L
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        omniboxInputRef.current?.focus();
        omniboxInputRef.current?.select();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        handleNewTab();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewTab]);

  const handleSelectTab = (tabId: string) => {
    setActiveTabId(tabId);
    setTabs((prev) =>
      prev.map((tab) => (tab.id === tabId ? wakeTabRecord(tab) : tab)),
    );
  };

  const handleCloseTab = (tabId: string) => {
    setTabs((prev) => {
      if (prev.length === 1) {
        const fresh = createTab(
          `tab-${Date.now()}`,
          { url: 'eco://newtab', title: 'New Tab', kind: 'newtab' },
          settings.adBlockerEnabled,
        );
        setActiveTabId(fresh.id);
        return [fresh];
      }
      const idx = prev.findIndex((t) => t.id === tabId);
      const remaining = prev.filter((t) => t.id !== tabId);
      if (tabId === activeTabId) {
        const nextActive = remaining[Math.max(0, idx - 1)] ?? remaining[0];
        setActiveTabId(nextActive.id);
      }
      return remaining;
    });
  };

  const handleBack = () => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTabId || tab.historyIndex <= 0) return tab;
        const nextIdx = tab.historyIndex - 1;
        const entry = tab.history[nextIdx];
        return {
          ...tab,
          historyIndex: nextIdx,
          url: entry.url,
          title: entry.title,
          kind: entry.kind,
          query: entry.query,
          carbonPerMin: estimateTabCarbonPerMin(entry.url, settings.adBlockerEnabled),
          domain: extractDomain(entry.url),
        };
      }),
    );
  };

  const handleForward = () => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTabId || tab.historyIndex >= tab.history.length - 1) return tab;
        const nextIdx = tab.historyIndex + 1;
        const entry = tab.history[nextIdx];
        return {
          ...tab,
          historyIndex: nextIdx,
          url: entry.url,
          title: entry.title,
          kind: entry.kind,
          query: entry.query,
          carbonPerMin: estimateTabCarbonPerMin(entry.url, settings.adBlockerEnabled),
          domain: extractDomain(entry.url),
        };
      }),
    );
  };

  const handleReload = () => {
    setReloadNonce((n) => n + 1);
    if (activeTab.kind === 'webpage') {
      showToast('Refetching live website...');
    } else {
      showToast('Tab refreshed');
    }
  };

  const handleHibernateAllBackground = () => {
    let newlyCount = 0;
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTabId && !tab.isHibernated) {
          newlyCount += 1;
          return hibernateTabRecord(tab, Date.now());
        }
        return tab;
      }),
    );
    if (newlyCount > 0) {
      showToast(`Hibernated ${newlyCount} background ${newlyCount === 1 ? 'tab' : 'tabs'}`);
    }
  };

  const handleLogEcoShopPurchase = (store: EcoStore, amountUsd: number) => {
    const trees = Math.max(1, Math.round((amountUsd / 100) * store.treesPerHundredUsd));
    const plasticKg = store.plasticGramsPerPurchase / 1000;
    const commission = (amountUsd * store.commissionRatePercent) / 100;

    setImpact((prev) => ({
      ...prev,
      treesPlanted: prev.treesPlanted + trees,
      treesFromShopping: prev.treesFromShopping + trees,
      oceanPlasticKgRemoved: Number((prev.oceanPlasticKgRemoved + plasticKg).toFixed(2)),
      ecoShopOrdersCount: prev.ecoShopOrdersCount + 1,
      ecoShopCommissionTotalUsd: Number((prev.ecoShopCommissionTotalUsd + commission).toFixed(2)),
      recentEvents: [
        {
          id: `ev-${Date.now()}`,
          timestamp: 'Just now',
          kind: 'tree_shop' as const,
          label: `${trees} trees + ${store.plasticGramsPerPurchase}g plastic funded`,
          detail: `Tree-Back order at ${store.name}`,
        },
        ...prev.recentEvents,
      ].slice(0, 8),
    }));

    showToast(`${store.name} order logged: +${trees} trees & ${store.plasticGramsPerPurchase}g ocean plastic removed`);
  };

  const handleOpenStoreTab = (store: EcoStore) => {
    const newId = `tab-${Date.now()}`;
    const newTab = createTab(
      newId,
      { url: `https://${store.domain}`, title: store.name, kind: 'webpage' },
      settings.adBlockerEnabled,
      {
        adsBlocked: 9,
        isGreenVerified: true,
        greenBadgeLabel: store.certification.split('·')[0].trim(),
      },
    );
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newId);
    creditAdBlocks(9);
  };

  const handleUpdateSettings = (partial: Partial<BrowserSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      if (partial.adBlockerEnabled !== undefined) {
        setTabs((current) =>
          current.map((t) => ({
            ...t,
            carbonPerMin: estimateTabCarbonPerMin(t.url, next.adBlockerEnabled),
          })),
        );
      }
      return next;
    });
  };

  const handleResetAllData = () => {
    window.localStorage.removeItem(STORAGE_KEY);
    const freshTabs = createInitialTabs(true);
    setSettings(DEFAULT_SETTINGS);
    setImpact(INITIAL_IMPACT);
    setTabs(freshTabs);
    setActiveTabId(freshTabs[0].id);
    setOmniboxValue('eco://newtab');
    showToast('Chrome Eco reset to starting state');
  };

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--canvas)', color: 'var(--ink)' }}
    >
      <BrowserChrome
        tabs={tabs}
        activeTab={activeTab}
        omniboxValue={omniboxValue}
        onOmniboxChange={setOmniboxValue}
        onOmniboxSubmit={handleOmniboxSubmit}
        onSelectTab={handleSelectTab}
        onCloseTab={handleCloseTab}
        onNewTab={handleNewTab}
        onBack={handleBack}
        onForward={handleForward}
        onReload={handleReload}
        onNavigateInternal={handleOmniboxSubmit}
        onHibernateAllBackground={handleHibernateAllBackground}
        onSimulateAdBlocks={(count) => creditAdBlocks(count, 'Ad shield demo')}
        onChangeChannel={(channel: ReleaseChannel) => {
          handleUpdateSettings({ channel });
          const cfg = RELEASE_CHANNELS.find((c) => c.id === channel);
          showToast(`Switched to ${cfg?.name ?? channel} (${cfg?.tier})`);
        }}
        impact={impact}
        settings={settings}
        omniboxInputRef={omniboxInputRef}
      />

      {/* Active tab viewport */}
      <div className={`flex-1 min-h-0 ${activeTab.kind === 'webpage' ? 'overflow-hidden' : 'overflow-y-auto eco-scroll'}`}>
        {activeTab.kind === 'newtab' && (
          <NewTabView
            impact={impact}
            settings={settings}
            tabs={tabs}
            onSearch={(q) => handleOmniboxSubmit(q)}
            onNavigate={handleOmniboxSubmit}
            onOpenCarbonMonitor={() => handleOmniboxSubmit('eco://carbon')}
            onOpenReceipts={() => handleOmniboxSubmit('eco://receipts')}
            onSimulateAdBlocks={(count) => creditAdBlocks(count, 'Ad shield demo')}
          />
        )}

        {activeTab.kind === 'search' && (
          <SearchView
            query={activeTab.query ?? ''}
            impact={impact}
            settings={settings}
            onNewSearch={(q) => handleOmniboxSubmit(q)}
            onOpenWebsiteNewTab={(url, title, adsBlocked, isGreen, badgeLabel) =>
              openUrlInNewTab(url, title, adsBlocked, isGreen, badgeLabel)
            }
          />
        )}

        {activeTab.kind === 'carbon' && (
          <CarbonMonitorView
            tabs={tabs}
            activeTabId={activeTabId}
            impact={impact}
            settings={settings}
            onSelectTab={handleSelectTab}
            onHibernateTab={(id) =>
              setTabs((prev) => prev.map((t) => (t.id === id ? hibernateTabRecord(t, Date.now()) : t)))
            }
            onWakeTab={(id) =>
              setTabs((prev) => prev.map((t) => (t.id === id ? wakeTabRecord(t) : t)))
            }
            onHibernateAllBackground={handleHibernateAllBackground}
            onUpdateTimeout={(timeout) => handleUpdateSettings({ autoHibernateSeconds: timeout })}
            onSimulateAdBlocks={(count) => creditAdBlocks(count, 'Ad shield demo')}
          />
        )}

        {activeTab.kind === 'mirrors' && (
          <MirrorsView
            onOpenMirrorInTab={openMirrorInNewTab}
            onOpenLiveSite={(url, title) => openUrlInNewTab(url, title)}
            onNotify={showToast}
          />
        )}

        {activeTab.kind === 'receipts' && <ReceiptsView impact={impact} />}

        {activeTab.kind === 'ecoshop' && (
          <EcoShopView
            impact={impact}
            onLogPurchase={handleLogEcoShopPurchase}
            onOpenStoreTab={handleOpenStoreTab}
          />
        )}

        {activeTab.kind === 'webpage' && (
          <WebPageView
            key={activeTab.id}
            tab={activeTab}
            impact={impact}
            settings={settings}
            reloadNonce={reloadNonce}
            initialMirror={activeMirrorsByTab[activeTab.id] ?? null}
            onSetActiveMirror={setActiveMirrorForTab}
            onOpenMirrorsLibrary={() => handleOmniboxSubmit('eco://mirrors')}
            onNotify={showToast}
            onNavigateInTab={(url, title) => {
              setActiveMirrorForTab(activeTab.id, null);
              navigateActiveTab(
                { url, title: title || extractDomain(url), kind: 'webpage' },
                { adsBlockedOnLoad: 0 },
              );
            }}
            onOpenNewTab={(url, title) => openUrlInNewTab(url, title)}
            onNewSearch={(q) => handleOmniboxSubmit(q)}
            onUpdateTabMeta={handleUpdateTabMeta}
            onLogPurchase={handleLogEcoShopPurchase}
          />
        )}

        {activeTab.kind === 'settings' && (
          <SettingsView
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onResetAllData={handleResetAllData}
          />
        )}
      </div>

      {/* Transient feedback toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-2.5 text-[13px] font-medium shadow-lg animate-gentle-rise"
          style={{
            backgroundColor: 'var(--ink)',
            borderColor: 'var(--ink)',
            color: '#ffffff',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
