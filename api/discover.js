/*
 * Server-side "web tool" for the dictionary. It does what AI assistants do when they
 * use web tools: call licensed search/media APIs with a secret key, then return clean,
 * allow-listed results. Keys stay in the deployment environment, never in the browser.
 *
 *   type      provider                    env var
 *   gifs      GIPHY search                GIPHY_API_KEY
 *   videos    YouTube Data API (embeds)   YOUTUBE_API_KEY
 *   stills    TMDB film/TV images         TMDB_API_KEY  (v3 key or v4 read token)
 *   web       Brave web search            BRAVE_API_KEY
 *   images    Brave image search          BRAVE_API_KEY
 *
 * A provider whose key is missing answers { enabled: false, reason } so the UI can
 * explain how to switch it on instead of failing.
 */
const TIMEOUT_MS = 8500;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 300;
const cache = new Map();

const GIPHY_HOSTS = ['giphy.com', 'media.giphy.com', 'media0.giphy.com', 'media1.giphy.com', 'media2.giphy.com', 'media3.giphy.com', 'media4.giphy.com'];

function jsonResponse(res, body, status) {
    return res.status(status).json(body);
}

function isSameOrigin(req) {
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (typeof origin !== 'string' || typeof host !== 'string') return false;
    try {
        const parsedOrigin = new URL(origin);
        return parsedOrigin.protocol === 'https:' && parsedOrigin.host.toLowerCase() === host.toLowerCase();
    } catch {
        return false;
    }
}

function parseRequestBody(body) {
    if (typeof body !== 'string') return body;
    if (Buffer.byteLength(body) > 2000) throw new Error('Request is too large.');
    try {
        return JSON.parse(body);
    } catch {
        throw new Error('Invalid JSON request.');
    }
}

function safeUrl(value, hosts) {
    if (typeof value !== 'string' || value.length > 2048) return '';
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && hosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`)) ? url.href : '';
    } catch {
        return '';
    }
}

function httpsUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return '';
    try {
        const url = new URL(value);
        return url.protocol === 'https:' ? url.href : '';
    } catch {
        return '';
    }
}

function plain(value, max = 300) {
    return String(value || '')
        .replace(/<[^>]*>/g, '')
        .replace(/&(quot|#0?39|amp|lt|gt|nbsp);/g, (_, name) => ({ quot: '"', '#039': "'", '#39': "'", amp: '&', lt: '<', gt: '>', nbsp: ' ' }[name]))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}

async function fetchJson(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        if (!response.ok) {
            const error = new Error(`Upstream returned ${response.status}`);
            error.upstreamStatus = response.status;
            throw error;
        }
        return await response.json();
    } finally {
        clearTimeout(timer);
    }
}

function offsetOf(cursor) {
    const number = Number(cursor);
    return Number.isInteger(number) && number >= 0 && number < 5000 ? number : 0;
}

const providers = {
    async gifs({ query, cursor, key }) {
        const offset = offsetOf(cursor);
        const params = new URLSearchParams({ api_key: key, q: query, limit: '24', offset: String(offset), rating: 'pg-13', lang: 'en' });
        const data = await fetchJson(`https://api.giphy.com/v1/gifs/search?${params}`);
        const items = (Array.isArray(data.data) ? data.data : []).map(gif => ({
            id: String(gif.id || ''),
            title: plain(gif.title || 'GIF', 200),
            gif: safeUrl(gif.images?.fixed_height?.url, GIPHY_HOSTS),
            video: safeUrl(gif.images?.fixed_height?.mp4, GIPHY_HOSTS),
            pageUrl: safeUrl(gif.url, ['giphy.com']),
            user: plain(gif.username, 80)
        })).filter(item => item.gif && item.pageUrl);
        const count = Number(data.pagination?.count) || 0;
        const total = Number(data.pagination?.total_count) || 0;
        return { items, next: count > 0 && offset + count < total ? String(offset + count) : null };
    },

    async videos({ query, cursor, sort, key }) {
        const params = new URLSearchParams({
            part: 'snippet', type: 'video', videoEmbeddable: 'true', safeSearch: 'moderate',
            maxResults: '12', q: query, key
        });
        if (sort === 'recent') {
            const cutoff = new Date();
            cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);
            params.set('publishedAfter', cutoff.toISOString());
            params.set('order', 'relevance');
        }
        if (typeof cursor === 'string' && /^[\w-]{1,100}$/.test(cursor)) params.set('pageToken', cursor);
        const data = await fetchJson(`https://www.googleapis.com/youtube/v3/search?${params}`);
        const items = (Array.isArray(data.items) ? data.items : [])
            .filter(item => /^[\w-]{11}$/.test(item?.id?.videoId || ''))
            .map(item => ({
                id: item.id.videoId,
                title: plain(item.snippet?.title, 200),
                channel: plain(item.snippet?.channelTitle, 120),
                publishedAt: typeof item.snippet?.publishedAt === 'string' ? item.snippet.publishedAt.slice(0, 10) : '',
                thumb: safeUrl(item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url, ['ytimg.com']),
                watchUrl: `https://www.youtube.com/watch?v=${item.id.videoId}`
            }));
        return { items, next: typeof data.nextPageToken === 'string' ? data.nextPageToken : null };
    },

    async stills({ query, year, key }) {
        const bearer = /^eyJ/.test(key);
        const options = bearer ? { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } } : {};
        const keyParam = bearer ? '' : `&api_key=${encodeURIComponent(key)}`;
        const search = await fetchJson(
            `https://api.themoviedb.org/3/search/multi?query=${encodeURIComponent(query)}&include_adult=false${keyParam}`,
            options
        );
        const candidates = (Array.isArray(search.results) ? search.results : [])
            .filter(result => (result.media_type === 'movie' || result.media_type === 'tv') && (result.poster_path || result.backdrop_path));
        const yearOf = result => Number(String(result.release_date || result.first_air_date || '').slice(0, 4));
        const normalizedQuery = query.trim().toLocaleLowerCase();
        let match = year ? candidates.find(result => yearOf(result) === year) : null;
        if (!match && candidates.length) {
            match = [...candidates].sort((a, b) => {
                const aExact = String(a.title || a.name || '').trim().toLocaleLowerCase() === normalizedQuery ? 1 : 0;
                const bExact = String(b.title || b.name || '').trim().toLocaleLowerCase() === normalizedQuery ? 1 : 0;
                if (bExact !== aExact) return bExact - aExact;
                const yearDiff = (yearOf(b) || 0) - (yearOf(a) || 0);
                if (yearDiff !== 0) return yearDiff;
                return (Number(b.popularity) || 0) - (Number(a.popularity) || 0);
            })[0];
        }
        if (!match) return { items: [], next: null };

        let backdrops = [];
        try {
            const images = await fetchJson(
                `https://api.themoviedb.org/3/${match.media_type}/${match.id}/images?include_image_language=null${keyParam}`,
                options
            );
            backdrops = (Array.isArray(images.backdrops) ? images.backdrops : []).slice(0, 6).map(image => image.file_path);
        } catch {
            backdrops = [];
        }
        if (!backdrops.length && match.backdrop_path) backdrops = [match.backdrop_path];
        const image = (path, size) => (typeof path === 'string' && /^\/[\w.-]+$/.test(path) ? `https://image.tmdb.org/t/p/${size}${path}` : '');
        return {
            items: [{
                title: plain(match.title || match.name, 200),
                year: yearOf(match) || null,
                kind: match.media_type,
                poster: image(match.poster_path, 'w342'),
                scenes: backdrops.map(path => image(path, 'w780')).filter(Boolean),
                pageUrl: `https://www.themoviedb.org/${match.media_type}/${match.id}`
            }],
            next: null
        };
    },

    async web({ query, cursor, key }) {
        const page = Math.min(offsetOf(cursor), 9);
        const params = new URLSearchParams({ q: query, count: '10', offset: String(page), safesearch: 'moderate', text_decorations: 'false' });
        const data = await fetchJson(`https://api.search.brave.com/res/v1/web/search?${params}`, {
            headers: { Accept: 'application/json', 'X-Subscription-Token': key }
        });
        const items = (Array.isArray(data.web?.results) ? data.web.results : []).map(result => {
            const url = httpsUrl(result.url);
            return {
                title: plain(result.title, 200),
                url,
                host: url ? new URL(url).hostname.replace(/^www\./, '') : '',
                description: plain(result.description, 400),
                thumb: safeUrl(result.thumbnail?.src, ['brave.com'])
            };
        }).filter(item => item.url && item.title);
        return { items, next: data.query?.more_results_available && page < 9 ? String(page + 1) : null };
    },

    async images({ query, key }) {
        const params = new URLSearchParams({ q: query, count: '20', safesearch: 'strict' });
        const data = await fetchJson(`https://api.search.brave.com/res/v1/images/search?${params}`, {
            headers: { Accept: 'application/json', 'X-Subscription-Token': key }
        });
        const items = (Array.isArray(data.results) ? data.results : []).map(result => {
            const pageUrl = httpsUrl(result.url);
            return {
                title: plain(result.title, 200),
                thumb: safeUrl(result.thumbnail?.src, ['brave.com']),
                pageUrl,
                host: pageUrl ? new URL(pageUrl).hostname.replace(/^www\./, '') : ''
            };
        }).filter(item => item.thumb && item.pageUrl);
        return { items, next: null };
    }
};

const envNames = { gifs: 'GIPHY_API_KEY', videos: 'YOUTUBE_API_KEY', stills: 'TMDB_API_KEY', web: 'BRAVE_API_KEY', images: 'BRAVE_API_KEY' };

function remember(cacheKey, value) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(cacheKey, { value, expires: Date.now() + CACHE_TTL_MS });
}

module.exports = async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return jsonResponse(res, { error: 'Method not allowed' }, 405);
    }
    if (!isSameOrigin(req)) {
        return jsonResponse(res, { error: 'Request origin is not allowed' }, 403);
    }

    let request;
    try {
        request = parseRequestBody(req.body);
    } catch (error) {
        return jsonResponse(res, { error: error.message }, 400);
    }
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
        return jsonResponse(res, { error: 'Invalid request.' }, 400);
    }

    const type = request.type;
    const query = typeof request.query === 'string' ? request.query.trim() : '';
    const year = Number.isInteger(request.year) && request.year > 1800 && request.year < 2200 ? request.year : null;
    const sort = request.sort === 'recent' ? 'recent' : '';
    const cursor = request.cursor === undefined || request.cursor === null ? null : String(request.cursor).slice(0, 100);
    if (!Object.hasOwn(providers, type) || !query || query.length > 150) {
        return jsonResponse(res, { error: 'Invalid type or query.' }, 400);
    }

    const key = process.env[envNames[type]];
    if (!key) {
        return jsonResponse(res, {
            enabled: false,
            reason: `Set ${envNames[type]} in this deployment's environment to turn on ${type}.`
        }, 200);
    }

    const cacheKey = `${type}\u0000${query.toLocaleLowerCase()}\u0000${year || ''}\u0000${sort}\u0000${cursor || ''}`;
    const hit = cache.get(cacheKey);
    if (hit && hit.expires > Date.now()) {
        return jsonResponse(res, { enabled: true, ...hit.value }, 200);
    }

    try {
        const result = await providers[type]({ query, year, sort, cursor, key });
        remember(cacheKey, result);
        return jsonResponse(res, { enabled: true, ...result }, 200);
    } catch (error) {
        console.error(`discover ${type} failed:`, error.name === 'AbortError' ? 'timeout' : (error.upstreamStatus || error.message));
        const status = error.upstreamStatus === 429 ? 429 : 502;
        return jsonResponse(res, {
            error: error.name === 'AbortError'
                ? 'The provider timed out. Try again.'
                : error.upstreamStatus === 429
                    ? 'The provider rate limit was reached. Try again later.'
                    : 'The provider could not be reached.'
        }, status);
    }
};

module.exports.providers = providers;
module.exports.cache = cache;
