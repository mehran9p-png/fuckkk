# Wealth & Market Intelligence Platform

A zero-cost, static-first **Crypto, Iran Market & Personal Wealth Intelligence Platform** (PWA + Capacitor Android) featuring deterministic Python quant analysis, a strictly schema-validated Gemini AI layer, local-first personal finance privacy (IndexedDB), and an AI/cyberpunk RTL-first Persian (`fa-IR`) + English (`en-US`) interface.

> **Legal & Honesty Disclaimer:** This software is strictly for educational and quantitative data analysis purposes. It does **not** constitute financial, investment, or legal advice. All return/inflation presets are user-editable placeholders, model confidence is computed deterministically in code, and past backtest accuracy never guarantees future results.

## Architecture

```mermaid
flowchart LR
  U[Browser PWA / Capacitor Android] -->|Static JSON| GHP[GitHub Pages]
  U -->|Live Quotes / AI Advisor| CFW[Cloudflare Worker]
  U <-->|Private Wealth Data| IDB[(Local IndexedDB)]
  GHA[GitHub Actions<br/>06:00 & 18:00 Tehran] -->|1. Fetch & Quant| VAL[Draft 2020-12 Schema Validator]
  VAL -->|2. needs: AI Layer| GEM[Gemini API]
  GEM -->|metric_ref Check + Code Confidence| GHP
  AL[Alerts Workflow<br/>Every 2h Read-Only] --> TG[Telegram / FCM Push]
```

## Quick Start & Generating `package-lock.json`

`deploy-pages.yml` and `ci-validate.yml` prefer `npm ci` for reproducible builds. Before your first push, generate `package-lock.json` locally:

```bash
npm install --package-lock-only
cd worker && npm install --package-lock-only && cd ..
npm ci && npm run lint && npm run typecheck && npm run test && npm run build
```

## Fonts & Lighthouse Performance Budget
- Fonts (**Orbitron**, **Space Grotesk**, **Vazirmatn**, **JetBrains Mono**) load via Google Fonts with `preconnect` and `display=swap` to keep the git repository lightweight. If you require strict offline/Iran-CDN independence, download the `.woff2` files into `public/fonts/` and declare `@font-face` rules in `src/styles/index.css`.
- Heavy charting libraries (`lightweight-charts`, `echarts`) and all route modules are code-split via Vite `manualChunks` and `React.lazy`.

## Configuration Reference
- `config/app.config.json`: App metadata, default RTL locale, routing mode (`hash`), `VITE_WORKER_URL` env reference, and disclaimers.
- `config/markets.config.json`: Dynamic top-100 crypto (CoinGecko + 100-symbol fallback, `4h`/`1d`/`1w`) and top-100 liquid TSE/IFB Iran stocks + FX/Gold.
- `config/wealth-presets.config.json`: User-editable return/volatility/inflation placeholders (`as_of` dated) and **REAL (inflation-adjusted)** withdrawal guardrails.
- `config/performance-budget.json`: Lighthouse 90+ targets.

## GitHub Secrets & Variables

| Name | Type | Required | Purpose |
| :--- | :--- | :--- | :--- |
| `VITE_WORKER_URL` | Repo Variable | Recommended | Single source of truth for Cloudflare Worker URL |
| `VITE_BASE_PATH` | Repo Variable | Yes (Pages) | Repo subpath, e.g. `/wealth-market-intel/` |
| `GEMINI_API_KEY` | Secret | For AI Layer | Daily Gemini narratives + optional Worker AI Advisor |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | Secret | Optional | Telegram market alerts |
| `FCM_SERVICE_ACCOUNT_JSON` / `ACTION_AUTH_TOKEN` | Secret | Optional | Per-user FCM push alerts via Worker KV |
| `GOOGLE_SERVICES_JSON_BASE64` / `ANDROID_KEYSTORE_*` | Secret | Optional | Signed Android Release APK/AAB + FCM |

## Honest Limitations
- Upstream Iranian market APIs (`tsetmc`, `tgju`) may rate-limit or geo-block GitHub Actions runners; the price engine preserves `last_known_good` snapshots and flags degraded feeds transparently (`yellow`/`red` + `LKG`).
- Historical walk-forward backtests use simplified ATR stop/target rules and cannot model live order-book slippage during circuit breakers or flash crashes.
- See `DEPLOYMENT_GUIDE.md` for beginner step-by-step deployment instructions.
