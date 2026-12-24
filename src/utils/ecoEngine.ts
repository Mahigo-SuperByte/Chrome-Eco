import type {
  BrowserTab,
  MonthlyFinancialReceipt,
  TabKind,
} from '../types';

export const ADS_PER_TREE = 1000;
export const SEARCH_TREE_PROGRESS_STEP = 16; // ~6 searches fund a tree (matches crisp feedback)

export interface AdBlockTreeUpdate {
  totalAdsBlocked: number;
  adsTowardNextTree: number;
  newlyPlantedTrees: number;
}

/**
 * Calculates how many virtual trees are planted from blocked ads.
 * Plants 1 virtual tree for every 1,000 ads blocked.
 */
export function applyAdBlocks(
  currentTotalAds: number,
  adsToAdd: number,
): AdBlockTreeUpdate {
  const safeCurrent = Math.max(0, Math.floor(currentTotalAds));
  const safeAdd = Math.max(0, Math.floor(adsToAdd));
  const previousTrees = Math.floor(safeCurrent / ADS_PER_TREE);
  const totalAdsBlocked = safeCurrent + safeAdd;
  const newTrees = Math.floor(totalAdsBlocked / ADS_PER_TREE);

  return {
    totalAdsBlocked,
    adsTowardNextTree: totalAdsBlocked % ADS_PER_TREE,
    newlyPlantedTrees: newTrees - previousTrees,
  };
}

export interface SearchProgressUpdate {
  treesPlanted: number;
  nextTreeProgressPercent: number;
  newlyPlantedTrees: number;
}

/**
 * Applies progress toward the next tree from an eco search or action.
 * Rolls over seamlessly at 100% into newly planted trees.
 */
export function applyTreeProgress(
  currentTrees: number,
  currentProgressPercent: number,
  progressDelta: number,
): SearchProgressUpdate {
  const totalPercent =
    Math.max(0, Math.round(currentProgressPercent)) + Math.max(0, Math.round(progressDelta));
  const newlyPlantedTrees = Math.floor(totalPercent / 100);
  const nextTreeProgressPercent = totalPercent % 100;

  return {
    treesPlanted: currentTrees + newlyPlantedTrees,
    nextTreeProgressPercent,
    newlyPlantedTrees,
  };
}

/**
 * Deterministic carbon emission estimate per minute (g CO2e/min) for a given tab URL.
 * Internal browser pages draw very little; heavy media/ad pages draw noticeably more.
 */
export function estimateTabCarbonPerMin(url: string, adBlockerEnabled: boolean): number {
  const normalized = url.toLowerCase();
  let baseRate = 0.24;

  if (normalized.startsWith('eco://newtab') || normalized.startsWith('chrome://newtab')) {
    baseRate = 0.04;
  } else if (
    normalized.startsWith('eco://settings') ||
    normalized.startsWith('eco://carbon') ||
    normalized.startsWith('eco://mirrors') ||
    normalized.startsWith('chrome://settings') ||
    normalized.startsWith('chrome://carbon') ||
    normalized.startsWith('chrome://mirrors')
  ) {
    baseRate = 0.06;
  } else if (normalized.startsWith('eco://receipts') || normalized.startsWith('chrome://receipts')) {
    baseRate = 0.08;
  } else if (normalized.startsWith('eco://search') || normalized.startsWith('chrome://search')) {
    baseRate = 0.14;
  } else if (normalized.startsWith('eco://ecoshop') || normalized.startsWith('chrome://ecoshop')) {
    baseRate = 0.18;
  } else if (normalized.includes('weather')) {
    baseRate = 0.29;
  } else if (normalized.includes('wikipedia')) {
    baseRate = 0.16;
  } else if (normalized.includes('ecosia')) {
    baseRate = 0.12;
  } else if (normalized.includes('trees.org')) {
    baseRate = 0.17;
  } else {
    baseRate = 0.36;
  }

  // Blocking heavy ad scripts/trackers cuts tab footprint by ~32%
  const adjusted = adBlockerEnabled ? baseRate * 0.68 : baseRate;
  return Number(adjusted.toFixed(2));
}

export interface TickTabsResult {
  tabs: BrowserTab[];
  newlyHibernatedTabs: BrowserTab[];
  carbonSavedDeltaGrams: number;
}

/**
 * Advances active tab carbon tracking and background tab 30s hibernation countdowns.
 * Hibernated tabs pause carbon consumption and accrue estimated CO2e savings.
 */
export function tickBrowserTabs(
  tabs: BrowserTab[],
  activeTabId: string,
  autoHibernateSeconds: number,
  elapsedSeconds: number = 1,
  nowMs: number = Date.now(),
): TickTabsResult {
  const safeElapsed = Math.max(0, elapsedSeconds);
  const newlyHibernatedTabs: BrowserTab[] = [];
  let carbonSavedDeltaGrams = 0;

  const nextTabs = tabs.map((tab) => {
    const isActive = tab.id === activeTabId;
    const perSecondCarbon = tab.carbonPerMin / 60;

    if (tab.isHibernated && !isActive) {
      const savedDelta = perSecondCarbon * safeElapsed;
      carbonSavedDeltaGrams += savedDelta;
      return {
        ...tab,
        savedCarbonGrams: tab.savedCarbonGrams + savedDelta,
      };
    }

    if (isActive) {
      return {
        ...tab,
        isHibernated: false,
        hibernatedAt: undefined,
        backgroundIdleSeconds: 0,
        activeSeconds: tab.activeSeconds + safeElapsed,
        totalCarbonGrams: tab.totalCarbonGrams + perSecondCarbon * safeElapsed,
        dataTransferredMb: tab.dataTransferredMb + (tab.kind === 'newtab' ? 0.001 : 0.008) * safeElapsed,
      };
    }

    // Background awake tab
    const nextIdle = tab.backgroundIdleSeconds + safeElapsed;
    const shouldHibernate =
      autoHibernateSeconds > 0 &&
      nextIdle >= autoHibernateSeconds &&
      tab.kind !== 'carbon'; // keep carbon monitor awake only if viewing it; here it's background so it's fine too

    if (shouldHibernate) {
      const updatedTab: BrowserTab = {
        ...tab,
        isHibernated: true,
        hibernatedAt: nowMs,
        backgroundIdleSeconds: autoHibernateSeconds,
        totalCarbonGrams: tab.totalCarbonGrams + perSecondCarbon * safeElapsed,
      };
      newlyHibernatedTabs.push(updatedTab);
      return updatedTab;
    }

    return {
      ...tab,
      backgroundIdleSeconds: nextIdle,
      totalCarbonGrams: tab.totalCarbonGrams + perSecondCarbon * safeElapsed,
      dataTransferredMb: tab.dataTransferredMb + 0.003 * safeElapsed,
    };
  });

  return {
    tabs: nextTabs,
    newlyHibernatedTabs,
    carbonSavedDeltaGrams,
  };
}

export function hibernateTabRecord(tab: BrowserTab, nowMs: number = Date.now()): BrowserTab {
  if (tab.isHibernated) return tab;
  return {
    ...tab,
    isHibernated: true,
    hibernatedAt: nowMs,
  };
}

export function wakeTabRecord(tab: BrowserTab): BrowserTab {
  return {
    ...tab,
    isHibernated: false,
    hibernatedAt: undefined,
    backgroundIdleSeconds: 0,
  };
}

export interface ParsedNavigation {
  kind: TabKind;
  url: string;
  title: string;
  query?: string;
}

/**
 * Parses omnibox user input into an internal Chrome Eco route, web page, or tree-planting search.
 */
export function parseOmniboxInput(rawInput: string): ParsedNavigation {
  const trimmed = rawInput.trim();
  const normalizedAlias = trimmed.replace(/^chrome:\/\//i, 'eco://');
  if (!normalizedAlias || normalizedAlias.toLowerCase() === 'eco://newtab') {
    return { kind: 'newtab', url: 'eco://newtab', title: 'New Tab' };
  }

  const lower = normalizedAlias.toLowerCase();

  if (lower === 'eco://receipts' || lower === 'receipts') {
    return { kind: 'receipts', url: 'eco://receipts', title: 'Financial Receipts' };
  }
  if (lower === 'eco://ecoshop' || lower === 'ecoshop') {
    return { kind: 'ecoshop', url: 'eco://ecoshop', title: 'EcoShop' };
  }
  if (lower === 'eco://carbon' || lower === 'carbon' || lower === 'eco://tabs') {
    return { kind: 'carbon', url: 'eco://carbon', title: 'Tab Carbon & Hibernation' };
  }
  if (lower === 'eco://mirrors' || lower === 'mirrors') {
    return { kind: 'mirrors', url: 'eco://mirrors', title: 'Website Mirrors' };
  }
  if (lower === 'eco://settings' || lower === 'settings') {
    return { kind: 'settings', url: 'eco://settings', title: 'Settings' };
  }
  if (lower.startsWith('eco://search')) {
    const qIndex = normalizedAlias.indexOf('?q=');
    const query = qIndex >= 0 ? decodeURIComponent(normalizedAlias.slice(qIndex + 3)) : '';
    return {
      kind: 'search',
      url: query ? `eco://search?q=${encodeURIComponent(query)}` : 'eco://search',
      title: query ? `${query} — Eco Search` : 'Eco Search',
      query,
    };
  }

  const looksLikeUrl =
    /^https?:\/\//i.test(trimmed) ||
    (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed) && !trimmed.includes(' '));

  if (looksLikeUrl) {
    const cleanUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const host = cleanUrl.replace(/^https?:\/\//i, '').split('/')[0];
    return {
      kind: 'webpage',
      url: cleanUrl,
      title: host,
    };
  }

  return {
    kind: 'search',
    url: `eco://search?q=${encodeURIComponent(trimmed)}`,
    title: `${trimmed} — Eco Search`,
    query: trimmed,
  };
}

export function extractDomain(url: string): string {
  if (url.startsWith('eco://') || url.startsWith('chrome://')) {
    return url.replace(/^(?:eco|chrome):\/\//, '').split('?')[0];
  }
  return url.replace(/^https?:\/\//i, '').split('/')[0].replace(/^www\./, '');
}

export function formatCarbon(grams: number): string {
  if (grams >= 1000) {
    return `${(grams / 1000).toFixed(2)} kg CO₂e`;
  }
  if (grams >= 10) {
    return `${grams.toFixed(1)} g CO₂e`;
  }
  return `${grams.toFixed(2)} g CO₂e`;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(Math.floor(value));
}

export function formatCountdown(remainingSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(remainingSeconds));
  return `${clamped}s`;
}

export function generateReceiptCsv(receipt: MonthlyFinancialReceipt): string {
  const header = [
    'Receipt Code',
    'Date',
    'Project',
    'Country',
    'Partner',
    'Trees Funded',
    'Unit Cost (USD)',
    'Total (USD)',
    'Verifier',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = receipt.lineItems.map((item) =>
    [
      item.receiptCode,
      item.date,
      item.projectName,
      item.country,
      item.partner,
      item.treesFunded,
      item.unitCostUsd.toFixed(2),
      item.totalUsd.toFixed(2),
      item.verifier,
    ]
      .map(escapeCsv)
      .join(','),
  );

  return [header.join(','), ...rows].join('\n');
}
