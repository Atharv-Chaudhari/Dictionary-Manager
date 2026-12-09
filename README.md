# 📚 Dictionary Manager

A shared dictionary manager hosted on Vercel and backed by GitHub Actions.

## Features

- ✅ Add, edit, delete words
- ✅ Remote dictionary loading and automatic GitHub commits
- ✅ Automatic cross-device refresh every 60 seconds and when returning to the app
- ✅ Load from GitHub on startup
- ✅ Dark/Light theme
- ✅ Search and filter
- ✅ Statistics tracking
- ✅ Vercel hosting with server-side GitHub writes

## Vercel Setup

The Vercel deployment uses the Node.js functions in `api/` for queueing saves and optional Gemini enrichment. Deploy from the repository root so Vercel includes both `public/` static assets and `api/` functions. `public/dictionary.json` is the canonical shared dictionary.

Set `GITHUB_TOKEN` in Vercel for the deployments you use. It must be a fine-grained GitHub token for this repository with **Contents: Read and write** permission. The token stays server-side; the browser never receives it. No OAuth app or sign-in is required.

To enable AI enrichment, optionally set `GEMINI_API_KEY` in Vercel. The app enables Gemini automatically when that key exists; without it, dictionary lookup still works. The key stays server-side. Because the app is public and does not require sign-in, anyone can request AI enrichment while the key is configured; restrict the key to the Gemini API and set an appropriate usage quota.

The app is intentionally writable by anyone who can access it. Submitted writes are validated and persisted in the public `sync-queue/` inbox before the worker is notified.

Git-based Vercel deployments are disabled in `vercel.json`. To update the app code, manually create a deployment from the Vercel dashboard or use the Vercel CLI. GitHub dictionary updates do not need a Vercel deployment.

## Sync flow

The browser sends changes to Vercel's `/api/sync` endpoint. Vercel writes each operation as a uniquely named inbox entry on GitHub, then notifies GitHub Actions. The worker drains and applies the whole inbox in timestamp order, merges distinct senses/examples for the same spelling, and commits the canonical `public/dictionary.json`. A five-minute scheduled run catches entries if a notification is missed. The Actions concurrency queue and worker push retries protect bursts and concurrent branch updates.

The same Vercel endpoint reads the latest JSON from GitHub on each request, so dictionary updates do not rely on a Vercel redeploy or the GitHub raw-file cache. The browser reloads it on startup, every 60 seconds, and when returning to the app, so changes appear across devices without signing in. The status remains queued until GitHub confirms the operation and reports an error if it stays unconfirmed. The workflow retains rolling JSON backups under `backups/`.

## Word lookup

Lookup combines up to 15 definitions/examples from the free Dictionary API and Wiktionary. It also checks likely inflected-word base forms (for example, `feuding` → `feud`) and provides a Google Search link. Google results are opened in Google rather than scraped; its Custom Search JSON API is closed to new customers and scheduled to end on January 1, 2027. When `GEMINI_API_KEY` is configured, `/api/enrich` automatically adds a learner-friendly explanation, possible lemma, and generated examples. Gemini-generated text is labeled and remains separate from dictionary-source definitions.

## Development

```bash
# Clone the repo
git clone https://github.com/Atharv-Chaudhari/Dictionary-Manager.git

# Run the JavaScript queue tests
node --test tests/process-dictionary-queue.test.js

# Files:
public/            # Frontend assets and canonical dictionary JSON
api/sync.js        # Vercel queue and dictionary endpoint
api/enrich.js      # Optional server-side Gemini enrichment
scripts/           # JavaScript queue processor
tests/             # Node.js queue tests
.github/workflows/ # GitHub Actions queue worker
```
