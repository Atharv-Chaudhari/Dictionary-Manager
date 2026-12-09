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

The Vercel deployment uses the Node.js function in `api/sync.js` to dispatch dictionary changes to GitHub Actions. Deploy from the repository root so Vercel includes both `public/` static assets and `api/` functions. `public/dictionary.json` is the canonical shared dictionary.

Set `GITHUB_TOKEN` in Vercel for the deployments you use. It must be a fine-grained GitHub token for this repository with **Contents: Read and write** permission. The token stays server-side; the browser never receives it. No OAuth app or sign-in is required.

The app is intentionally writable by anyone who can access it. Submitted writes are limited to dictionary operations and validated before dispatch.

Git-based Vercel deployments are disabled in `vercel.json`. To update the app code, manually create a deployment from the Vercel dashboard or use the Vercel CLI. GitHub dictionary updates do not need a Vercel deployment.

## Sync flow

The browser sends changes to Vercel's `/api/sync` endpoint. That endpoint dispatches
the operation to GitHub Actions, which updates and commits the canonical
`public/dictionary.json` file. The same Vercel endpoint reads the latest JSON
from GitHub on each request, so dictionary updates do not rely on a Vercel
redeploy or the GitHub raw-file cache. The browser reloads it on startup, every
60 seconds, and when returning to the app, so changes appear across devices
without signing in. The status stays queued until the remote JSON reflects the
change and reports an error if GitHub does not confirm it. The workflow retains
rolling JSON backups under `backups/`.

## Development

```bash
# Clone the repo
git clone https://github.com/Atharv-Chaudhari/Dictionary-Manager.git

# Files:
public/            # Frontend assets and canonical dictionary JSON
api/sync.js        # Vercel sync endpoint
.github/workflows/ # GitHub Actions sync workflow
```
