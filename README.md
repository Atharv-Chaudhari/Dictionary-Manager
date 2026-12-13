# Dictionary Manager

A shared JavaScript dictionary with a host-neutral API path and a durable GitHub Actions sync queue.

## Features

- ✅ Add, edit, delete words
- ✅ Remote dictionary loading and automatic GitHub commits
- ✅ Automatic cross-device refresh every 60 seconds and when returning to the app
- ✅ Load from GitHub on startup
- ✅ Dark/Light theme
- ✅ Search across words, meanings, examples, synonyms and antonyms
- ✅ Filter by part of speech; sort alphabetically, by recency or by number of meanings
- ✅ Paginated word list for larger dictionaries
- ✅ Sense-specific meanings, examples, synonyms and antonyms
- ✅ Automatic phrase, film/TV and open-license image references when looking up a word
- ✅ Edit saved words and queue changes to the shared GitHub dictionary
- ✅ Browser speech for a word or its meanings and examples
- ✅ Refresh references for one word or the whole dictionary
- ✅ Vercel or Cloudflare Workers hosting with server-side GitHub writes

## Choose a host

The browser always calls the same-origin `/api/sync` and `/api/enrich` paths. Select which host to deploy by changing the single `target` value in `deployment.config.json`, then run:

```sh
node scripts/deploy.js
```

Use `"target": "vercel"` to keep Vercel active, or change it to `"target": "cloudflare"` to deploy to Cloudflare Workers with static assets. The deploy script uses the provider CLI and is manual; Git-based deployments remain disabled. Authenticate with the selected provider's CLI before deploying. For Cloudflare, run `npx wrangler login` once.

The Cloudflare Worker serves the same static frontend and routes `/api/sync` and `/api/enrich` to the existing JavaScript handlers. Its Node.js compatibility setting is enabled by the `compatibility_date` in `wrangler.jsonc`; the configured Worker secrets are available to those handlers through `process.env`.

Configure secrets separately in each provider where you plan to deploy. Both use the same names:

- `GITHUB_TOKEN`: fine-grained token for this repository with **Contents: Read and write**.
- `GEMINI_API_KEY`: optional; enables server-side AI enrichment.

For Cloudflare Workers, add secrets with `npx wrangler secret put GITHUB_TOKEN` and optionally `npx wrangler secret put GEMINI_API_KEY`. For Vercel, add them in the project's Environment Variables settings. Secrets stay server-side; no OAuth or user sign-in is required. Because the app is public, anyone can request a save and, when enabled, Gemini usage. Restrict the Gemini key and set an appropriate quota.

Vercel runs the Node.js functions in `api/`. Cloudflare Workers uses `worker/index.mjs` as a small runtime adapter for those same handlers and serves `public/` through Workers Static Assets. `public/dictionary.json` remains the canonical shared dictionary.

## Sync flow

The browser sends changes to `/api/sync`. The selected host writes each operation as a uniquely named inbox entry on GitHub and notifies GitHub Actions. Actions drains the inbox in timestamp order, merges new entries and distinct senses/examples for the same spelling, and replaces an existing entry when an edit or reference refresh uses its existing ID. It then commits `public/dictionary.json`. A scheduled run catches missed notifications. The browser reads the latest dictionary through the same endpoint, so cross-device sync does not depend on deploying the app again. GitHub Actions and the dictionary remain unchanged when switching between Vercel and Cloudflare.

Before removing a word, the queue processor stores its complete canonical record, including meanings, examples and saved references, in the append-only `backups/deleted-words.json` archive. This GitHub backup is separate from the rolling dictionary snapshots and is not served as part of the website. Repeated processing of the same delete request does not create duplicate archive entries. The sync workflow also refreshes `backups/dictionary_latest.json` and retains the 50 most recent dated snapshots under `backups/YYYY/MM/DD/`; unlike those rolling snapshots, the deleted-word archive is not pruned.

## GitHub Pages

GitHub Pages can host only the static frontend; it cannot run `/api/sync` or `/api/enrich` or safely hold `GITHUB_TOKEN` and `GEMINI_API_KEY`. It therefore cannot provide this app's anonymous cross-device writes by itself. Pages could host a frontend that calls a separate Vercel or Cloudflare API, but that still requires an external backend and cross-origin configuration.

## Word lookup

Lookup combines up to 15 definitions/examples from the free Dictionary API and Wiktionary. It also checks likely inflected-word base forms (for example, `feuding` → `feud`). When a word is explored or added manually, the browser checks Wiktionary for related phrase definitions, Wikiquote for proverb collections and film/TV page summaries, and Wikimedia Commons for a matching image with a recognized Creative Commons or verified public-domain license. The result cards show their source and image license/credit; those references are saved with the word through the same durable queue. No external API key is required for these lookups. The app does not scrape search engines or embed movie dialogue, clips, or GIFs; only explicitly licensed still-image previews are displayed. When `GEMINI_API_KEY` is configured, `/api/enrich` adds a learner-friendly explanation, possible lemma, generated examples, an original scene-style memory hook, and an original ad line. These creative aids are labeled as AI-generated and are not presented as dialogue or copy from existing works.

Open a saved word to edit its details, pronounce it, or read its definitions and first examples aloud using the browser's built-in speech synthesis. Speech stays in the browser and is not saved. Use **Refresh references** on a word or **Refresh all references** in the library toolbar to re-query the public sources. Bulk refresh runs one word at a time; successful results are queued and committed to `public/dictionary.json`. If every source fails for a word, its saved references are left untouched.

## Development

```bash
# Clone the repo
git clone https://github.com/Atharv-Chaudhari/Dictionary-Manager.git

# Run all JavaScript tests
node --test tests/*.test.js

# Change deployment.config.json, then deploy manually
node scripts/deploy.js

# Files:
public/            # Frontend assets and canonical dictionary JSON
api/               # Shared Vercel-compatible API handlers
worker/index.mjs   # Cloudflare Workers adapter
scripts/           # JavaScript queue processor
tests/             # Node.js queue tests
.github/workflows/ # GitHub Actions queue worker
```
