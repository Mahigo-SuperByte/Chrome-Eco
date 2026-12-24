import type {
  EcoImpactState,
  EcoStore,
  MonthlyFinancialReceipt,
  ReforestationProject,
  ReleaseChannelConfig,
  SearchResult,
  ShortcutItem,
  SpotlightStory,
} from '../types';

export const CHROME_ECO_LOGO_SRC = '/assets/aistudio/Google_Chrome_icon__February_2022___1__138edeee.png';

export const RELEASE_CHANNELS: ReleaseChannelConfig[] = [
  {
    id: 'eco',
    name: 'Chrome Eco',
    tier: 'Stable',
    shortTag: 'Everyday browsing',
    version: '131.0.6778',
    cadence: 'Monthly updates',
    description:
      'The light nature-green browser for everyday browsing that plants verified trees, blocks tracking ads, and hibernates background tabs after 30 seconds.',
    features: [
      'Verified tree-planting search built into the address bar',
      'Automatic 30-second background tab hibernation',
      'Green Brand leaf badges across certified sustainable shops',
      'Audited monthly financial receipts inside the browser',
    ],
    logoFilter: 'none',
    swatchBg: '#d9e7d4',
    swatchAccent: '#2d8a42',
  },
  {
    id: 'sprout',
    name: 'Chrome Sprout',
    tier: 'Beta',
    shortTag: 'Fresh mint preview',
    version: '132.0.6834',
    cadence: 'Weekly updates',
    description:
      'A fresh mint-leaf build for testing upcoming reforestation dashboards, expanded ocean-cleanup shopping partners, and improved carbon estimation models.',
    features: [
      'Early access to regional canopy recovery maps',
      'Enhanced EcoShop Tree-Back comparison drawer',
      'Per-domain weekly carbon trend insights',
      'Opt-in climate-partner ad preference controls',
    ],
    logoFilter: 'hue-rotate(24deg) saturate(0.95) brightness(1.04)',
    swatchBg: '#cfeae1',
    swatchAccent: '#188668',
  },
  {
    id: 'seed',
    name: 'Chrome Seed',
    tier: 'Canary',
    shortTag: 'Pale pastel nightly',
    version: '133.0.6889',
    cadence: 'Nightly updates',
    description:
      'A pale pastel-green nightly channel for experimenting with next-generation sustainability tooling, lightweight page readers, and grid-aware resource throttling.',
    features: [
      'Experimental ultra-light reader mode for heavy articles',
      'Aggressive background script suspension profiles',
      'Live carbon receipt previews before checkout',
      'Direct feedback link to the open reforestation ledger',
    ],
    logoFilter: 'hue-rotate(-14deg) saturate(0.72) brightness(1.14)',
    swatchBg: '#e2ebd8',
    swatchAccent: '#558b2f',
  },
];

export const INITIAL_IMPACT: EcoImpactState = {
  treesPlanted: 1248,
  nextTreeProgressPercent: 84,
  totalSearches: 7640,
  totalAdsBlocked: 28740,
  adsTowardNextTree: 740,
  treesFromAds: 28,
  treesFromShopping: 64,
  oceanPlasticKgRemoved: 18.4,
  totalCarbonSavedGrams: 1482.5,
  ecoShopOrdersCount: 11,
  ecoShopCommissionTotalUsd: 112.6,
  recentEvents: [
    {
      id: 'ev-1',
      timestamp: 'Today, 09:42',
      kind: 'tree_search',
      label: 'Tree 1,248 planted in Kenya',
      detail: 'Tana River Mangrove Corridor via eco search revenue',
    },
    {
      id: 'ev-2',
      timestamp: 'Yesterday, 18:15',
      kind: 'tree_shop',
      label: '6 trees + 420 g ocean plastic funded',
      detail: 'Tree-Back commission from Patagonia Worn Wear',
    },
    {
      id: 'ev-3',
      timestamp: 'Dec 21, 14:08',
      kind: 'tree_ads',
      label: '1 virtual tree planted from ad blocks',
      detail: 'Reached 28,000 tracker ads blocked in Chrome Eco',
    },
  ],
};

export const NEW_TAB_SHORTCUTS: ShortcutItem[] = [
  { id: 'sc-wiki', label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Reforestation', iconKey: 'wikipedia' },
  { id: 'sc-ecosia', label: 'Ecosia', url: 'https://www.ecosia.org', iconKey: 'ecosia' },
  { id: 'sc-weather', label: 'Weather', url: 'https://weather.earth/forecast', iconKey: 'weather' },
  { id: 'sc-trees', label: 'Trees Org', url: 'https://trees.org', iconKey: 'trees' },
  { id: 'sc-shop', label: 'EcoShop', url: 'chrome://ecoshop', iconKey: 'ecoshop' },
  { id: 'sc-settings', label: 'Settings', url: 'chrome://settings', iconKey: 'settings' },
];

export const REFORESTATION_PROJECTS: ReforestationProject[] = [
  {
    id: 'brazil-amazon',
    name: 'Xingu Riparian Corridor',
    country: 'Brazil',
    region: 'Mato Grosso',
    coordinates: [-52.6, -12.4],
    treesPlantedGlobal: 418200,
    yourTrees: 342,
    species: 'Brazil nut, jatobá, and native cerrado palms',
    partner: 'Instituto Socioambiental',
    verifier: 'Verra VCS-2189',
    hectaresRestored: 1620,
    description:
      'Reconnects fragmented headwaters across the southern Amazon basin through community-led seed collection networks.',
    recentUpdate: '14,800 saplings planted along three degraded tributaries this rainy season.',
  },
  {
    id: 'ghana-ashanti',
    name: 'Ashanti Agroforestry Belt',
    country: 'Ghana',
    region: 'Ashanti Region',
    coordinates: [-1.62, 6.7],
    treesPlantedGlobal: 286500,
    yourTrees: 214,
    species: 'Shade cacao companions, teak, and native odum',
    partner: 'Green Ghana Collective',
    verifier: 'Gold Standard GS-4410',
    hectaresRestored: 1140,
    description:
      'Pairs smallholder cacao farmers with diverse native shade trees that restore soil moisture and diversify harvest income.',
    recentUpdate: 'Satellite canopy audit confirmed 91% survival rate across 2025 plots.',
  },
  {
    id: 'kenya-tana',
    name: 'Tana River Mangroves',
    country: 'Kenya',
    region: 'Tana Delta',
    coordinates: [40.2, -2.5],
    treesPlantedGlobal: 394800,
    yourTrees: 298,
    species: 'Red mangrove, white mangrove, and coastal acacia',
    partner: 'Coastal Commons Kenya',
    verifier: 'Plan Vivo PV-0912',
    hectaresRestored: 980,
    description:
      'Rebuilds blue-carbon tidal mangrove belts that shield shoreline villages from storm surges and shelter juvenile fisheries.',
    recentUpdate: 'Local women-led nurseries reached 62,000 propagules ready for planting.',
  },
  {
    id: 'madagascar-mahajanga',
    name: 'Mahajanga Estuary',
    country: 'Madagascar',
    region: 'Boeny Region',
    coordinates: [46.3, -15.7],
    treesPlantedGlobal: 512400,
    yourTrees: 186,
    species: 'Native mangrove and dry deciduous corridor species',
    partner: 'Boeny Watershed Trust',
    verifier: 'Verra VCS-3041',
    hectaresRestored: 1490,
    description:
      'Restores coastal estuaries and endangered wildlife corridors supporting local fishing cooperatives and lemur habitats.',
    recentUpdate: '19 community rangers completed GPS boundary verification across Sector 4.',
  },
  {
    id: 'indonesia-kalimantan',
    name: 'Kapuas Peatland Refuge',
    country: 'Indonesia',
    region: 'West Kalimantan',
    coordinates: [110.8, 0.2],
    treesPlantedGlobal: 341900,
    yourTrees: 208,
    species: 'Jelutung, shorea, and native swamp hardwood',
    partner: 'Borneo Peatland Alliance',
    verifier: 'Gold Standard GS-5028',
    hectaresRestored: 1310,
    description:
      'Re-wets drained tropical peatlands and replants deep-rooted swamp trees to prevent wildfires and lock away stored carbon.',
    recentUpdate: 'Twelve new canal-blocking timber dams reduced dry-season drainage by 48%.',
  },
];

// Highlighted ISO numeric country codes for subtle choropleth emphasis on the map
export const ACTIVE_COUNTRY_CODES: Record<string, string> = {
  '076': 'Brazil',
  '288': 'Ghana',
  '404': 'Kenya',
  '450': 'Madagascar',
  '360': 'Indonesia',
  '604': 'Peru',
  '231': 'Ethiopia',
  '170': 'Colombia',
  '566': 'Nigeria',
  '834': 'Tanzania',
};

export const MONTHLY_RECEIPTS: MonthlyFinancialReceipt[] = [
  {
    id: 'rec-2026-12',
    monthLabel: 'December 2026',
    monthKey: '2026-12',
    adRevenueUsd: 148200,
    ecoShopCommissionUsd: 64900,
    operatingCostsUsd: 39400,
    climateReserveUsd: 14200,
    netClimateFundingUsd: 159500,
    totalTreesFunded: 127600,
    oceanPlasticKgRemoved: 4120,
    auditFirm: 'Veridian Climate Assurance',
    publishedDate: 'Dec 22, 2026',
    lineItems: [
      {
        id: 'li-12-1',
        projectName: 'Tana River Mangroves',
        country: 'Kenya',
        partner: 'Coastal Commons Kenya',
        treesFunded: 38400,
        unitCostUsd: 1.25,
        totalUsd: 48000,
        verifier: 'Plan Vivo PV-0912',
        receiptCode: 'CE-2026-12-KE1',
        date: 'Dec 18, 2026',
      },
      {
        id: 'li-12-2',
        projectName: 'Xingu Riparian Corridor',
        country: 'Brazil',
        partner: 'Instituto Socioambiental',
        treesFunded: 32000,
        unitCostUsd: 1.35,
        totalUsd: 43200,
        verifier: 'Verra VCS-2189',
        receiptCode: 'CE-2026-12-BR2',
        date: 'Dec 16, 2026',
      },
      {
        id: 'li-12-3',
        projectName: 'Kapuas Peatland Refuge',
        country: 'Indonesia',
        partner: 'Borneo Peatland Alliance',
        treesFunded: 29600,
        unitCostUsd: 1.20,
        totalUsd: 35520,
        verifier: 'Gold Standard GS-5028',
        receiptCode: 'CE-2026-12-ID3',
        date: 'Dec 14, 2026',
      },
      {
        id: 'li-12-4',
        projectName: 'Ashanti Agroforestry Belt',
        country: 'Ghana',
        partner: 'Green Ghana Collective',
        treesFunded: 27600,
        unitCostUsd: 1.19,
        totalUsd: 32780,
        verifier: 'Gold Standard GS-4410',
        receiptCode: 'CE-2026-12-GH4',
        date: 'Dec 11, 2026',
      },
    ],
  },
  {
    id: 'rec-2026-11',
    monthLabel: 'November 2026',
    monthKey: '2026-11',
    adRevenueUsd: 136800,
    ecoShopCommissionUsd: 78400,
    operatingCostsUsd: 38200,
    climateReserveUsd: 15000,
    netClimateFundingUsd: 162000,
    totalTreesFunded: 131200,
    oceanPlasticKgRemoved: 4680,
    auditFirm: 'Veridian Climate Assurance',
    publishedDate: 'Dec 03, 2026',
    lineItems: [
      {
        id: 'li-11-1',
        projectName: 'Mahajanga Estuary',
        country: 'Madagascar',
        partner: 'Boeny Watershed Trust',
        treesFunded: 42000,
        unitCostUsd: 1.15,
        totalUsd: 48300,
        verifier: 'Verra VCS-3041',
        receiptCode: 'CE-2026-11-MG1',
        date: 'Nov 28, 2026',
      },
      {
        id: 'li-11-2',
        projectName: 'Xingu Riparian Corridor',
        country: 'Brazil',
        partner: 'Instituto Socioambiental',
        treesFunded: 34200,
        unitCostUsd: 1.35,
        totalUsd: 46170,
        verifier: 'Verra VCS-2189',
        receiptCode: 'CE-2026-11-BR2',
        date: 'Nov 22, 2026',
      },
      {
        id: 'li-11-3',
        projectName: 'Tana River Mangroves',
        country: 'Kenya',
        partner: 'Coastal Commons Kenya',
        treesFunded: 28000,
        unitCostUsd: 1.25,
        totalUsd: 35000,
        verifier: 'Plan Vivo PV-0912',
        receiptCode: 'CE-2026-11-KE3',
        date: 'Nov 18, 2026',
      },
      {
        id: 'li-11-4',
        projectName: 'Ashanti Agroforestry Belt',
        country: 'Ghana',
        partner: 'Green Ghana Collective',
        treesFunded: 27000,
        unitCostUsd: 1.20,
        totalUsd: 32530,
        verifier: 'Gold Standard GS-4410',
        receiptCode: 'CE-2026-11-GH4',
        date: 'Nov 12, 2026',
      },
    ],
  },
  {
    id: 'rec-2026-10',
    monthLabel: 'October 2026',
    monthKey: '2026-10',
    adRevenueUsd: 129400,
    ecoShopCommissionUsd: 53600,
    operatingCostsUsd: 36900,
    climateReserveUsd: 12400,
    netClimateFundingUsd: 133700,
    totalTreesFunded: 109600,
    oceanPlasticKgRemoved: 3540,
    auditFirm: 'Veridian Climate Assurance',
    publishedDate: 'Nov 04, 2026',
    lineItems: [
      {
        id: 'li-10-1',
        projectName: 'Kapuas Peatland Refuge',
        country: 'Indonesia',
        partner: 'Borneo Peatland Alliance',
        treesFunded: 38600,
        unitCostUsd: 1.20,
        totalUsd: 46320,
        verifier: 'Gold Standard GS-5028',
        receiptCode: 'CE-2026-10-ID1',
        date: 'Oct 27, 2026',
      },
      {
        id: 'li-10-2',
        projectName: 'Mahajanga Estuary',
        country: 'Madagascar',
        partner: 'Boeny Watershed Trust',
        treesFunded: 35000,
        unitCostUsd: 1.15,
        totalUsd: 40250,
        verifier: 'Verra VCS-3041',
        receiptCode: 'CE-2026-10-MG2',
        date: 'Oct 20, 2026',
      },
      {
        id: 'li-10-3',
        projectName: 'Tana River Mangroves',
        country: 'Kenya',
        partner: 'Coastal Commons Kenya',
        treesFunded: 36000,
        unitCostUsd: 1.31,
        totalUsd: 47130,
        verifier: 'Plan Vivo PV-0912',
        receiptCode: 'CE-2026-10-KE3',
        date: 'Oct 14, 2026',
      },
    ],
  },
];

export const ECO_STORES: EcoStore[] = [
  {
    id: 'st-patagonia',
    name: 'Patagonia Worn Wear',
    domain: 'wornwear.patagonia.com',
    category: 'Apparel',
    certification: 'B-Corp · 1% for the Planet',
    treeBackRate: '5 trees / $100',
    treesPerHundredUsd: 5,
    plasticGramsPerPurchase: 420,
    commissionRatePercent: 6.0,
    sampleItem: 'Refurbished Better Sweater Jacket',
    samplePriceUsd: 89,
    description: 'Certified repaired outdoor gear that keeps high-performance apparel out of landfills.',
  },
  {
    id: 'st-blueland',
    name: 'Blueland',
    domain: 'blueland.com',
    category: 'Home & Kitchen',
    certification: 'B-Corp · Plastic-Free Certified',
    treeBackRate: '6 trees / $100',
    treesPerHundredUsd: 6,
    plasticGramsPerPurchase: 680,
    commissionRatePercent: 7.5,
    sampleItem: 'Forever Glass Cleaning Essentials Kit',
    samplePriceUsd: 48,
    description: 'Refillable cleaning tablets shipped in compostable paper without single-use plastic bottles.',
  },
  {
    id: 'st-framework',
    name: 'Framework',
    domain: 'frame.work',
    category: 'Tech',
    certification: 'Right-to-Repair · Recycled Aluminum',
    treeBackRate: '3 trees / $100',
    treesPerHundredUsd: 3,
    plasticGramsPerPurchase: 310,
    commissionRatePercent: 3.8,
    sampleItem: 'Modular Laptop Expansion Card Bundle',
    samplePriceUsd: 112,
    description: 'Upgradeable laptops engineered to be repaired at home and last far beyond typical upgrade cycles.',
  },
  {
    id: 'st-tentree',
    name: 'tentree',
    domain: 'tentree.com',
    category: 'Apparel',
    certification: 'B-Corp · Climate Neutral',
    treeBackRate: '10 trees / $100',
    treesPerHundredUsd: 10,
    plasticGramsPerPurchase: 260,
    commissionRatePercent: 8.5,
    sampleItem: 'Organic Cotton Heavyweight Hoodie',
    samplePriceUsd: 78,
    description: 'Earth-first everyday basics crafted from organic cotton, hemp, and recycled polyester.',
  },
  {
    id: 'st-grove',
    name: 'Grove Collaborative',
    domain: 'grove.co',
    category: 'Groceries',
    certification: 'B-Corp · Carbon Neutral Shipping',
    treeBackRate: '4 trees / $100',
    treesPerHundredUsd: 4,
    plasticGramsPerPurchase: 540,
    commissionRatePercent: 5.5,
    sampleItem: 'Bamboo Paper & Pantry Starter Pack',
    samplePriceUsd: 54,
    description: 'Household pantry staples, FSC-certified bamboo paper goods, and zero-waste home refills.',
  },
  {
    id: 'st-fairphone',
    name: 'Fairphone Audio',
    domain: 'shop.fairphone.com',
    category: 'Tech',
    certification: 'B-Corp · Fairtrade Gold',
    treeBackRate: '4 trees / $100',
    treesPerHundredUsd: 4,
    plasticGramsPerPurchase: 350,
    commissionRatePercent: 4.5,
    sampleItem: 'Repairable Wireless Headphones',
    samplePriceUsd: 165,
    description: 'Modular audio hardware built with responsibly sourced minerals and user-replaceable batteries.',
  },
  {
    id: 'st-intrepid',
    name: 'Intrepid Rail & Local',
    domain: 'intrepidtravel.com',
    category: 'Travel',
    certification: 'B-Corp · Science-Based Targets',
    treeBackRate: '4 trees / $100',
    treesPerHundredUsd: 4,
    plasticGramsPerPurchase: 480,
    commissionRatePercent: 5.0,
    sampleItem: 'Low-Carbon Coastal Rail Pass Deposit',
    samplePriceUsd: 140,
    description: 'Small-group rail journeys and locally owned lodging verified for reduced transport emissions.',
  },
  {
    id: 'st-packagefree',
    name: 'Package Free Shop',
    domain: 'packagefreeshop.com',
    category: 'Home & Kitchen',
    certification: 'Verified Sustainable · Zero-Waste',
    treeBackRate: '7 trees / $100',
    treesPerHundredUsd: 7,
    plasticGramsPerPurchase: 620,
    commissionRatePercent: 7.0,
    sampleItem: 'Insulated Food Storage Set',
    samplePriceUsd: 62,
    description: 'Curated durable goods replacing disposable kitchen wraps, containers, and bathroom plastics.',
  },
];

export const SPOTLIGHT_STORIES: SpotlightStory[] = [
  {
    id: 'story-mangroves',
    title: 'Coastal villages in Kenya surpass 390,000 mangrove saplings planted along the Tana Delta',
    category: 'Reforestation',
    source: 'Chrome Eco Field Report',
    date: 'Dec 21, 2026',
    readTime: '3 min read',
    region: 'East Africa',
    metricLabel: 'Sapling survival',
    metricValue: '92.4%',
    summary:
      'Local fishing cooperatives report stronger juvenile fish stocks and reduced shoreline erosion after three consecutive planting cycles.',
    body: [
      'Over the past twelve months, community nurseries across the Tana Delta cultivated and planted more than 390,000 red and white mangrove propagules funded directly by Chrome Eco search revenue and EcoShop commissions.',
      'Unlike single-species plantations, the corridor blends tidal mangrove buffers with upland coastal acacias. Satellite transects verified by Plan Vivo show sediment retention returning to shallow inlets within eight months.',
      'Women-led nursery groups also receive direct quarterly stipends tied to long-term sapling survival rather than initial planting counts, keeping stewardship incentives aligned with healthy mature forest.',
    ],
  },
  {
    id: 'story-peatlands',
    title: 'Twelve timber dams re-wet 1,300 hectares of tropical peatland in West Kalimantan',
    category: 'Climate Wins',
    source: 'Borneo Peatland Alliance',
    date: 'Dec 17, 2026',
    readTime: '4 min read',
    region: 'Southeast Asia',
    metricLabel: 'Dry-season drainage cut',
    metricValue: '48%',
    summary:
      'Raising the water table sharply lowers wildfire risk while protecting centuries-old underground carbon stores.',
    body: [
      'Drained peat swamps release carbon continuously and become vulnerable to underground fires during dry months. Engineers and village forest guards installed twelve modular timber dams using locally harvested reclaimed wood.',
      'Water-table loggers placed across the Kapuas Refuge now show steady saturation across 1,310 hectares, creating ideal conditions for deep-rooted jelutung and native swamp hardwoods to re-establish.',
      'Every monthly financial receipt inside Chrome Eco publishes exact disbursement codes linking browser ad funding to each completed hydrological barrier.',
    ],
  },
  {
    id: 'story-wildlife',
    title: 'Native corridor linking Brazil nut groves restores safe passage for Amazonian pollinators',
    category: 'Wildlife Recovery',
    source: 'Instituto Socioambiental',
    date: 'Dec 12, 2026',
    readTime: '3 min read',
    region: 'South America',
    metricLabel: 'Corridor connected',
    metricValue: '1,620 ha',
    summary:
      'Acoustic biodiversity monitors recorded a 37% jump in bird and native bee activity across previously cleared pasture edges.',
    body: [
      'Rather than buying isolated tracts of land, the Xingu Riparian Corridor focuses on narrow strips of degraded pasture that separate intact forest blocks. Connecting those fragments unlocks immediate seed dispersal.',
      'Local gatherers harvest native seeds from mature canopy trees, generating seasonal household income before the rainy-season planting push begins.',
      'Bioacoustic sensors placed at eighteen stations show distinct dawn-chorus recovery in under two years.',
    ],
  },
  {
    id: 'story-ocean',
    title: 'EcoShop Tree-Back partnerships cross 4,100 kg of ocean-bound plastic removed in December',
    category: 'Ocean Cleanup',
    source: 'Chrome Eco Ledger',
    date: 'Dec 09, 2026',
    readTime: '2 min read',
    region: 'Global',
    metricLabel: 'Plastic intercepted',
    metricValue: '4,120 kg',
    summary:
      'Everyday purchases at verified B-Corp and zero-waste stores automatically redirect affiliate commissions to river-barrier cleanups.',
    body: [
      'When shoppers visit partner stores through Chrome Eco, affiliate commissions that normally go to coupon extensions are routed straight into verified reforestation and coastal plastic recovery programs.',
      'In December alone, sustainable apparel, modular tech, and plastic-free home refills funded 4,120 kilograms of plastic interception at zero additional checkout cost.',
      'Shoppers can inspect every store’s commission rate and independent eco certification directly inside chrome://ecoshop before opening a tab.',
    ],
  },
];

export const SEARCH_CORPUS: SearchResult[] = [
  {
    id: 'sr-1',
    title: 'Reforestation — Principles, Native Species & Global Corridors',
    url: 'https://en.wikipedia.org/wiki/Reforestation',
    domain: 'en.wikipedia.org',
    snippet:
      'Overview of ecological restoration, assisted natural regeneration, mangrove blue carbon, and long-term canopy monitoring methods worldwide.',
    category: 'Reference',
    isGreenVerified: true,
    greenBadgeLabel: 'Green-hosted',
    estimatedCarbonPerLoad: 0.14,
    typicalAdsBlocked: 0,
  },
  {
    id: 'sr-2',
    title: 'Ecosia — Active Planting Regions & Financial Transparency',
    url: 'https://www.ecosia.org',
    domain: 'ecosia.org',
    snippet:
      'Independent monthly financial reports, solar-powered server infrastructure, and biodiversity-first tree planting projects across 35 countries.',
    category: 'Climate',
    isGreenVerified: true,
    greenBadgeLabel: 'B-Corp · Carbon Negative',
    estimatedCarbonPerLoad: 0.11,
    typicalAdsBlocked: 2,
  },
  {
    id: 'sr-3',
    title: 'Trees for the Future — Forest Garden Training Program',
    url: 'https://trees.org',
    domain: 'trees.org',
    snippet:
      'Partnering with farming families across Sub-Saharan Africa to revitalize degraded soil through multi-layer agroforestry and native shade trees.',
    category: 'Nonprofit',
    isGreenVerified: true,
    greenBadgeLabel: 'Verified Nonprofit',
    estimatedCarbonPerLoad: 0.18,
    typicalAdsBlocked: 3,
  },
  {
    id: 'sr-4',
    title: 'Patagonia Worn Wear — Repaired Outdoor Gear & Trade-In',
    url: 'https://wornwear.patagonia.com',
    domain: 'wornwear.patagonia.com',
    snippet:
      'Shop inspected refurbished jackets and packs. Chrome Eco automatically activates 5 trees planted per $100 with zero extra fees.',
    category: 'Shopping',
    isGreenVerified: true,
    greenBadgeLabel: 'B-Corp · 1% for the Planet',
    estimatedCarbonPerLoad: 0.29,
    typicalAdsBlocked: 6,
    isEcoShopPartner: true,
    treeBackRate: '5 trees / $100',
  },
  {
    id: 'sr-5',
    title: 'Global Mangrove Watch — Coastal Restoration & Storm Resilience',
    url: 'https://www.globalmangrovewatch.org',
    domain: 'globalmangrovewatch.org',
    snippet:
      'Open-access satellite map tracking mangrove canopy extent, carbon density, and priority restoration estuaries across Kenya, Madagascar, and Indonesia.',
    category: 'Science',
    isGreenVerified: true,
    greenBadgeLabel: 'Open Climate Data',
    estimatedCarbonPerLoad: 0.22,
    typicalAdsBlocked: 4,
  },
  {
    id: 'sr-6',
    title: 'Blueland — Plastic-Free Home Cleaning Refills',
    url: 'https://blueland.com',
    domain: 'blueland.com',
    snippet:
      'Refillable glass bottles paired with dissolving cleaning tablets. Every order triggers Tree-Back reforestation and coastal plastic removal.',
    category: 'Shopping',
    isGreenVerified: true,
    greenBadgeLabel: 'B-Corp · Plastic-Free',
    estimatedCarbonPerLoad: 0.34,
    typicalAdsBlocked: 11,
    isEcoShopPartner: true,
    treeBackRate: '6 trees / $100',
  },
  {
    id: 'sr-7',
    title: 'Weather Earth — Regional Rainy-Season Forecasts for Growers',
    url: 'https://weather.earth/forecast',
    domain: 'weather.earth',
    snippet:
      'Ad-free regional precipitation outlooks, soil moisture charts, and seasonal monsoon advisories used by planting crews and gardeners.',
    category: 'Weather',
    isGreenVerified: true,
    greenBadgeLabel: 'Low-Carbon Site',
    estimatedCarbonPerLoad: 0.19,
    typicalAdsBlocked: 5,
  },
  {
    id: 'sr-8',
    title: 'Low-Carbon Web Design Guide — Cutting Page Weight & Emissions',
    url: 'https://sustainablewebdesign.org',
    domain: 'sustainablewebdesign.org',
    snippet:
      'Practical techniques for reducing transfer size, eliminating heavy ad trackers, and estimating kilowatt-hours per web page load.',
    category: 'Technology',
    isGreenVerified: true,
    greenBadgeLabel: 'Carbon Neutral',
    estimatedCarbonPerLoad: 0.09,
    typicalAdsBlocked: 0,
  },
];

export function buildSearchResults(query: string): {
  results: SearchResult[];
  partnerAd: {
    title: string;
    domain: string;
    url: string;
    description: string;
    fundingNote: string;
  };
} {
  const q = query.trim().toLowerCase();
  if (!q) {
    return {
      results: SEARCH_CORPUS,
      partnerAd: {
        title: 'tentree — Organic Basics That Plant 10 Trees Per $100',
        domain: 'tentree.com',
        url: 'https://tentree.com',
        description:
          'Climate-neutral everyday apparel crafted from hemp and organic cotton. 100% of ad net profit funds verified reforestation.',
        fundingNote: 'Privacy-safe climate partner ad',
      },
    };
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = SEARCH_CORPUS.map((item) => {
    const haystack = `${item.title} ${item.snippet} ${item.domain} ${item.category}`.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) score += 3;
      if (item.title.toLowerCase().includes(token)) score += 2;
    }
    return { item, score };
  });

  const matched = scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);

  // Add a contextual guide entry tailored to the query if fewer than 4 exact matches
  const fallbackContextual: SearchResult[] =
    matched.length < 4
      ? [
          {
            id: `dyn-${q}`,
            title: `${query} — Sustainability & Carbon Impact Overview`,
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(query.replace(/\s+/g, '_'))}`,
            domain: 'en.wikipedia.org',
            snippet: `Verified reference guide summarizing ecological background, open climate data, and current research related to "${query}".`,
            category: 'Reference',
            isGreenVerified: true,
            greenBadgeLabel: 'Green-hosted',
            estimatedCarbonPerLoad: 0.16,
            typicalAdsBlocked: 2,
          },
          {
            id: `dyn-org-${q}`,
            title: `Community projects working on ${query}`,
            url: 'https://trees.org',
            domain: 'trees.org',
            snippet: `Field updates, transparent funding reports, and local partners advancing measurable progress around ${query}.`,
            category: 'Climate',
            isGreenVerified: true,
            greenBadgeLabel: 'Verified Nonprofit',
            estimatedCarbonPerLoad: 0.21,
            typicalAdsBlocked: 4,
          },
        ]
      : [];

  const combined = [...matched, ...fallbackContextual, ...SEARCH_CORPUS]
    .filter((item, idx, arr) => arr.findIndex((other) => other.url === item.url) === idx)
    .slice(0, 6);

  return {
    results: combined,
    partnerAd: {
      title: 'tentree — Organic Apparel Funding Reforestation',
      domain: 'tentree.com',
      url: 'https://tentree.com',
      description: `Climate-safe sponsored link related to "${query}". Zero third-party tracking; net profit goes directly to environmental nonprofits.`,
      fundingNote: 'Privacy-safe climate partner ad · 100% net profit donated',
    },
  };
}
