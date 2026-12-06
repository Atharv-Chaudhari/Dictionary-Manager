# 📚 Dictionary Manager

A beautiful, auto-syncing dictionary manager that works with GitHub Pages.

## Features

- ✅ Add, edit, delete words
- ✅ Auto-sync to GitHub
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

2. **The workflows will automatically**:
   - Deploy to GitHub Pages on push
   - Auto-sync dictionary every hour
   - Process new words from issues

## Usage

1. Visit your GitHub Pages URL: `https://atharv-chaudhari.github.io/Dictionary-Manager/`
2. Add or edit words using the interface
3. Changes currently save to this browser only

Automatic commits from the website are not configured. A static GitHub Pages site cannot read repository Actions secrets. To commit without creating an issue or signing in for every save, the app needs a small authenticated backend (for example, a Cloudflare Worker) that holds a GitHub token as a server-side secret and writes validated word updates to the repository.

## GitHub Integration

- GitHub Actions can commit and deploy repository changes using its built-in `GITHUB_TOKEN`
- The static website cannot trigger those writes anonymously or access the Actions token
- The previous issue-draft submission flow has been removed
- Configure a server-side backend before expecting saves to sync to GitHub from the website

## Secrets and Administration

Do not put a personal access token in the browser or website. GitHub Actions uses its built-in `${{ secrets.GITHUB_TOKEN }}` when a workflow is triggered, but a separate backend is needed to securely receive website saves and trigger the workflow.

For optional repository secrets, use the **Admin** link in the app header or open:

`https://github.com/Atharv-Chaudhari/Dictionary-Manager/settings/secrets/actions`

GitHub itself restricts that settings page to users with repository administration access. Never enter a token into the website or browser local storage.

## Development

```bash
# Clone the repo
git clone https://github.com/Atharv-Chaudhari/Dictionary-Manager.git

# Files:
index.html      # Main page
style.css       # Styles
dictionary.js   # Logic
.github/workflows/ # GitHub Actions
