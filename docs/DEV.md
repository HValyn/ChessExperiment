# Development guide

## Prerequisites (Ubuntu)
Node.js 22 or newer (tested with 22.23) and Chrome or Chromium.
```bash
# one option: nvm (https://github.com/nvm-sh/nvm)
nvm install 22
```

## Everyday commands (run in `app/`)
| Command | What it does |
|---|---|
| `npm install` | install dependencies (first time, or after `package.json` changes) |
| `npm run dev` | dev server with hot reload at http://localhost:5173. **No service worker** in this mode |
| `npm test` | Vitest unit tests (PGN helpers, Chess.com sync with mocked fetch, IndexedDB via fake-indexeddb, UCI parsing) |
| `npm run build` | type-check + production build into `app/dist/` (includes the service worker) |
| `npm run preview` | serve `app/dist/` at http://localhost:4173 — use this to test PWA/offline behaviour |

Generated data that is committed (you only rerun these to change it):
- `app/public/openings.json`: `node scripts/build-openings.mjs` (downloads the Lichess
  chess-openings TSVs, CC0).
- `app/public/maia/*.bin`, `app/src/maia-policy.json`, `app/test/maia-vector.json`:
  `python pipeline/maia_export.py [ratings...]` from the repo root (needs Python 3 + numpy). See `pipeline/README.md`.

- `app/public/gambit-stats.json` (optional, not committed yet): `pipeline/gambit_stats.py`, see `pipeline/README.md`.

The offline precache is about 6 MB: Stockfish lite ~1.8 MB, three Maia models ~1.2 MB each, the rest small.

`npm run dev` / `build` first copy the Stockfish engine from `node_modules/stockfish/bin/` into
`app/public/engine/` (git-ignored) via `scripts/copy-engine.mjs`.

## Testing offline on Ubuntu
1. `npm run build && npm run preview`, open http://localhost:4173 in Chrome.
2. Wait for the green "● offline" badge in the top right (service worker has cached everything).
3. DevTools → Network → set throttling to "Offline" (or DevTools → Application → Service workers → Offline), reload.
   Board, analysis, bots (Maia and Stockfish), review, drill, Train, Kids and My games all work; only Sync fails (with a message).
4. To reset: DevTools → Application → Storage → "Clear site data" (this also deletes your synced games).

## Testing on your Android phone

Service workers (and so offline mode) only work on **HTTPS or `localhost`**. A plain
`http://192.168.x.x:5173` URL loads the app but offline mode won't work.

### Option A (recommended): USB + `adb reverse` — phone sees your PC as `localhost`
One-time setup:
1. `sudo apt install adb` on Ubuntu.
2. On the phone: Settings → About phone → tap "Build number" 7 times → Developer options → enable **USB debugging**.
3. Plug in the phone, accept the "Allow USB debugging?" prompt. `adb devices` should list it.

Each time:
```bash
cd app && npm run build && npm run preview     # serves on port 4173
```
```bash
adb reverse tcp:4173 tcp:4173
```
Then open **http://localhost:4173** in Chrome on the phone. Use the ⋮ menu →
"Add to Home screen" / "Install app" to install it.

Once installed and the "● offline" badge has shown, **the app keeps working with the cable
unplugged and in airplane mode**, since it runs from the phone's own cache. Chess.com sync uses
the phone's own internet connection, not the cable. To get a new version onto the phone, plug in
again, re-run `adb reverse`, and open the app; it updates itself automatically.

Note that the installed app's data lives under the `localhost:4173` origin. If you later serve it from a
different address (Option B/C), that is a separate app with separate storage, so you'd re-sync.

Debugging: on the PC open `chrome://inspect/#devices` to get DevTools for the phone's tab.
`npm run dev` + `adb reverse tcp:5173 tcp:5173` also works for quick UI work (no offline mode).

### Option B: HTTPS on your LAN (no cable)
Use [mkcert](https://github.com/FiloSottile/mkcert) to make a certificate for your PC's LAN IP,
install mkcert's root CA on the phone (Settings → Security → Encryption & credentials → Install a
certificate → CA certificate), and point Vite's `preview.https` option at the generated `.pem`
files. This is more fiddly and Android's handling of user-installed CAs varies, so prefer Option A.

### Option C (later): static HTTPS hosting
Because the app is fully static, `app/dist/` can be put on any static HTTPS host (e.g. GitHub
Pages) with no server code. This is the easiest for daily use once the repo is public. You may need
to set Vite's `base` option to the sub-path; the engine path already respects `base`.

## Chess.com API and CORS
- Endpoints used: `/pub/player/{user}/games/archives`, each archive URL it returns, and
  `/pub/player/{user}/stats`. Requests are made one after another (never in parallel), and
  429 / 5xx responses are retried up to 4 times with back-off (`Retry-After` honoured).
- Sync is **incremental**: a month is fetched only if it was never stored, or was last fetched
  before the month ended (that always includes the current month, and also fixes up a
  previous month if your last sync was before its final day ended).
- Games are keyed by profile + game URL, so re-syncing never creates duplicates.
- Only standard chess is stored (Chess960 and other variants are skipped).
- **CORS:** as far as we know the Chess.com public API sends `Access-Control-Allow-Origin: *`, so
  `fetch()` from the browser works. This hasn't been verified against the live API yet
  (the development environment couldn't reach api.chess.com). If sync fails with "Could not reach
  Chess.com" while you are online, open DevTools → Console: if it mentions CORS, the smallest fix
  that keeps "no server" is to wrap the app with **Capacitor** for Android and use its native
  HTTP plugin (`CapacitorHttp`, not subject to CORS) in `getJson()` in `app/src/chesscom.ts`, with
  **Tauri**'s HTTP plugin doing the same on desktop. Only `getJson()` would need to change.
- Browsers don't let pages set `User-Agent`, so Chess.com sees the browser's.

## Engine notes
- Build used: `stockfish` npm 19.0.1, file `stockfish-19-lite-single.{js,wasm}`
  (single-threaded, ~1.8 MB). It doesn't need COOP/COEP headers or SharedArrayBuffer. The full
  single-threaded build is ~99 MB, too large to precache on a phone.
- Analysis depth: 18 on desktop, 14 on phones (`ANALYSIS_DEPTH` in `app/src/engine.ts`, based on user agent).
- Play-vs-Stockfish levels are in `LEVELS` in `app/src/engine.ts`. Stockfish can't play
  convincingly below ~1000 even at Skill Level 0, so levels 1–2 also play a random legal move
  30% / 10% of the time. These strengths are rough guesses, not calibrated. The Maia bots (`app/src/bots.ts`) are the more human-like option.
