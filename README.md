# Word Shelf — Dictionary Manager

Personal vocabulary studio with multi-source live scraping, webpage vocabulary extraction, media discovery, flashcard & recall practice, Gemini AI insights, and cross-device Firebase Firestore sync.

## Deploying to Vercel from GitHub

1. **Push this repository to GitHub** (e.g. on a `production` branch).
2. **Import the repository in Vercel:**
   - Framework Preset: `Vite` (configured automatically via `vercel.json`)
   - Build Command: `npm run build`
   - Output Directory: `dist`
3. **Add Environment Variables in Vercel Project Settings:**
   - `GEMINI_API_KEY` — required for AI Memory Hooks, Synonym Nuance Comparison, and Story Lab.
   - Optional discovery keys: `YOUTUBE_API_KEY`, `GIPHY_API_KEY`, `BRAVE_API_KEY`, `TMDB_API_KEY` (scrapers fall back automatically when omitted).
4. **Allow your Vercel domain in Firebase Auth:**
   - Open [Firebase Console](https://console.firebase.google.com/) → Project `wise-choir-bvg3r` → **Authentication → Settings → Authorized domains**.
   - Add your deployed Vercel domain (e.g. `your-app.vercel.app`) so Google Sign-In works across all devices.

## Local Development

```bash
npm install
npm run dev
```

Runs the Express API + Vite dev server at `http://localhost:3000`.
