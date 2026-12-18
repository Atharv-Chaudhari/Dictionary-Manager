import dns from 'node:dns/promises';
import net from 'node:net';
import * as cheerio from 'cheerio';
import type {
  ScrapedCandidateWord,
  ScrapedWebpageResult,
  ScrapedWordPackage,
  ScrapeSourceMeta,
  WordSense,
} from './types.ts';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WIKI_UA = 'WordShelfDictionaryManager/1.0 (https://github.com/Atharv-Chaudhari/Dictionary-Manager)';
const TIMEOUT_MS = 9000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 300;
const discoverCache = new Map<string, { value: DiscoverResult; expires: number }>();

export type DiscoverType = 'gifs' | 'videos' | 'stills' | 'web' | 'images';

export interface DiscoverItem {
  title?: string;
  id?: string;
  channel?: string;
  duration?: string;
  thumb?: string;
  watchUrl?: string;
  gif?: string;
  mp4?: string;
  pageUrl?: string;
  user?: string;
  url?: string;
  host?: string;
  description?: string;
  poster?: string;
  scenes?: string[];
  year?: number | null;
  kind?: string;
  source?: string;
}

export interface DiscoverResult {
  enabled: boolean;
  mode: 'api' | 'scraped';
  sourceLabel: string;
  items: DiscoverItem[];
  next: string | null;
}

function cleanText(input: string, max = 500): string {
  return String(input || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function stripHtmlToText(html: string, max = 1500): string {
  if (!html) return '';
  const $ = cheerio.load(`<div>${html}</div>`);
  return cleanText($('div').text(), max);
}

function safeHttpUrl(value: unknown, allowedHosts?: string[]): string {
  if (typeof value !== 'string' || value.length > 2048) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (allowedHosts && !allowedHosts.some((h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`))) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe80:')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateIp(lower.slice(7));
    }
  }
  return false;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please enter a valid http:// or https:// URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Local and internal network addresses cannot be scraped.');
  }

  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error('Private or loopback IP addresses cannot be scraped.');
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records.length || records.some((r) => isPrivateIp(r.address))) {
      throw new Error('Target host resolves to a restricted network address.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted')) throw err;
    throw new Error('Could not resolve target hostname.');
  }

  return parsed;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextSafe(url: string, headers: Record<string, string> = {}): Promise<string> {
  const res = await fetchWithTimeout(url, { headers });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return await res.text();
}

async function fetchJsonSafe<T = unknown>(url: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetchWithTimeout(url, {
    headers: { Accept: 'application/json', ...headers },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

// ============================================================================
// 1. SCRAPING DISCOVERY PROVIDERS (videos, gifs, images, web, stills)
// ============================================================================

function decodeBingRedirect(rawHref: string): string {
  const href = safeHttpUrl(rawHref);
  if (!href) return '';
  try {
    const parsed = new URL(href);
    if (parsed.hostname.endsWith('bing.com') && parsed.pathname.startsWith('/ck/')) {
      const encoded = parsed.searchParams.get('u');
      if (encoded && encoded.startsWith('a1')) {
        const b64 = encoded.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        const safeDecoded = safeHttpUrl(decoded);
        if (safeDecoded) return safeDecoded;
      }
    }
    return href;
  } catch {
    return href;
  }
}

async function scrapeYouTubeVideos(query: string, cursor: string | null): Promise<DiscoverResult> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (apiKey) {
    const params = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      videoEmbeddable: 'true',
      safeSearch: 'moderate',
      maxResults: '12',
      q: query,
      key: apiKey,
    });
    if (cursor && /^[\w-]{1,100}$/.test(cursor)) params.set('pageToken', cursor);
    const data = await fetchJsonSafe<{
      items?: Array<{
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          channelTitle?: string;
          thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
        };
      }>;
      nextPageToken?: string;
    }>(`https://www.googleapis.com/youtube/v3/search?${params}`);
    const items: DiscoverItem[] = (data.items || [])
      .filter((item) => /^[\w-]{11}$/.test(item?.id?.videoId || ''))
      .map((item) => ({
        id: item.id!.videoId!,
        title: cleanText(item.snippet?.title || '', 200),
        channel: cleanText(item.snippet?.channelTitle || '', 120),
        thumb: safeHttpUrl(
          item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url,
          ['ytimg.com']
        ),
        watchUrl: `https://www.youtube.com/watch?v=${item.id!.videoId!}`,
      }));
    return {
      enabled: true,
      mode: 'api',
      sourceLabel: 'YouTube Data API',
      items,
      next: typeof data.nextPageToken === 'string' ? data.nextPageToken : null,
    };
  }

  const offset = Math.max(0, Number.parseInt(cursor || '0', 10) || 0);
  const html = await fetchTextSafe(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
  );
  const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
  if (!match) {
    return { enabled: true, mode: 'scraped', sourceLabel: 'YouTube Web Scraper', items: [], next: null };
  }

  const data = JSON.parse(match[1]) as unknown;
  const collected: DiscoverItem[] = [];
  const seen = new Set<string>();

  function walk(node: unknown): void {
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
      const v = obj.videoRenderer as Record<string, unknown>;
      const id = typeof v.videoId === 'string' ? v.videoId : '';
      if (/^[\w-]{11}$/.test(id) && !seen.has(id)) {
        seen.add(id);
        const titleRuns = (v.title as { runs?: Array<{ text?: string }> })?.runs;
        const ownerRuns = (v.ownerText as { runs?: Array<{ text?: string }> })?.runs;
        const lengthText = (v.lengthText as { simpleText?: string })?.simpleText || '';
        const thumbs = (v.thumbnail as { thumbnails?: Array<{ url?: string }> })?.thumbnails || [];
        const thumbUrl = safeHttpUrl(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url, ['ytimg.com']);
        collected.push({
          id,
          title: cleanText((titleRuns || []).map((r) => r.text || '').join(''), 200),
          channel: cleanText(ownerRuns?.[0]?.text || 'YouTube', 120),
          duration: cleanText(lengthText, 24),
          thumb: thumbUrl || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          watchUrl: `https://www.youtube.com/watch?v=${id}`,
        });
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
    } else {
      for (const val of Object.values(obj)) walk(val);
    }
  }

  walk(data);
  const pageSize = 12;
  const slice = collected.slice(offset, offset + pageSize);
  const next = offset + pageSize < collected.length ? String(offset + pageSize) : null;
  return {
    enabled: true,
    mode: 'scraped',
    sourceLabel: 'YouTube Web Scraper',
    items: slice,
    next,
  };
}

async function scrapeGifs(query: string, cursor: string | null): Promise<DiscoverResult> {
  const apiKey = process.env.GIPHY_API_KEY;
  if (apiKey) {
    const offset = Math.max(0, Number.parseInt(cursor || '0', 10) || 0);
    const params = new URLSearchParams({
      q: query,
      limit: '16',
      offset: String(offset),
      rating: 'pg-13',
      lang: 'en',
      api_key: apiKey,
    });
    const data = await fetchJsonSafe<{
      data?: Array<{
        title?: string;
        url?: string;
        username?: string;
        images?: { fixed_height?: { url?: string; mp4?: string } };
      }>;
      pagination?: { count?: number; total_count?: number };
    }>(`https://api.giphy.com/v1/gifs/search?${params}`);
    const items: DiscoverItem[] = (data.data || [])
      .map((gif) => ({
        title: cleanText(gif.title || 'GIF', 200),
        gif: safeHttpUrl(gif.images?.fixed_height?.url, ['giphy.com']),
        mp4: safeHttpUrl(gif.images?.fixed_height?.mp4, ['giphy.com']),
        pageUrl: safeHttpUrl(gif.url, ['giphy.com']),
        user: cleanText(gif.username || '', 80),
        source: 'GIPHY',
      }))
      .filter((i) => i.gif && i.pageUrl);
    const count = Number(data.pagination?.count) || 0;
    const total = Number(data.pagination?.total_count) || 0;
    return {
      enabled: true,
      mode: 'api',
      sourceLabel: 'GIPHY API',
      items,
      next: count > 0 && offset + count < total ? String(offset + count) : null,
    };
  }

  const offset = Math.max(0, Number.parseInt(cursor || '0', 10) || 0);
  const slug = encodeURIComponent(query.trim().replace(/\s+/g, '-'));
  const [giphyRes, tenorRes] = await Promise.allSettled([
    fetchTextSafe(`https://giphy.com/search/${slug}`),
    fetchTextSafe(`https://tenor.com/search/${slug}-gifs`),
  ]);

  const items: DiscoverItem[] = [];
  const seen = new Set<string>();

  if (giphyRes.status === 'fulfilled') {
    const idMatches =
      giphyRes.value.match(
        /https:\/\/media\d*\.giphy\.com\/media\/(?:v1\.[^/]+\/)?([a-zA-Z0-9]{8,22})\//g
      ) || [];
    for (const raw of idMatches) {
      const idMatch = raw.match(/\/([a-zA-Z0-9]{8,22})\/$/);
      const id = idMatch?.[1];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      items.push({
        title: `${query} GIF`,
        gif: `https://media.giphy.com/media/${id}/200.gif`,
        pageUrl: `https://giphy.com/gifs/${id}`,
        user: 'GIPHY',
        source: 'GIPHY',
      });
    }
  }

  if (tenorRes.status === 'fulfilled') {
    const tenorMatches =
      tenorRes.value.match(/https:\/\/media1?\.tenor\.com\/m\/[a-zA-Z0-9_-]+\/[^"'\s]+\.gif/g) || [];
    for (const gifUrl of tenorMatches) {
      const safe = safeHttpUrl(gifUrl, ['tenor.com']);
      if (!safe || seen.has(safe)) continue;
      seen.add(safe);
      items.push({
        title: `${query} GIF`,
        gif: safe,
        pageUrl: `https://tenor.com/search/${slug}-gifs`,
        user: 'Tenor',
        source: 'Tenor',
      });
    }
  }

  const pageSize = 12;
  const slice = items.slice(offset, offset + pageSize);
  const next = offset + pageSize < items.length ? String(offset + pageSize) : null;
  return {
    enabled: true,
    mode: 'scraped',
    sourceLabel: 'GIPHY & Tenor Scraper',
    items: slice,
    next,
  };
}

async function scrapeWebImages(query: string, cursor: string | null): Promise<DiscoverResult> {
  const apiKey = process.env.BRAVE_API_KEY;
  if (apiKey) {
    const params = new URLSearchParams({ q: query, count: '24', safesearch: 'strict' });
    const data = await fetchJsonSafe<{
      results?: Array<{ title?: string; url?: string; thumbnail?: { src?: string } }>;
    }>(`https://api.search.brave.com/res/v1/images/search?${params}`, {
      'X-Subscription-Token': apiKey,
    });
    const items: DiscoverItem[] = (data.results || [])
      .map((r) => {
        const pageUrl = safeHttpUrl(r.url);
        return {
          title: cleanText(r.title || '', 200),
          thumb: safeHttpUrl(r.thumbnail?.src),
          pageUrl,
          host: pageUrl ? new URL(pageUrl).hostname.replace(/^www\./, '') : '',
        };
      })
      .filter((i) => i.thumb && i.pageUrl);
    return {
      enabled: true,
      mode: 'api',
      sourceLabel: 'Brave Image Search',
      items,
      next: null,
    };
  }

  const first = Math.max(1, (Number.parseInt(cursor || '0', 10) || 0) + 1);
  const html = await fetchTextSafe(
    `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&adlt=strict&first=${first}`
  );
  const $ = cheerio.load(html);
  const items: DiscoverItem[] = [];
  const seen = new Set<string>();

  $('a.iusc').each((_, el) => {
    const rawM = $(el).attr('m');
    if (!rawM) return;
    try {
      const parsed = JSON.parse(rawM) as {
        murl?: string;
        turl?: string;
        purl?: string;
        t?: string;
      };
      const thumb = safeHttpUrl(parsed.turl) || safeHttpUrl(parsed.murl);
      const pageUrl = safeHttpUrl(parsed.purl) || safeHttpUrl(parsed.murl);
      if (!thumb || !pageUrl || seen.has(thumb)) return;
      seen.add(thumb);
      items.push({
        title: cleanText(parsed.t || query, 200),
        thumb,
        url: safeHttpUrl(parsed.murl) || thumb,
        pageUrl,
        host: new URL(pageUrl).hostname.replace(/^www\./, ''),
      });
    } catch {
      // Skip malformed card metadata
    }
  });

  const sliced = items.slice(0, 18);
  return {
    enabled: true,
    mode: 'scraped',
    sourceLabel: 'Bing Image Scraper',
    items: sliced,
    next: sliced.length >= 15 && first < 60 ? String(first + 18) : null,
  };
}

async function scrapeWebSearch(query: string, cursor: string | null): Promise<DiscoverResult> {
  const apiKey = process.env.BRAVE_API_KEY;
  if (apiKey) {
    const page = Math.min(Math.max(0, Number.parseInt(cursor || '0', 10) || 0), 9);
    const params = new URLSearchParams({
      q: query,
      count: '10',
      offset: String(page),
      safesearch: 'moderate',
      text_decorations: 'false',
    });
    const data = await fetchJsonSafe<{
      web?: {
        results?: Array<{
          title?: string;
          url?: string;
          description?: string;
          thumbnail?: { src?: string };
        }>;
      };
      query?: { more_results_available?: boolean };
    }>(`https://api.search.brave.com/res/v1/web/search?${params}`, {
      'X-Subscription-Token': apiKey,
    });
    const items: DiscoverItem[] = (data.web?.results || [])
      .map((r) => {
        const url = safeHttpUrl(r.url);
        return {
          title: cleanText(r.title || '', 200),
          url,
          host: url ? new URL(url).hostname.replace(/^www\./, '') : '',
          description: cleanText(r.description || '', 400),
          thumb: safeHttpUrl(r.thumbnail?.src),
        };
      })
      .filter((i) => i.url && i.title);
    return {
      enabled: true,
      mode: 'api',
      sourceLabel: 'Brave Web Search',
      items,
      next: data.query?.more_results_available && page < 9 ? String(page + 1) : null,
    };
  }

  const first = Math.max(1, (Number.parseInt(cursor || '0', 10) || 0) + 1);
  const html = await fetchTextSafe(
    `https://www.bing.com/search?q=${encodeURIComponent(query)}&first=${first}`
  );
  const $ = cheerio.load(html);
  const items: DiscoverItem[] = [];
  const seen = new Set<string>();

  $('li.b_algo').each((_, el) => {
    const link = $(el).find('h2 a').first();
    const title = cleanText(link.text(), 200);
    const decodedUrl = decodeBingRedirect(link.attr('href') || '');
    const description = cleanText(
      $(el).find('.b_caption p, .b_algoSlug, p').first().text(),
      400
    );
    if (!title || !decodedUrl || seen.has(decodedUrl)) return;
    seen.add(decodedUrl);
    items.push({
      title,
      url: decodedUrl,
      host: new URL(decodedUrl).hostname.replace(/^www\./, ''),
      description: description || 'Open page to inspect full context.',
    });
  });

  return {
    enabled: true,
    mode: 'scraped',
    sourceLabel: 'Bing Web Scraper',
    items: items.slice(0, 10),
    next: items.length >= 8 && first < 50 ? String(first + 10) : null,
  };
}

async function scrapeFilmStills(query: string, year: number | null): Promise<DiscoverResult> {
  const apiKey = process.env.TMDB_API_KEY;
  if (apiKey) {
    const bearer = /^eyJ/.test(apiKey);
    const headers: Record<string, string> = bearer ? { Authorization: `Bearer ${apiKey}` } : {};
    const keyParam = bearer ? '' : `&api_key=${encodeURIComponent(apiKey)}`;
    const search = await fetchJsonSafe<{
      results?: Array<{
        id: number;
        media_type: string;
        title?: string;
        name?: string;
        release_date?: string;
        first_air_date?: string;
        poster_path?: string;
        backdrop_path?: string;
      }>;
    }>(
      `https://api.themoviedb.org/3/search/multi?query=${encodeURIComponent(query)}&include_adult=false${keyParam}`,
      headers
    );
    const candidates = (search.results || []).filter(
      (r) => (r.media_type === 'movie' || r.media_type === 'tv') && (r.poster_path || r.backdrop_path)
    );
    const yearOf = (r: { release_date?: string; first_air_date?: string }) =>
      Number(String(r.release_date || r.first_air_date || '').slice(0, 4));
    const match = (year && candidates.find((r) => yearOf(r) === year)) || candidates[0];
    if (match) {
      const img = (p?: string, size = 'w780') =>
        typeof p === 'string' && /^\/[\w.-]+$/.test(p) ? `https://image.tmdb.org/t/p/${size}${p}` : '';
      return {
        enabled: true,
        mode: 'api',
        sourceLabel: 'TMDB API',
        items: [
          {
            title: cleanText(match.title || match.name || query, 200),
            year: yearOf(match) || null,
            kind: match.media_type,
            poster: img(match.poster_path, 'w342'),
            scenes: match.backdrop_path ? [img(match.backdrop_path, 'w780')] : [],
            pageUrl: `https://www.themoviedb.org/${match.media_type}/${match.id}`,
          },
        ],
        next: null,
      };
    }
  }

  // Fallback: TVMaze for TV shows + Bing Images for film/TV stills
  try {
    const tvResults = await fetchJsonSafe<
      Array<{
        show?: {
          name?: string;
          premiered?: string;
          url?: string;
          image?: { medium?: string; original?: string };
        };
      }>
    >(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`);
    const tvMatch = tvResults.find((r) => r.show?.image?.medium || r.show?.image?.original);
    if (tvMatch?.show && tvMatch.show.name?.toLowerCase().includes(query.toLowerCase().slice(0, 5))) {
      const poster = safeHttpUrl(tvMatch.show.image?.medium || tvMatch.show.image?.original);
      const scene = safeHttpUrl(tvMatch.show.image?.original || tvMatch.show.image?.medium);
      if (poster) {
        return {
          enabled: true,
          mode: 'scraped',
          sourceLabel: 'TVMaze & Web Image Scraper',
          items: [
            {
              title: cleanText(tvMatch.show.name, 200),
              year: tvMatch.show.premiered ? Number(tvMatch.show.premiered.slice(0, 4)) : year,
              kind: 'tv',
              poster,
              scenes: scene ? [scene] : [],
              pageUrl: safeHttpUrl(tvMatch.show.url) || '',
            },
          ],
          next: null,
        };
      }
    }
  } catch {
    // Fall through to Bing Image scraper
  }

  const imgQuery = `${query}${year ? ` ${year}` : ''} movie scene still`;
  const scraped = await scrapeWebImages(imgQuery, null);
  const firstItem = scraped.items[0];
  if (!firstItem) {
    return {
      enabled: true,
      mode: 'scraped',
      sourceLabel: 'Web Still Scraper',
      items: [],
      next: null,
    };
  }
  return {
    enabled: true,
    mode: 'scraped',
    sourceLabel: 'Web Still Scraper',
    items: [
      {
        title: query,
        year,
        kind: 'film',
        poster: firstItem.thumb || '',
        scenes: scraped.items
          .slice(0, 4)
          .map((i) => i.url || i.thumb || '')
          .filter(Boolean),
        pageUrl: firstItem.pageUrl || '',
      },
    ],
    next: null,
  };
}

export async function discoverMedia(params: {
  type: DiscoverType;
  query: string;
  year?: number | null;
  cursor?: string | null;
}): Promise<DiscoverResult> {
  const { type, query, year = null, cursor = null } = params;
  const cacheKey = `${type}\u0000${query.toLocaleLowerCase()}\u0000${year || ''}\u0000${cursor || ''}`;
  const hit = discoverCache.get(cacheKey);
  if (hit && hit.expires > Date.now()) {
    return hit.value;
  }

  let result: DiscoverResult;
  if (type === 'videos') result = await scrapeYouTubeVideos(query, cursor);
  else if (type === 'gifs') result = await scrapeGifs(query, cursor);
  else if (type === 'images') result = await scrapeWebImages(query, cursor);
  else if (type === 'web') result = await scrapeWebSearch(query, cursor);
  else result = await scrapeFilmStills(query, year);

  if (discoverCache.size >= CACHE_MAX) {
    const oldest = discoverCache.keys().next().value;
    if (oldest) discoverCache.delete(oldest);
  }
  discoverCache.set(cacheKey, { value: result, expires: Date.now() + CACHE_TTL_MS });
  return result;
}

// ============================================================================
// 2. MULTI-SOURCE DICTIONARY WEB SCRAPER (/api/scrape/word)
// ============================================================================

async function scrapeFreeDictionary(word: string): Promise<{
  senses: WordSense[];
  pronunciation: string;
  meta: ScrapeSourceMeta;
}> {
  const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`;
  try {
    const entries = await fetchJsonSafe<
      Array<{
        phonetic?: string;
        phonetics?: Array<{ text?: string }>;
        meanings?: Array<{
          partOfSpeech?: string;
          definitions?: Array<{
            definition?: string;
            example?: string;
            synonyms?: string[];
            antonyms?: string[];
          }>;
        }>;
      }>
    >(url);
    const senses: WordSense[] = [];
    let pronunciation = '';
    for (const entry of entries || []) {
      pronunciation =
        pronunciation || entry.phonetic || entry.phonetics?.find((p) => p.text)?.text || '';
      for (const meaning of entry.meanings || []) {
        for (const def of meaning.definitions || []) {
          if (!def.definition) continue;
          senses.push({
            definition: cleanText(def.definition, 2000),
            partOfSpeech: meaning.partOfSpeech || 'unknown',
            examples: def.example ? [cleanText(def.example, 600)] : [],
            synonyms: (def.synonyms || []).slice(0, 12),
            antonyms: (def.antonyms || []).slice(0, 12),
            sources: ['Free Dictionary'],
            sourceUrl: 'https://dictionaryapi.dev/',
          });
        }
      }
    }
    return {
      senses: senses.slice(0, 10),
      pronunciation,
      meta: {
        name: 'Free Dictionary',
        url: 'https://dictionaryapi.dev/',
        status: senses.length ? 'ok' : 'empty',
        count: senses.length,
      },
    };
  } catch (err) {
    return {
      senses: [],
      pronunciation: '',
      meta: {
        name: 'Free Dictionary',
        url: 'https://dictionaryapi.dev/',
        status: 'empty',
        count: 0,
        note: err instanceof Error ? err.message : 'Not found',
      },
    };
  }
}

async function scrapeWiktionary(word: string): Promise<{
  senses: WordSense[];
  meta: ScrapeSourceMeta;
}> {
  const pageUrl = `https://en.wiktionary.org/wiki/${encodeURIComponent(word.replace(/\s+/g, '_'))}`;
  try {
    const data = await fetchJsonSafe<
      Record<
        string,
        Array<{
          partOfSpeech?: string;
          language?: string;
          definitions?: Array<{
            definition?: string;
            examples?: Array<string | { text?: string }>;
          }>;
        }>
      >
    >(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`, {
      'User-Agent': WIKI_UA,
    });
    const senses: WordSense[] = [];
    const englishBlocks = Array.isArray(data?.en) ? data.en : [];
    for (const block of englishBlocks) {
      for (const def of block.definitions || []) {
        const cleanedDef = stripHtmlToText(def.definition || '', 1500);
        if (!cleanedDef) continue;
        const examples = (def.examples || [])
          .map((ex) => stripHtmlToText(typeof ex === 'string' ? ex : ex?.text || '', 600))
          .filter(Boolean)
          .slice(0, 5);
        senses.push({
          definition: cleanedDef,
          partOfSpeech: block.partOfSpeech || 'unknown',
          examples,
          synonyms: [],
          antonyms: [],
          sources: ['Wiktionary'],
          sourceUrl: pageUrl,
        });
      }
    }
    return {
      senses: senses.slice(0, 10),
      meta: {
        name: 'Wiktionary',
        url: pageUrl,
        status: senses.length ? 'ok' : 'empty',
        count: senses.length,
      },
    };
  } catch (err) {
    return {
      senses: [],
      meta: {
        name: 'Wiktionary',
        url: pageUrl,
        status: 'empty',
        count: 0,
        note: err instanceof Error ? err.message : 'Not found',
      },
    };
  }
}

async function scrapeMerriamWebster(word: string): Promise<{
  senses: WordSense[];
  etymology: string;
  pronunciation: string;
  meta: ScrapeSourceMeta;
}> {
  const url = `https://www.merriam-webster.com/dictionary/${encodeURIComponent(word)}`;
  try {
    const html = await fetchTextSafe(url);
    const $ = cheerio.load(html);
    const senses: WordSense[] = [];
    const pos =
      cleanText($('.important-blue-link').first().text(), 60) ||
      cleanText($('.parts-of-speech a').first().text(), 60) ||
      'unknown';
    const pronunciation = cleanText(
      $('.prons-entries-list-inline .pr, .prons-entries-list .pr').first().text(),
      80
    );
    const etymology = cleanText($('.et').first().text(), 900);
    const scrapedExamples = $('.ex-sent')
      .map((_, el) => cleanText($(el).text(), 400))
      .get()
      .filter((t) => t.length > 10 && !t.startsWith('—'))
      .slice(0, 4);

    $('.dtText').each((idx, el) => {
      if (senses.length >= 6) return;
      const raw = cleanText($(el).text(), 1000).replace(/^:\s*/, '');
      if (!raw || raw.length < 4) return;
      senses.push({
        definition: raw,
        partOfSpeech: pos,
        examples: idx === 0 ? scrapedExamples : [],
        synonyms: [],
        antonyms: [],
        sources: ['Merriam-Webster (scraped)'],
        sourceUrl: url,
      });
    });

    return {
      senses,
      etymology,
      pronunciation,
      meta: {
        name: 'Merriam-Webster',
        url,
        status: senses.length ? 'ok' : 'empty',
        count: senses.length,
      },
    };
  } catch (err) {
    return {
      senses: [],
      etymology: '',
      pronunciation: '',
      meta: {
        name: 'Merriam-Webster',
        url,
        status: 'error',
        count: 0,
        note: err instanceof Error ? err.message : 'Scrape failed',
      },
    };
  }
}

async function scrapeVocabularyCom(word: string): Promise<{
  notes: string[];
  senses: WordSense[];
  meta: ScrapeSourceMeta;
}> {
  const url = `https://www.vocabulary.com/dictionary/${encodeURIComponent(word)}`;
  try {
    const html = await fetchTextSafe(url);
    const $ = cheerio.load(html);
    const shortBlurb = cleanText($('p.short').first().text(), 800);
    const longBlurb = cleanText($('p.long').first().text(), 1400);
    const notes = [shortBlurb, longBlurb].filter(Boolean);
    const senses: WordSense[] = [];

    $('ol.definitions li.sense, .word-definitions li.sense').each((_, el) => {
      if (senses.length >= 5) return;
      const pos = cleanText($(el).find('.pos-icon, .pos').first().text(), 40) || 'unknown';
      const def = cleanText($(el).find('.definition').first().text(), 800).replace(
        new RegExp(`^${pos}\\s*`, 'i'),
        ''
      );
      if (def) {
        senses.push({
          definition: def,
          partOfSpeech: pos,
          examples: [],
          synonyms: [],
          antonyms: [],
          sources: ['Vocabulary.com (scraped)'],
          sourceUrl: url,
        });
      }
    });

    if (!senses.length && shortBlurb) {
      senses.push({
        definition: shortBlurb,
        partOfSpeech: 'explanation',
        examples: [],
        synonyms: [],
        antonyms: [],
        sources: ['Vocabulary.com (scraped)'],
        sourceUrl: url,
      });
    }

    return {
      notes,
      senses,
      meta: {
        name: 'Vocabulary.com',
        url,
        status: notes.length || senses.length ? 'ok' : 'empty',
        count: senses.length || notes.length,
      },
    };
  } catch (err) {
    return {
      notes: [],
      senses: [],
      meta: {
        name: 'Vocabulary.com',
        url,
        status: 'error',
        count: 0,
        note: err instanceof Error ? err.message : 'Scrape failed',
      },
    };
  }
}

async function scrapeUrbanDictionary(word: string): Promise<{
  slangEntries: ScrapedWordPackage['slangEntries'];
  meta: ScrapeSourceMeta;
}> {
  const url = `https://www.urbandictionary.com/define.php?term=${encodeURIComponent(word)}`;
  try {
    const data = await fetchJsonSafe<{
      list?: Array<{
        definition?: string;
        example?: string;
        thumbs_up?: number;
        permalink?: string;
      }>;
    }>(`https://api.urbandictionary.com/v0/define?term=${encodeURIComponent(word)}`);
    const entries = (data.list || [])
      .slice(0, 4)
      .map((item) => ({
        definition: cleanText((item.definition || '').replace(/[\[\]]/g, ''), 900),
        example: cleanText((item.example || '').replace(/[\[\]]/g, ''), 500),
        thumbsUp: Number(item.thumbs_up) || 0,
        sourceUrl: safeHttpUrl(item.permalink) || url,
      }))
      .filter((item) => item.definition);

    return {
      slangEntries: entries,
      meta: {
        name: 'Urban Dictionary',
        url,
        status: entries.length ? 'ok' : 'empty',
        count: entries.length,
      },
    };
  } catch (err) {
    return {
      slangEntries: [],
      meta: {
        name: 'Urban Dictionary',
        url,
        status: 'error',
        count: 0,
        note: err instanceof Error ? err.message : 'Lookup failed',
      },
    };
  }
}

async function fetchDatamuseRelations(word: string): Promise<{
  synonyms: string[];
  antonyms: string[];
}> {
  try {
    const [syn, ant] = await Promise.all([
      fetchJsonSafe<Array<{ word?: string }>>(
        `https://api.datamuse.com/words?rel_syn=${encodeURIComponent(word)}&max=20`
      ),
      fetchJsonSafe<Array<{ word?: string }>>(
        `https://api.datamuse.com/words?rel_ant=${encodeURIComponent(word)}&max=20`
      ),
    ]);
    const clean = (arr: Array<{ word?: string }>) =>
      arr
        .map((x) => cleanText(x.word || '', 80))
        .filter((w) => w && w.toLocaleLowerCase() !== word.toLocaleLowerCase());
    return { synonyms: clean(syn), antonyms: clean(ant) };
  } catch {
    return { synonyms: [], antonyms: [] };
  }
}

export async function scrapeWordSources(rawWord: string): Promise<ScrapedWordPackage> {
  const word = cleanText(rawWord, 100);
  const [freeDict, wikt, mw, vocab, urban, datamuse] = await Promise.all([
    scrapeFreeDictionary(word),
    scrapeWiktionary(word),
    scrapeMerriamWebster(word),
    scrapeVocabularyCom(word),
    scrapeUrbanDictionary(word),
    fetchDatamuseRelations(word),
  ]);

  const allSenses: WordSense[] = [
    ...freeDict.senses,
    ...mw.senses,
    ...wikt.senses,
    ...vocab.senses,
  ];

  const deduped: WordSense[] = [];
  const seen = new Set<string>();
  for (const s of allSenses) {
    const key = `${s.partOfSpeech.toLocaleLowerCase()}::${s.definition.toLocaleLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(s);
    }
  }

  const examples = Array.from(new Set(deduped.flatMap((s) => s.examples))).slice(0, 12);
  const synonyms = Array.from(
    new Set([...deduped.flatMap((s) => s.synonyms), ...datamuse.synonyms])
  ).slice(0, 20);
  const antonyms = Array.from(
    new Set([...deduped.flatMap((s) => s.antonyms), ...datamuse.antonyms])
  ).slice(0, 20);

  return {
    word,
    pronunciation: freeDict.pronunciation || mw.pronunciation || '',
    etymology: mw.etymology || '',
    senses: deduped.slice(0, 16),
    synonyms,
    antonyms,
    examples,
    vocabNotes: vocab.notes,
    slangEntries: urban.slangEntries,
    sources: [freeDict.meta, mw.meta, wikt.meta, vocab.meta, urban.meta],
  };
}

// ============================================================================
// 3. CUSTOM WEBPAGE URL SCRAPER (/api/scrape/url)
// ============================================================================

const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'almost', 'alone', 'along', 'already', 'also',
  'although', 'always', 'among', 'another', 'around', 'because', 'before', 'being', 'below',
  'between', 'beyond', 'both', 'cannot', 'could', 'doing', 'during', 'either', 'enough',
  'every', 'first', 'found', 'further', 'great', 'having', 'however', 'including', 'instead',
  'itself', 'large', 'later', 'least', 'little', 'might', 'never', 'nothing', 'often',
  'other', 'others', 'otherwise', 'people', 'perhaps', 'place', 'possible', 'probably',
  'quite', 'rather', 'really', 'right', 'several', 'should', 'since', 'small', 'something',
  'sometimes', 'still', 'still', 'study', 'their', 'there', 'these', 'thing', 'things', 'think',
  'those', 'though', 'three', 'through', 'today', 'together', 'toward', 'towards', 'under',
  'until', 'using', 'various', 'water', 'where', 'whether', 'which', 'while', 'without',
  'world', 'would', 'years', 'young', 'article', 'share', 'click', 'cookie', 'cookies',
  'privacy', 'terms', 'policy', 'login', 'account', 'copyright', 'reserved', 'subscribe',
  'newsletter', 'search', 'menu', 'navigation', 'footer', 'header', 'website', 'content',
  'https', 'http', 'image', 'images', 'video', 'videos', 'learn', 'read', 'more', 'home',
]);

export async function scrapeWebpage(rawUrl: string): Promise<ScrapedWebpageResult> {
  const safeUrl = await validatePublicHttpUrl(rawUrl);

  const response = await fetchWithTimeout(safeUrl.href, {
    redirect: 'manual',
    headers: { Accept: 'text/html,application/xhtml+xml' },
  });

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location');
    if (location) {
      const redirected = await validatePublicHttpUrl(new URL(location, safeUrl).href);
      const followRes = await fetchWithTimeout(redirected.href, {
        redirect: 'error',
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
      if (!followRes.ok) throw new Error(`Target site returned HTTP ${followRes.status}`);
      return extractFromHtml(redirected.href, await followRes.text());
    }
  }

  if (!response.ok) {
    throw new Error(`Target site returned HTTP ${response.status}`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
    throw new Error('URL did not return an HTML webpage.');
  }

  const html = await response.text();
  return extractFromHtml(safeUrl.href, html.slice(0, 1_500_000));
}

function extractFromHtml(url: string, html: string): ScrapedWebpageResult {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, iframe, nav, footer, aside, form').remove();

  const title =
    cleanText($('title').first().text(), 220) ||
    cleanText($('h1').first().text(), 220) ||
    new URL(url).hostname;

  const description = cleanText(
    $('meta[name="description"]').attr('content') ||
      $('meta[property="og:description"]').attr('content') ||
      '',
    400
  );

  const headings = $('h1, h2, h3')
    .map((_, el) => cleanText($(el).text(), 160))
    .get()
    .filter((h) => h.length > 2)
    .slice(0, 12);

  const paragraphs = $('article p, main p, p, li')
    .map((_, el) => cleanText($(el).text(), 600))
    .get()
    .filter((p) => p.length >= 40);

  const uniqueParagraphs = Array.from(new Set(paragraphs)).slice(0, 24);
  const fullText = uniqueParagraphs.join(' ');
  const tokens = fullText.split(/\s+/).filter(Boolean);

  // Extract notable vocabulary candidates (>= 6 chars, alphabetic, non-stopword)
  const counts = new Map<string, number>();
  const contextMap = new Map<string, string>();
  const sentences = fullText.split(/(?<=[.!?])\s+/);

  for (const sentence of sentences) {
    const words = sentence.match(/\b[a-zA-Z]{6,18}\b/g) || [];
    for (const rawToken of words) {
      const lower = rawToken.toLowerCase();
      if (STOP_WORDS.has(lower)) continue;
      if (/^(https?|mailto|www)/.test(lower)) continue;
      counts.set(lower, (counts.get(lower) || 0) + 1);
      if (!contextMap.has(lower)) {
        contextMap.set(lower, cleanText(sentence, 220));
      }
    }
  }

  // Prefer interesting mid-frequency vocabulary words (length >= 7 or count >= 2)
  const candidateWords: ScrapedCandidateWord[] = Array.from(counts.entries())
    .map(([word, count]) => ({
      word,
      count,
      score: count * (word.length >= 8 ? 2.2 : 1.3),
      context: contextMap.get(word) || '',
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 28)
    .map(({ word, count, context }) => ({ word, count, context }));

  return {
    url,
    title,
    description,
    headings,
    excerpts: uniqueParagraphs.slice(0, 8),
    wordCount: tokens.length,
    candidateWords,
    scrapedAt: new Date().toISOString(),
  };
}
