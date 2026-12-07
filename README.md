# 📚 Dictionary Manager

A shared dictionary manager hosted with Cloudflare Pages and backed by GitHub Actions.

## Features

- ✅ Add, edit, delete words
- ✅ Remote dictionary loading and automatic GitHub commits
- ✅ Load from GitHub on startup
- ✅ Dark/Light theme
- ✅ Search and filter
- ✅ Statistics tracking
- ✅ Cloudflare Pages hosting

## Cloudflare Pages Setup

Cloudflare Pages hosts the website and its same-origin API at `/api/sync`. GitHub remains the source of truth: the API function triggers GitHub Actions, Actions applies each word operation to `dictionary.json` and commits to `main`, then the Pages deployment updates the site.

Connect this repository to Cloudflare Pages with the repository root as the build output directory and no build command. Pages automatically deploys the `functions/api/sync.js` function alongside the static site.

In the Cloudflare Pages project, open **Settings → Variables and Secrets** and add these as secrets for both Production and Preview as needed:

- `GITHUB_TOKEN`: a fine-grained GitHub token for this repository with **Contents: Read and write** permission. The token stays server-side.
- `ADMIN_KEY`: a separate strong key. The app prompts for it once per page session and keeps it in memory only.

Redeploy the Pages project after adding secrets. The frontend calls the same-origin `/api/sync`; no Worker URL or `.env` file is needed. GitHub Actions uses its built-in `${{ secrets.GITHUB_TOKEN }}` to commit files. The app does not persist words or theme in browser storage.

## Development

```bash
# Clone the repo
git clone https://github.com/Atharv-Chaudhari/Dictionary-Manager.git

# Files:
index.html      # Main page
style.css       # Styles
dictionary.js   # Logic
.github/workflows/ # GitHub Actions
