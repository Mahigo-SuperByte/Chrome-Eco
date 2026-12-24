export type ReleaseChannel = 'eco' | 'sprout' | 'seed';

export type TabKind =
  | 'newtab'
  | 'search'
  | 'receipts'
  | 'ecoshop'
  | 'carbon'
  | 'mirrors'
  | 'settings'
  | 'webpage';

export interface HistoryEntry {
  url: string;
  title: string;
  kind: TabKind;
  query?: string;
}

export interface BrowserTab {
  id: string;
  title: string;
  url: string;
  kind: TabKind;
  query?: string;
  history: HistoryEntry[];
  historyIndex: number;
  carbonPerMin: number; // g CO2e per minute while active/awake
  totalCarbonGrams: number; // accumulated g CO2e since tab opened
  savedCarbonGrams: number; // g CO2e saved while hibernated
  dataTransferredMb: number;
  adsBlocked: number;
  isHibernated: boolean;
  hibernatedAt?: number;
  backgroundIdleSeconds: number;
  activeSeconds: number;
  isGreenVerified: boolean;
  greenBadgeLabel?: string;
  domain?: string;
}

export interface ReforestationProject {
  id: string;
  name: string;
  country: string;
  region: string;
  coordinates: [number, number]; // [lon, lat]
  treesPlantedGlobal: number;
  yourTrees: number;
  species: string;
  partner: string;
  verifier: string;
  hectaresRestored: number;
  description: string;
  recentUpdate: string;
}

export interface ReceiptLineItem {
  id: string;
  projectName: string;
  country: string;
  partner: string;
  treesFunded: number;
  unitCostUsd: number;
  totalUsd: number;
  verifier: string;
  receiptCode: string;
  date: string;
}

export interface MonthlyFinancialReceipt {
  id: string;
  monthLabel: string;
  monthKey: string;
  adRevenueUsd: number;
  ecoShopCommissionUsd: number;
  operatingCostsUsd: number;
  climateReserveUsd: number;
  netClimateFundingUsd: number;
  totalTreesFunded: number;
  oceanPlasticKgRemoved: number;
  lineItems: ReceiptLineItem[];
  auditFirm: string;
  publishedDate: string;
}

export interface EcoStore {
  id: string;
  name: string;
  domain: string;
  category: 'Apparel' | 'Home & Kitchen' | 'Tech' | 'Groceries' | 'Travel';
  certification: string;
  treeBackRate: string;
  treesPerHundredUsd: number;
  plasticGramsPerPurchase: number;
  commissionRatePercent: number;
  sampleItem: string;
  samplePriceUsd: number;
  description: string;
}

export interface SpotlightStory {
  id: string;
  title: string;
  category: 'Reforestation' | 'Wildlife Recovery' | 'Ocean Cleanup' | 'Climate Wins';
  source: string;
  date: string;
  readTime: string;
  region: string;
  summary: string;
  body: string[];
  metricLabel: string;
  metricValue: string;
}

export interface SearchResult {
  id: string;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  category: string;
  isGreenVerified: boolean;
  greenBadgeLabel?: string;
  estimatedCarbonPerLoad: number; // g CO2e per page view
  typicalAdsBlocked: number;
  isEcoShopPartner?: boolean;
  treeBackRate?: string;
}

export interface ShortcutItem {
  id: string;
  label: string;
  url: string;
  iconKey: 'wikipedia' | 'ecosia' | 'weather' | 'trees' | 'ecoshop' | 'settings';
}

export interface BrowserSettings {
  channel: ReleaseChannel;
  autoHibernateSeconds: 30 | 60 | 120 | 0; // 0 = disabled
  ecoAdNetworkEnabled: boolean;
  greenBadgesEnabled: boolean;
  adBlockerEnabled: boolean;
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  kind: 'tree_search' | 'tree_ads' | 'tree_shop' | 'hibernate';
  label: string;
  detail: string;
}

export interface EcoImpactState {
  treesPlanted: number;
  nextTreeProgressPercent: number; // 0..99
  totalSearches: number;
  totalAdsBlocked: number;
  adsTowardNextTree: number; // 0..999
  treesFromAds: number;
  treesFromShopping: number;
  oceanPlasticKgRemoved: number;
  totalCarbonSavedGrams: number;
  ecoShopOrdersCount: number;
  ecoShopCommissionTotalUsd: number;
  recentEvents: ActivityEvent[];
}

export interface ReleaseChannelConfig {
  id: ReleaseChannel;
  name: string;
  tier: string;
  shortTag: string;
  version: string;
  cadence: string;
  description: string;
  features: string[];
  logoFilter: string;
  swatchBg: string;
  swatchAccent: string;
}
