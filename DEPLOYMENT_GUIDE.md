# Phase 9 — Beginner GitHub Pages Deployment Guide & Testing Checklist

This guide walks you step by step from zero to a live **GitHub Pages PWA**, **Cloudflare Worker live price engine**, **daily Gemini AI GitHub Actions**, and **automated Android APK releases**—followed by the complete testing and Lighthouse 90+ checklist.

---

## Part 1 — Step-by-Step Deployment Guide (For Beginners)

### Step 1: Create Free Accounts & Gather Keys
1. **GitHub account** (free) — hosts your code, runs daily quant/AI Actions, and serves the website on GitHub Pages.
2. **Cloudflare account** (free Workers tier) — hosts the live price & AI Advisor proxy (`100,000` free requests/day).
3. **Google AI Studio** (`aistudio.google.com`) — create a free **Gemini API Key** (`GEMINI_API_KEY`).
4. *(Optional)* **Telegram**: message `@BotFather` → `/newbot` to get `TELEGRAM_BOT_TOKEN`, and `@userinfobot` to get your `TELEGRAM_CHAT_ID`.
5. *(Optional)* **Firebase** (`console.firebase.google.com`): create a project and download `google-services.json` if you want Android FCM push notifications.

### Step 2: Upload the Project to GitHub
1. Unzip `wealth-market-intel-complete.zip` on your computer.
2. Create a new **Public** repository on GitHub (for example: `wealth-market-intel`). Public repos get free GitHub Pages and generous GitHub Actions minutes.
3. Open a terminal inside the unzipped folder and run:
```bash
git init
git add .
git commit -m "Initial commit: Wealth & Market Intelligence Platform"
git branch -M main
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/wealth-market-intel.git
git push -u origin main
```

### Step 3: Deploy the Cloudflare Worker
1. Open `worker/wrangler.toml` and replace `YOUR_GITHUB_USER` in `ALLOWED_ORIGINS` with your actual GitHub username:
   ```toml
   ALLOWED_ORIGINS = "https://YOUR_GITHUB_USERNAME.github.io,http://localhost:5173"
   ```
2. Run in your terminal:
   ```bash
   cd worker
   npm install
   npx wrangler login
   npx wrangler deploy
   ```
3. Copy the Worker URL printed at the end (e.g., `https://wealth-market-intel-worker.yourname.workers.dev`).
4. *(Optional, to enable the interactive Persian AI Advisor panel)* Set your Gemini key on the Worker:
   ```bash
   npx wrangler secret put GEMINI_API_KEY
   ```
5. Commit and push the updated `worker/wrangler.toml`.

### Step 4: Add GitHub Repository Variables & Secrets
On GitHub, open your repo → **Settings → Secrets and variables → Actions**:

1. Under the **Variables** tab, click **New repository variable** and add:
   - `VITE_WORKER_URL` = `https://wealth-market-intel-worker.yourname.workers.dev`
   - `VITE_BASE_PATH` = `/wealth-market-intel/` *(must match your repo name with leading and trailing slashes)*
2. Under the **Secrets** tab, click **New repository secret** and add:
   - `GEMINI_API_KEY` = your Google AI Studio key *(required for Module 5 daily AI briefs)*
   - *(Optional)* `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID`
   - *(Optional)* `FCM_SERVICE_ACCOUNT_JSON` & `ACTION_AUTH_TOKEN`
   - *(Optional, for signed Release APKs)* `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`

### Step 5: Enable GitHub Pages & Actions Write Permissions
1. Go to **Settings → Pages**:
   - Under **Build and deployment → Source**, choose **GitHub Actions**.
2. Go to **Settings → Actions → General**:
   - Under **Workflow permissions**, select **Read and write permissions** and click **Save** (required so the data/AI workflows can commit validated JSON snapshots to `public/data/`).

### Step 6: Run Your First Data, AI & Deploy Workflows
Go to the **Actions** tab in your GitHub repo and run these three workflows in order (click workflow → **Run workflow**):
1. **Update Market Data & Quant Analysis** — fetches prices, news, backtests, and Crypto/Iran analysis, validates all schemas, and commits `public/data/`.
2. **Daily AI Market Brief (Module 5)** — calls Gemini, validates every `metric_ref` and forbids LLM-generated confidence, injects code confidence, and commits `public/data/ai/`.
3. **Deploy to GitHub Pages** — builds the Vite app and publishes your live site at `https://YOUR_GITHUB_USERNAME.github.io/wealth-market-intel/`.

### Step 7: Build & Download Your Android APK
Either click **Actions → Build Android APK & AAB (Capacitor) → Run workflow**, or push a version tag to auto-create a GitHub Release with the APK attached:
```bash
git tag v1.0.0
git push origin v1.0.0
```
Download the `.apk` from **Releases** (or the workflow artifact) and install it on your Android phone.

### Common Beginner Troubleshooting
- **CORS error in browser console:** Check `ALLOWED_ORIGINS` in `worker/wrangler.toml` has no trailing slash (use `https://user.github.io`, NOT `https://user.github.io/repo/`).
- **Empty dashboard on first visit:** Run **Update Market Data & Quant Analysis** in GitHub Actions first so `public/data/` contains live snapshots.
- **403 Permission denied on `git push` in Actions:** Enable **Read and write permissions** in **Settings → Actions → General**.

---

## Part 2 — End-to-End Testing & Lighthouse 90+ Checklist

### 1. Python Pipeline & Schema Integrity
- [ ] `python3 scripts/fetch_prices.py --mock` succeeds and outputs `public/data/prices/latest.json` with `source_health[]` and `last_known_good`.
- [ ] `python3 scripts/fetch_news_calendar.py --mock` outputs `public/data/news/latest.json`.
- [ ] `python3 scripts/backtest_signals.py --mock` outputs `public/data/backtests/latest.json` with `honesty_caveats[]`.
- [ ] `python3 scripts/analyze_crypto.py --mock` and `python3 scripts/analyze_iran.py --mock` populate `composite_score`, `entry_zone`, `stop_loss`, `targets[]`, `risk_reward`, `invalidation_text`, and `iran` order-flow metrics.
- [ ] `python3 scripts/run_ai_layer.py --mock` rejects raw LLM `model_confidence`, verifies every `metric_ref`, and injects `code_injected.model_confidence`.
- [ ] `python3 scripts/validate_schemas.py` passes with exit code `0` across all 7 schemas and all `public/data/*` files.
- [ ] `python3 scripts/send_alerts.py --dry-run` evaluates rules cleanly without crashing when optional secrets are unset.

### 2. Frontend Build, Unit Tests & Routing
- [ ] `npm ci && npm run lint && npm run test && npm run build` all pass with zero errors.
- [ ] Reloading deep routes (`/#/crypto`, `/#/iran`, `/#/wealth`, `/#/track-record`) on GitHub Pages never returns 404 (`HashRouter`).
- [ ] `Ctrl+K` opens Command Palette; `Alt+1..6`, `Alt+T`, and `Alt+L` work cleanly.
- [ ] RTL Persian (`fa-IR`) and LTR English (`en-US`) toggle updates `dir` and `lang` cleanly; Dark/Light toggle persists across reloads.

### 3. Cloudflare Worker Live Verification
- [ ] `GET /api/health` returns `200 OK` with feature flags.
- [ ] `GET /api/prices/live` returns `X-Cache: MISS` on first request and `X-Cache: HIT` on second request within 30s.
- [ ] `GET /api/prices/ohlcv?symbol=BTCUSDT&interval=1d&limit=50` returns candle array.

### 4. Wealth Manager, Monte-Carlo & AI Advisor
- [ ] Adding/removing assets persists across full page reloads (IndexedDB).
- [ ] JSON Backup export downloads cleanly and restores state.
- [ ] Income-from-Capital simulator displays editable return/inflation placeholders with `as_of` date, real (inflation-adjusted) guardrails, P5 worst-case drawdown, principal-preservation probability, and rebalancing drift orders.
- [ ] AI Advisor sends only numeric summary + question to `/api/ai/advisor` and renders Persian numeric reasoning with a non-financial-advice disclaimer.

### 5. PWA, Android & Lighthouse 90+ Budget
- [ ] Chrome DevTools → **Application → Manifest** shows zero installability errors; offline reload serves cached shell & data.
- [ ] Chrome DevTools → **Lighthouse** (Mobile & Desktop) scores: Performance `≥ 90`, Accessibility `≥ 95`, Best Practices `≥ 95`, SEO `≥ 90`.
- [ ] GitHub Actions `build-android-apk.yml` produces a downloadable `.apk` and attaches it to Releases on `v*` tags.

### 6. Legal & Honesty Verification
- [ ] Persistent "Not Financial Advice" banner is visible on every route.
- [ ] Signal Track-Record page displays `honesty_caveats[]` and flags low-sample strategies (`n < 20`).
- [ ] Stale or fallback feeds display the amber `(LKG)` badge in the header.
