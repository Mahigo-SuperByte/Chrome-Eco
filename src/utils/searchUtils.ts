export interface GreenDomainInfo {
  isGreenVerified: boolean;
  greenBadgeLabel?: string;
}

export interface LiveSearchResultItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  isGreenVerified: boolean;
  greenBadgeLabel?: string;
  estimatedCarbonPerLoad: number;
  typicalAdsBlocked: number;
  isEcoShopPartner?: boolean;
  treeBackRate?: string;
}

export interface LiveSearchResponse {
  query: string;
  mode: 'all' | 'climate' | 'news' | 'shopping' | 'reference';
  summary: string;
  results: LiveSearchResultItem[];
  relatedQueries: string[];
  partnerAd?: {
    title: string;
    domain: string;
    url: string;
    description: string;
    fundingNote: string;
  };
  searchTimeMs: number;
  sourceCount: number;
}

const GREEN_DOMAIN_RULES: Array<{ match: RegExp; label: string }> = [
  { match: /(^|\.)ecosia\.org$/i, label: 'B-Corp · Carbon Negative' },
  { match: /(^|\.)wikipedia\.org$/i, label: 'Green-hosted' },
  { match: /(^|\.)trees\.org$/i, label: 'Verified Nonprofit' },
  { match: /(^|\.)patagonia\.com$/i, label: 'B-Corp · 1% for the Planet' },
  { match: /(^|\.)blueland\.com$/i, label: 'B-Corp · Plastic-Free' },
  { match: /(^|\.)tentree\.com$/i, label: 'B-Corp · Climate Neutral' },
  { match: /(^|\.)frame\.work$/i, label: 'Right-to-Repair' },
  { match: /(^|\.)fairphone\.com$/i, label: 'B-Corp · Fairtrade' },
  { match: /(^|\.)grove\.co$/i, label: 'B-Corp · Carbon Neutral' },
  { match: /(^|\.)intrepidtravel\.com$/i, label: 'B-Corp · Science-Based' },
  { match: /(^|\.)packagefreeshop\.com$/i, label: 'Zero-Waste Certified' },
  { match: /(^|\.)globalmangrovewatch\.org$/i, label: 'Open Climate Data' },
  { match: /(^|\.)sustainablewebdesign\.org$/i, label: 'Carbon Neutral' },
  { match: /(^|\.)un\.org$/i, label: 'Public Climate Resource' },
  { match: /(^|\.)ipcc\.ch$/i, label: 'Verified Climate Science' },
  { match: /(^|\.)wwf\.org$/i, label: 'Conservation Nonprofit' },
  { match: /(^|\.)worldwildlife\.org$/i, label: 'Conservation Nonprofit' },
  { match: /(^|\.)nature\.org$/i, label: 'Conservation Nonprofit' },
  { match: /(^|\.)nasa\.gov$/i, label: 'Open Science · Low Tracker' },
  { match: /(^|\.)noaa\.gov$/i, label: 'Open Climate Data' },
  { match: /(^|\.)epa\.gov$/i, label: 'Public Environmental Agency' },
  { match: /(^|\.)theguardian\.com$/i, label: 'Climate Pledge Publisher' },
  { match: /(^|\.)bbc\.(com|co\.uk)$/i, label: 'Low-Ad Public Broadcaster' },
  { match: /(^|\.)npr\.org$/i, label: 'Public Nonprofit Media' },
  { match: /(^|\.)reuters\.com$/i, label: 'Independent News' },
];

const ECO_PARTNER_MAP: Record<string, string> = {
  'wornwear.patagonia.com': '5 trees / $100',
  'patagonia.com': '5 trees / $100',
  'blueland.com': '6 trees / $100',
  'frame.work': '3 trees / $100',
  'tentree.com': '10 trees / $100',
  'grove.co': '4 trees / $100',
  'shop.fairphone.com': '4 trees / $100',
  'fairphone.com': '4 trees / $100',
  'intrepidtravel.com': '4 trees / $100',
  'packagefreeshop.com': '7 trees / $100',
};

/**
 * Ensures only safe http/https URLs are rendered as clickable links.
 */
export function sanitizeExternalUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractSafeHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return rawUrl.replace(/^https?:\/\//i, '').split('/')[0].replace(/^www\./i, '').toLowerCase();
  }
}

export function classifyGreenDomain(domain: string): GreenDomainInfo {
  const clean = domain.replace(/^www\./i, '').toLowerCase();
  for (const rule of GREEN_DOMAIN_RULES) {
    if (rule.match.test(clean)) {
      return {
        isGreenVerified: true,
        greenBadgeLabel: rule.label,
      };
    }
  }
  if (clean.endsWith('.gov') || clean.endsWith('.edu')) {
    return {
      isGreenVerified: true,
      greenBadgeLabel: 'Public Research Resource',
    };
  }
  return { isGreenVerified: false };
}

export function getEcoPartnerRate(domain: string): string | undefined {
  const clean = domain.replace(/^www\./i, '').toLowerCase();
  return ECO_PARTNER_MAP[clean];
}

export function estimateResultCarbon(domain: string, isGreenVerified: boolean): number {
  let hash = 0;
  for (let i = 0; i < domain.length; i += 1) {
    hash = (hash * 31 + domain.charCodeAt(i)) & 0xffff;
  }
  const base = isGreenVerified ? 0.11 : 0.24;
  const jitter = (hash % 18) / 100;
  return Number((base + jitter).toFixed(2));
}

export function estimateTypicalAdsBlocked(domain: string, isGreenVerified: boolean): number {
  if (domain.includes('wikipedia') || domain.endsWith('.gov') || domain.endsWith('.edu')) {
    return 0;
  }
  let hash = 0;
  for (let i = 0; i < domain.length; i += 1) {
    hash = (hash * 17 + domain.charCodeAt(i)) & 0xff;
  }
  if (isGreenVerified) {
    return 1 + (hash % 4);
  }
  return 5 + (hash % 14);
}

/**
 * Deduplicates results by normalized URL and strips unsafe protocols.
 */
export function dedupeSearchResults(items: LiveSearchResultItem[]): LiveSearchResultItem[] {
  const seen = new Set<string>();
  const out: LiveSearchResultItem[] = [];

  for (const item of items) {
    const safeUrl = sanitizeExternalUrl(item.url);
    if (!safeUrl) continue;
    const key = safeUrl.replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...item, url: safeUrl });
  }
  return out;
}

/**
 * Builds clean related search suggestions tailored to the user's query.
 */
export function buildRelatedQueries(query: string, mode: string): string[] {
  const clean = query.trim();
  if (!clean) {
    return [
      'latest reforestation projects 2026',
      'ocean plastic cleanup breakthroughs',
      'renewable energy news today',
      'sustainable brands B-Corp list',
    ];
  }
  const base = clean.replace(/[?.!]+$/, '');
  const list = [
    `${base} latest news`,
    `${base} climate impact`,
    `${base} verified sources`,
    mode === 'shopping' ? `sustainable ${base} alternatives` : `${base} explained`,
  ];
  return Array.from(new Set(list)).slice(0, 4);
}

/**
 * Decodes common HTML entities to plain text safely.
 */
export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
    });
}

export function stripHtmlTags(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts real target URL if DuckDuckGo Lite wraps links via /l/?uddg=...
 */
export function unwrapDuckDuckGoUrl(rawHref: string): string | null {
  const decoded = decodeHtmlEntities(rawHref).trim();
  if (!decoded) return null;

  const normalized = decoded.startsWith('//') ? `https:${decoded}` : decoded;

  if (normalized.includes('uddg=')) {
    try {
      const full = normalized.startsWith('http') ? normalized : `https://duckduckgo.com${normalized}`;
      const urlObj = new URL(full);
      const target = urlObj.searchParams.get('uddg');
      if (target) return sanitizeExternalUrl(target);
    } catch {
      return null;
    }
  }

  return sanitizeExternalUrl(normalized);
}

export interface ParsedWebResult {
  title: string;
  url: string;
  snippet: string;
}

/**
 * Parses real web search results from DuckDuckGo Lite HTML safely into plain-text items.
 */
export function parseDuckDuckGoLiteHtml(html: string): ParsedWebResult[] {
  const results: ParsedWebResult[] = [];

  // Match each anchor carrying class="result-link"
  const linkRegex = /<a[^>]*href=(?:"([^"]+)"|'([^']+)')[^>]*class=(?:"[^"]*result-link[^"]*"|'[^']*result-link[^']*')[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<td[^>]*class=(?:"[^"]*result-snippet[^"]*"|'[^']*result-snippet[^']*')[^>]*>([\s\S]*?)<\/td>/gi;

  const links: Array<{ href: string; title: string; index: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const href = match[1] || match[2] || '';
    const title = stripHtmlTags(match[3] || '');
    if (href && title) {
      links.push({ href, title, index: match.index });
    }
  }

  const snippets: Array<{ text: string; index: number }> = [];
  while ((match = snippetRegex.exec(html)) !== null) {
    const text = stripHtmlTags(match[1] || '');
    snippets.push({ text, index: match.index });
  }

  let snippetCursor = 0;
  for (let i = 0; i < links.length; i += 1) {
    const link = links[i];
    const nextLinkIndex = i + 1 < links.length ? links[i + 1].index : html.length;
    const safeUrl = unwrapDuckDuckGoUrl(link.href);
    if (!safeUrl) continue;

    let snippet = '';
    while (snippetCursor < snippets.length && snippets[snippetCursor].index < link.index) {
      snippetCursor += 1;
    }
    if (
      snippetCursor < snippets.length &&
      snippets[snippetCursor].index > link.index &&
      snippets[snippetCursor].index < nextLinkIndex
    ) {
      snippet = snippets[snippetCursor].text;
      snippetCursor += 1;
    }

    // Skip DuckDuckGo internal ad/navigation redirects
    if (safeUrl.includes('duckduckgo.com/y.js')) continue;

    results.push({
      title: link.title,
      url: safeUrl,
      snippet: snippet || `Live web result from ${extractSafeHostname(safeUrl)}.`,
    });
  }

  return results;
}

