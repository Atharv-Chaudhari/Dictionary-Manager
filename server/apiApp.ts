import 'dotenv/config';
import express from 'express';
import {
  applySyncOperation,
  getDeletedWords,
  getDictionaryData,
  restoreDeletedWord,
  type SyncOperation,
} from './store.ts';
import {
  discoverMedia,
  scrapeWebpage,
  scrapeWordSources,
  type DiscoverType,
} from './scraper.ts';
import {
  compareWordNuances,
  enrichWordWithGemini,
  weaveVocabularyStory,
} from './gemini.ts';

const DISCOVER_TYPES = new Set<DiscoverType>(['gifs', 'videos', 'stills', 'web', 'images']);

function isSameOriginRequest(req: express.Request): boolean {
  const origin = req.headers.origin;
  const rawHost = req.headers['x-forwarded-host'] || req.headers.host;
  const host = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  if (!origin) return true;
  if (typeof origin !== 'string' || typeof host !== 'string') return false;
  try {
    const parsedOrigin = new URL(origin);
    return (
      (parsedOrigin.protocol === 'https:' || parsedOrigin.protocol === 'http:') &&
      parsedOrigin.host.toLowerCase() === host.split(',')[0].trim().toLowerCase()
    );
  } catch {
    return false;
  }
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '200kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/sync', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const data = getDictionaryData();
      res.json(data);
    } catch (err) {
      console.error('Failed to read dictionary store:', err);
      res.status(500).json({ error: 'Could not load dictionary data.' });
    }
  });

  app.post('/api/sync', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginRequest(req)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }

    const body = req.body as Partial<SyncOperation> | undefined;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Invalid dictionary operation.' });
    }

    if (body.operation === 'delete') {
      if (body.wordId === undefined || body.wordId === null || String(body.wordId).trim() === '') {
        return res.status(400).json({ error: 'Missing wordId for delete.' });
      }
    } else if (body.operation === 'mastered') {
      if (
        body.wordId === undefined ||
        body.wordId === null ||
        typeof body.mastered !== 'boolean'
      ) {
        return res.status(400).json({ error: 'Invalid mastered payload.' });
      }
    } else if (body.operation === 'upsert') {
      if (
        !body.word ||
        typeof body.word !== 'object' ||
        typeof body.word.word !== 'string' ||
        !body.word.word.trim() ||
        typeof body.word.definition !== 'string' ||
        !body.word.definition.trim()
      ) {
        return res.status(400).json({ error: 'Word and definition are required.' });
      }
    } else {
      return res.status(400).json({ error: 'Unsupported sync operation.' });
    }

    try {
      const result = applySyncOperation(body as SyncOperation);
      return res.status(200).json({
        accepted: true,
        requestId: result.requestId,
        word: result.word,
        totalWords: result.data.words.length,
        updatedAt: result.data.metadata?.updatedAt,
      });
    } catch (err) {
      console.error('Failed to persist dictionary operation:', err);
      return res.status(500).json({ error: 'Failed to save dictionary change.' });
    }
  });

  app.post('/api/discover', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginRequest(req)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }

    const body = req.body as {
      type?: unknown;
      query?: unknown;
      year?: unknown;
      cursor?: unknown;
    };

    const type = typeof body?.type === 'string' ? (body.type as DiscoverType) : null;
    const query = typeof body?.query === 'string' ? body.query.trim() : '';
    const year =
      typeof body?.year === 'number' && Number.isInteger(body.year) && body.year > 1880 && body.year < 2100
        ? body.year
        : null;
    const cursor =
      body?.cursor === undefined || body?.cursor === null ? null : String(body.cursor).slice(0, 100);

    if (!type || !DISCOVER_TYPES.has(type) || !query || query.length > 150) {
      return res.status(400).json({ error: 'Invalid discovery type or query.' });
    }

    try {
      const result = await discoverMedia({ type, query, year, cursor });
      return res.json(result);
    } catch (err) {
      console.error(`Discover ${type} failed:`, err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Discovery scraper could not reach source.',
      });
    }
  });

  app.post('/api/scrape/word', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginRequest(req)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }

    const word = typeof req.body?.word === 'string' ? req.body.word.trim() : '';
    if (!word || word.length > 100) {
      return res.status(400).json({ error: 'Please provide a valid word or phrase (1-100 chars).' });
    }

    try {
      const scraped = await scrapeWordSources(word);
      return res.json(scraped);
    } catch (err) {
      console.error('Word scrape failed:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to scrape dictionary sources.',
      });
    }
  });

  app.post('/api/scrape/url', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginRequest(req)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }

    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!url || url.length > 2048) {
      return res.status(400).json({ error: 'Please provide a valid webpage URL.' });
    }

    try {
      const result = await scrapeWebpage(url);
      return res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not scrape this URL.';
      const status =
        message.includes('valid') ||
        message.includes('Only http') ||
        message.includes('restricted') ||
        message.includes('Local') ||
        message.includes('Private')
          ? 400
          : 502;
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/enrich', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginRequest(req)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }

    const word = typeof req.body?.word === 'string' ? req.body.word.trim() : '';
    const senses = Array.isArray(req.body?.senses) ? req.body.senses : [];
    if (!word || word.length > 100 || senses.length > 20) {
      return res.status(400).json({ error: 'Invalid word or dictionary senses payload.' });
    }

    try {
      const result = await enrichWordWithGemini(word, senses);
      return res.json(result);
    } catch (err) {
      console.error('Gemini enrichment error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'AI explanation failed.',
      });
    }
  });

  app.get('/api/deleted', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      res.json({ words: getDeletedWords() });
    } catch (err) {
      console.error('Failed to read deleted archive:', err);
      res.status(500).json({ error: 'Could not load archived words.' });
    }
  });

  app.post('/api/restore', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginRequest(req)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }

    const wordId = req.body?.wordId;
    if (wordId === undefined || wordId === null || String(wordId).trim() === '') {
      return res.status(400).json({ error: 'Missing wordId to restore.' });
    }

    try {
      const restored = restoreDeletedWord(wordId);
      return res.json({
        restored: true,
        word: restored.word,
        totalWords: restored.data.words.length,
      });
    } catch (err) {
      return res.status(404).json({
        error: err instanceof Error ? err.message : 'Could not restore archived word.',
      });
    }
  });

  app.post('/api/story', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginRequest(req)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }

    const words = Array.isArray(req.body?.words) ? req.body.words : [];
    const tone = typeof req.body?.tone === 'string' ? req.body.tone.trim() : 'Literary Vignette';
    if (words.length < 2 || words.length > 8) {
      return res.status(400).json({ error: 'Please select between 2 and 8 words.' });
    }

    try {
      const result = await weaveVocabularyStory(words, tone);
      return res.json(result);
    } catch (err) {
      console.error('Gemini story weaver error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Story generation failed.',
      });
    }
  });

  app.post('/api/compare', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginRequest(req)) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }

    const word = typeof req.body?.word === 'string' ? req.body.word.trim() : '';
    const peers = Array.isArray(req.body?.peers) ? req.body.peers : [];
    if (!word || word.length > 80) {
      return res.status(400).json({ error: 'Please provide a valid word.' });
    }

    try {
      const result = await compareWordNuances(word, peers);
      return res.json(result);
    } catch (err) {
      console.error('Gemini nuance compare error:', err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Nuance comparison failed.',
      });
    }
  });

  return app;
}
