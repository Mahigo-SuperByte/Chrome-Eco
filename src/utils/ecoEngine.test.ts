import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADS_PER_TREE,
  applyAdBlocks,
  applyTreeProgress,
  estimateTabCarbonPerMin,
  formatCarbon,
  generateReceiptCsv,
  hibernateTabRecord,
  parseOmniboxInput,
  tickBrowserTabs,
  wakeTabRecord,
} from './ecoEngine';
import type { BrowserTab, MonthlyFinancialReceipt } from '../types';

function makeTab(overrides: Partial<BrowserTab> = {}): BrowserTab {
  return {
    id: 't1',
    title: 'New Tab',
    url: 'eco://newtab',
    kind: 'newtab',
    history: [{ url: 'eco://newtab', title: 'New Tab', kind: 'newtab' }],
    historyIndex: 0,
    carbonPerMin: 0.6,
    totalCarbonGrams: 0,
    savedCarbonGrams: 0,
    dataTransferredMb: 0.5,
    adsBlocked: 0,
    isHibernated: false,
    backgroundIdleSeconds: 0,
    activeSeconds: 0,
    isGreenVerified: true,
    ...overrides,
  };
}

test('applyAdBlocks plants exactly 1 tree per 1,000 ads blocked', () => {
  assert.equal(ADS_PER_TREE, 1000);

  const partial = applyAdBlocks(740, 250);
  assert.equal(partial.totalAdsBlocked, 990);
  assert.equal(partial.adsTowardNextTree, 990);
  assert.equal(partial.newlyPlantedTrees, 0);

  const crossed = applyAdBlocks(990, 20);
  assert.equal(crossed.totalAdsBlocked, 1010);
  assert.equal(crossed.adsTowardNextTree, 10);
  assert.equal(crossed.newlyPlantedTrees, 1);

  const multi = applyAdBlocks(500, 2600);
  assert.equal(multi.totalAdsBlocked, 3100);
  assert.equal(multi.adsTowardNextTree, 100);
  assert.equal(multi.newlyPlantedTrees, 3);
});

test('applyTreeProgress rolls over seamlessly at 100%', () => {
  const step1 = applyTreeProgress(1248, 84, 16);
  assert.equal(step1.treesPlanted, 1249);
  assert.equal(step1.nextTreeProgressPercent, 0);
  assert.equal(step1.newlyPlantedTrees, 1);

  const step2 = applyTreeProgress(1248, 84, 130);
  assert.equal(step2.treesPlanted, 1250);
  assert.equal(step2.nextTreeProgressPercent, 14);
  assert.equal(step2.newlyPlantedTrees, 2);
});

test('tickBrowserTabs hibernates background tabs automatically at 30 seconds', () => {
  const active = makeTab({ id: 'active', url: 'eco://newtab', carbonPerMin: 0.6 });
  const bg = makeTab({
    id: 'bg',
    url: 'https://en.wikipedia.org/wiki/Reforestation',
    kind: 'webpage',
    carbonPerMin: 0.6,
    backgroundIdleSeconds: 28,
  });

  const tick1 = tickBrowserTabs([active, bg], 'active', 30, 1, 1000);
  assert.equal(tick1.newlyHibernatedTabs.length, 0);
  assert.equal(tick1.tabs[1].backgroundIdleSeconds, 29);
  assert.equal(tick1.tabs[1].isHibernated, false);

  const tick2 = tickBrowserTabs(tick1.tabs, 'active', 30, 1, 2000);
  assert.equal(tick2.newlyHibernatedTabs.length, 1);
  assert.equal(tick2.newlyHibernatedTabs[0].id, 'bg');
  assert.equal(tick2.tabs[1].isHibernated, true);
  const frozenCarbon = tick2.tabs[1].totalCarbonGrams;

  // Next tick while hibernated should pause totalCarbonGrams and add savedCarbonGrams
  const tick3 = tickBrowserTabs(tick2.tabs, 'active', 30, 10, 12000);
  assert.equal(tick3.tabs[1].totalCarbonGrams, frozenCarbon);
  assert.ok(tick3.tabs[1].savedCarbonGrams > 0.09);
  assert.ok(tick3.carbonSavedDeltaGrams > 0.09);
});

test('tickBrowserTabs respects disabled auto-hibernate (0s)', () => {
  const active = makeTab({ id: 'active' });
  const bg = makeTab({ id: 'bg', backgroundIdleSeconds: 500 });
  const result = tickBrowserTabs([active, bg], 'active', 0, 10, 5000);
  assert.equal(result.tabs[1].isHibernated, false);
  assert.equal(result.newlyHibernatedTabs.length, 0);
});

test('hibernateTabRecord and wakeTabRecord reset idle timer correctly', () => {
  const tab = makeTab({ backgroundIdleSeconds: 25 });
  const sleeping = hibernateTabRecord(tab, 9999);
  assert.equal(sleeping.isHibernated, true);
  assert.equal(sleeping.hibernatedAt, 9999);

  const awake = wakeTabRecord(sleeping);
  assert.equal(awake.isHibernated, false);
  assert.equal(awake.backgroundIdleSeconds, 0);
  assert.equal(awake.hibernatedAt, undefined);
});

test('parseOmniboxInput routes internal pages, URLs, and searches', () => {
  assert.equal(parseOmniboxInput('').kind, 'newtab');
  assert.equal(parseOmniboxInput('').url, 'eco://newtab');
  assert.equal(parseOmniboxInput('eco://receipts').kind, 'receipts');
  assert.equal(parseOmniboxInput('eco://receipts').url, 'eco://receipts');
  assert.equal(parseOmniboxInput('chrome://receipts').url, 'eco://receipts');
  assert.equal(parseOmniboxInput('eco://ecoshop').kind, 'ecoshop');
  assert.equal(parseOmniboxInput('eco://carbon').kind, 'carbon');
  assert.equal(parseOmniboxInput('eco://mirrors').kind, 'mirrors');
  assert.equal(parseOmniboxInput('eco://settings').kind, 'settings');

  const urlNav = parseOmniboxInput('trees.org/projects');
  assert.equal(urlNav.kind, 'webpage');
  assert.equal(urlNav.url, 'https://trees.org/projects');

  const searchNav = parseOmniboxInput('reforestation kenya');
  assert.equal(searchNav.kind, 'search');
  assert.equal(searchNav.query, 'reforestation kenya');
  assert.equal(searchNav.url, 'eco://search?q=reforestation%20kenya');
});

test('estimateTabCarbonPerMin rewards ad blocking with lower carbon burn', () => {
  const withBlocker = estimateTabCarbonPerMin('https://example.com', true);
  const withoutBlocker = estimateTabCarbonPerMin('https://example.com', false);
  assert.ok(withBlocker < withoutBlocker);
});

test('formatCarbon switches cleanly from grams to kilograms', () => {
  assert.equal(formatCarbon(0.456), '0.46 g CO₂e');
  assert.equal(formatCarbon(18.24), '18.2 g CO₂e');
  assert.equal(formatCarbon(1420), '1.42 kg CO₂e');
});

test('generateReceiptCsv outputs escaped RFC4180 CSV rows', () => {
  const receipt: MonthlyFinancialReceipt = {
    id: 'r1',
    monthLabel: 'November 2026',
    monthKey: '2026-11',
    adRevenueUsd: 1000,
    ecoShopCommissionUsd: 500,
    operatingCostsUsd: 200,
    climateReserveUsd: 100,
    netClimateFundingUsd: 1200,
    totalTreesFunded: 1000,
    oceanPlasticKgRemoved: 45,
    auditFirm: 'GreenLedger Audit',
    publishedDate: '2026-12-03',
    lineItems: [
      {
        id: 'li1',
        projectName: 'Tana River, Mangroves',
        country: 'Kenya',
        partner: 'Eden Reforestation',
        treesFunded: 600,
        unitCostUsd: 1.2,
        totalUsd: 720,
        verifier: 'Verra VCS',
        receiptCode: 'CE-2026-11-01',
        date: '2026-11-28',
      },
    ],
  };

  const csv = generateReceiptCsv(receipt);
  assert.ok(csv.includes('Receipt Code,Date,Project'));
  assert.ok(csv.includes('"Tana River, Mangroves"'));
  assert.ok(csv.includes('CE-2026-11-01'));
});
