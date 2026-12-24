<img width="190" height="190" alt="Google_Chrome_icon_(February_2022) (1)" src="https://github.com/user-attachments/assets/689efa51-9633-444f-b04f-0ade2958f985" />

# Chrome Eco

A sustainable web browser experience built with React, TypeScript, Vite, Tailwind CSS, Express, WebSockets, and Puppeteer Core. Chrome Eco combines live web browsing, ad/tracker reduction, tab carbon tracking with automatic hibernation, real web & image search, offline website mirroring, and an interactive Puppeteer Live VM with audio streaming, system downloads, and native file imports.

## Key Features

- **Eco Search & Image Search (`eco://search`)**: Live web search and image search tabs that reward searches toward verified reforestation milestones.
- **Tab Carbon Monitor & 30s Auto-Hibernation (`eco://carbon`)**: Tracks live CO₂e/min estimates per tab and automatically hibernates idle background tabs to cut footprint.
- **Web Proxy, Direct WebGL Mode & Offline Website Mirrors (`eco://mirrors`)**: Renders live websites cleanly with tracker stripping, TurboWarp WebGL project embeds for Scratch URLs, and self-contained offline HTML mirror snapshots.
- **Puppeteer Live VM with Audio, Downloads & File Import**: Automatically emulates interactive JS-heavy, media, or bot-protected websites (such as YouTube, Google Search, and `demoqa.com`) in headless Chromium streamed over WebSocket:
  - **Live Sound Bridge**: Captures Web Audio API and `<video>`/`<audio>` streams cleanly to your browser speakers with volume and mute controls.
  - **System Downloads**: Downloads triggered inside the Live VM save through your browser/OS.
  - **System File Picker Import**: Clicking file upload/import buttons inside the Live VM opens your OS file picker and forwards selected files directly into the VM page.
- **Monthly Financial Receipts (`eco://receipts`) & EcoShop (`eco://ecoshop`)**: Auditable reforestation ledger with CSV export and sustainable partner Tree-Back tracking.

## Internal Browser Routes

Enter any of these routes directly in the address bar:

- `eco://newtab` — New Tab dashboard with reforestation map, search bar, carbon summary, and climate feed
- `eco://search?q=...` — Eco Search web & image results
- `eco://carbon` — Live Tab Carbon & Hibernation Monitor
- `eco://mirrors` — Offline Website Mirrors library
- `eco://receipts` — Monthly Financial Receipts & CSV export
- `eco://ecoshop` — Tree-Back partner stores
- `eco://settings` — Ad shield, auto-hibernate timer, and release channel settings

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, D3 Geo + TopoJSON
- **Backend**: Express 4 (`server.ts`), WebSocket (`ws`), `puppeteer-core` & `@puppeteer/browsers`

## Local Development

```bash
# Install dependencies
npm install
# or with Bun
bun install

# Start development server (Express + Vite middleware on http://localhost:3000)
npm run dev

# Run unit tests
npx tsx --test src/utils/*.test.ts

# Type-check & production build
npm run lint
npm run build

# Run production server
npm start
```

### Environment Variables

See `.env.example` for optional runtime variables:

- `PORT` — Server port (defaults to `3000`)
- `APP_URL` — Public application origin URL
- `CHROME_EXECUTABLE_PATH` / `PUPPETEER_CACHE_DIR` — Optional path or cache directory for Chromium used by the Puppeteer Live VM

## Deploying on Render

This repository includes `render.yaml` and `render-build.sh`.

- **Build command**: `bash render-build.sh` (or `bun install --frozen-lockfile && bun run build`)
- **Start command**: `node server.ts` (or `bun run start`)

If a system Chrome binary is not pre-installed, the server also supports `render-build.sh` pre-caching Chrome or automatically provisioning Chromium at runtime into `PUPPETEER_CACHE_DIR` on first Live VM launch.
