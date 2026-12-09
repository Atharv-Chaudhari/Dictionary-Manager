# 📚 Dictionary Manager

A shared dictionary manager hosted with Cloudflare Pages or Vercel and backed by GitHub Actions.

## Features

- ✅ Add, edit, delete words
- ✅ Remote dictionary loading and automatic GitHub commits
- ✅ Automatic cross-device refresh every 60 seconds and when returning to the app
- ✅ Load from GitHub on startup
- ✅ Dark/Light theme
- ✅ Search and filter
- ✅ Statistics tracking
- ✅ Cloudflare Pages and Vercel hosting

## Vercel Setup

The Vercel deployment uses the Node.js function in `api/sync.js` to dispatch dictionary changes to GitHub Actions. Deploy from the repository root so Vercel includes both `public/` static assets and `api/` functions. `public/dictionary.json` is the canonical shared dictionary.

Set `GITHUB_TOKEN` in Vercel for the deployments you use. It must be a fine-grained GitHub token for this repository with **Contents: Read and write** permission. The token stays server-side; the browser never receives it. No OAuth app or sign-in is required.

The app is intentionally writable by anyone who can access it. Submitted writes are limited to dictionary operations and validated before dispatch.

## Cloudflare Pages Setup

Cloudflare Pages hosts the website and its same-origin API at `/api/sync`. GitHub remains the source of truth: the API function triggers GitHub Actions, Actions applies each word operation to `public/dictionary.json` and commits to `main`, then the Pages deployment updates the site.

Connect this repository to Cloudflare Pages with no build command and set the build output directory to `public`. Pages automatically deploys `functions/api/sync.js` alongside the static files in `public`. Do not deploy the repository root as a Worker project.

In the Cloudflare Pages project, open **Settings → Variables and Secrets** and add these as secrets for both Production and Preview as needed:

- `GITHUB_TOKEN`: a fine-grained GitHub token for this repository with **Contents: Read and write** permission. The token stays server-side.

Redeploy the Pages project after adding secrets. The frontend calls the same-origin `/api/sync`; no Worker URL or `.env` file is needed. GitHub Actions uses its built-in `${{ secrets.GITHUB_TOKEN }}` to commit files. The app does not persist words or theme in browser storage.

## Cloudflare Pages CLI

If deploying manually instead of through Git integration:

```bash
npx wrangler pages deploy public --project-name=<your-pages-project-name>
```

The `public/` directory contains static files and must remain separate from `functions/`.

## Development

```bash
# Clone the repo
git clone https://github.com/Atharv-Chaudhari/Dictionary-Manager.git

# Files:
index.html      # Main page
style.css       # Styles
dictionary.js   # Logic
.github/workflows/ # GitHub Actions
