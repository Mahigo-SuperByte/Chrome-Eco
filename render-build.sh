#!/usr/bin/env bash
set -euo pipefail

# Install dependencies (supports either Bun or npm on Render)
if command -v bun >/dev/null 2>&1 && [ -f bun.lock ]; then
  bun install --frozen-lockfile
else
  npm install --no-audit --no-fund
fi

# Install Chrome for Testing into Render's persistent cache so Puppeteer Live VM works
CACHE_DIR="${PUPPETEER_CACHE_DIR:-/opt/render/.cache/puppeteer}"
mkdir -p "$CACHE_DIR"
if command -v npx >/dev/null 2>&1; then
  npx -y @puppeteer/browsers install chrome@stable --path "$CACHE_DIR" || true
fi

# Build frontend production bundle
if command -v bun >/dev/null 2>&1 && [ -f bun.lock ]; then
  bun run build
else
  npm run build
fi
