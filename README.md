# Dictionary Manager


## Optional API keys

Everything works without keys (Wikiquote, Wiktionary, Datamuse, Tatoeba and Wikimedia Commons are open).
These extras switch on when you add the key to your deployment's environment variables
(Vercel: Project Settings, Environment Variables; Cloudflare: Workers secrets). Keys stay on the server.

| Variable | Turns on | Get one |
|---|---|---|
| `TMDB_API_KEY` | Scene images and posters on film/TV quote cards | themoviedb.org/settings/api |
| `YOUTUBE_API_KEY` | Embedded movie, TV, anime and speech clips | Google Cloud Console, YouTube Data API v3 |
| `GIPHY_API_KEY` | Animated GIFs | developers.giphy.com |
| `BRAVE_API_KEY` | Web search and web pictures | brave.com/search/api |
| `GEMINI_API_KEY` | AI explanations (already supported) | aistudio.google.com |

A section whose key is missing shows which variable to set.
