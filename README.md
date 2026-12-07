# 📚 Dictionary Manager

A shared dictionary manager hosted with GitHub Pages and backed by GitHub Actions.

## Features

- ✅ Add, edit, delete words
- ✅ Remote dictionary loading and automatic GitHub commits
- ✅ Load from GitHub on startup
- ✅ Dark/Light theme
- ✅ Search and filter
- ✅ Statistics tracking
- ✅ GitHub Pages hosting

## Setup

1. **Enable GitHub Pages**:
   - Go to Repository Settings → Pages
   - Source: "GitHub Actions"
   - Save

2. Deploy the API Worker using the steps below.

## Remote Setup

The app loads words from `dictionary.json`. Add, mastered-state, and delete operations are sent to the Cloudflare Worker in `worker/`. The Worker authenticates the request and dispatches GitHub Actions. Actions applies the operation to the latest dictionary, commits it to `main`, and Pages deploys after the workflow finishes.

Before remote writes work:

1. Create a GitHub fine-grained token for this repository with **Contents: Read and write** permission.
2. Deploy the Worker:

   ```sh
   cd worker
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler secret put ADMIN_KEY
   npx wrangler deploy
   ```

3. Set `window.DICTIONARY_API_URL` in `config.js` to the Worker URL printed by Wrangler.
4. Commit and push that configuration. Ensure Pages uses **GitHub Actions** as its source.

`GITHUB_TOKEN` and `ADMIN_KEY` are Cloudflare Worker secrets. The app prompts for the separate admin key on the first save in each page session and holds it in memory only; it is not the GitHub token. Never enter the GitHub token into the website. GitHub Actions uses its built-in `${{ secrets.GITHUB_TOKEN }}` to commit files. The app does not persist words or theme in browser storage.

Until the Worker has been deployed and its URL configured, remote writes are unavailable and the app reports the error instead of claiming a save succeeded.

## Development

```bash
# Clone the repo
git clone https://github.com/Atharv-Chaudhari/Dictionary-Manager.git

# Files:
index.html      # Main page
style.css       # Styles
dictionary.js   # Logic
.github/workflows/ # GitHub Actions
