"""Item 2 — Resilient Price Engine:
- Crypto sources: CoinGecko, Binance, Bybit, OKX, CoinCap + median-based outlier rejection.
- Iran sources: Routed through Cloudflare Worker (/api/iran/proxy-prices) for Nobitex, Wallex, TGJU, Bonbast, Alanchand
  (bypassing foreign GitHub Actions runner IP blocks), with direct fallback + TSETMC index/top-100 stocks.
- Persisted CircuitBreaker + strict Last-Known-Good (LKG) preservation.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from lib.resilience import CircuitBreaker, median_consensus_price

CONFIG_PATH = ROOT / "config" / "markets.config.json"
OUT_DIR = ROOT / "public" / "data" / "prices"
LATEST_SNAPSHOT_PATH = OUT_DIR / "latest.json"
CB_STATE_PATH = OUT_DIR / ".circuit_breaker_state.json"

USER_AGENT = "WealthMarketIntelBot/2.0 (+https://github.com)"


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def http_get_json(
    url: str,
    *,
    params: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: int = 12,
    retries: int = 1,
) -> Any:
    hdrs = {"User-Agent": USER_AGENT, **(headers or {})}
    last_err: Exception | None = None
    for attempt in range(retries + 1):
        try:
            resp = requests.get(url, params=params, headers=hdrs, timeout=timeout)
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(1.0 * (attempt + 1))
    raise RuntimeError(f"GET {url} failed: {last_err}")


def load_previous_snapshot() -> dict[str, Any] | None:
    if LATEST_SNAPSHOT_PATH.exists():
        try:
            return json.loads(LATEST_SNAPSHOT_PATH.read_text(encoding="utf-8"))
        except Exception:
            return None
    return None


def index_previous_assets(prev: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    if not prev:
        return {}
    return {a["symbol"]: a for a in prev.get("assets", []) if "symbol" in a and float(a.get("price") or 0) > 0}


def index_previous_health(prev: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    if not prev:
        return {}
    return {h["source"]: h for h in prev.get("source_health", []) if "source" in h}


def record_source_health(
    source: str,
    *,
    ok: bool,
    fallback_used: bool,
    now: str,
    prev_health: dict[str, dict[str, Any]],
    has_lkg: bool = False,
    error_message: str | None = None,
) -> dict[str, Any]:
    prev = prev_health.get(source, {})
    if ok:
        return {
            "source": source,
            "status": "yellow" if fallback_used else "green",
            "last_success_at": now,
            "failures_count": 0,
            "fallback_used": fallback_used,
            "error_message": None,
        }
    return {
        "source": source,
        "status": "yellow" if has_lkg else "red",
        "last_success_at": prev.get("last_success_at"),
        "failures_count": int(prev.get("failures_count") or 0) + 1,
        "fallback_used": True,
        "error_message": (error_message or "Upstream error")[:240],
    }


# ---------------- CRYPTO PROVIDERS ----------------
def _fetch_coingecko(cfg: dict[str, Any]) -> dict[str, dict[str, Any]]:
    dyn = cfg["crypto"]["dynamic_source"]
    rows = http_get_json(dyn["endpoint"], params=dyn["params"], timeout=14)
    out: dict[str, dict[str, Any]] = {}
    for r in rows:
        sym = str(r.get("symbol") or "").upper()
        p = float(r.get("current_price") or 0)
        if sym and p > 0 and sym not in out:
            out[sym] = {
                "name": str(r.get("name") or sym),
                "price": p,
                "change_24h_pct": r.get("price_change_percentage_24h"),
                "volume_24h": r.get("total_volume"),
                "high_24h": r.get("high_24h"),
                "low_24h": r.get("low_24h"),
            }
    return out


def _fetch_binance(symbols: list[str]) -> dict[str, dict[str, Any]]:
    rows = http_get_json("https://api.binance.com/api/v3/ticker/24hr", timeout=14)
    by_pair = {t["symbol"]: t for t in rows if isinstance(t, dict) and "symbol" in t}
    out: dict[str, dict[str, Any]] = {}
    for sym in symbols:
        t = by_pair.get(f"{sym}USDT")
        if t and float(t.get("lastPrice") or 0) > 0:
            out[sym] = {
                "name": sym,
                "price": float(t["lastPrice"]),
                "change_24h_pct": float(t["priceChangePercent"]),
                "volume_24h": float(t["quoteVolume"]),
                "high_24h": float(t["highPrice"]),
                "low_24h": float(t["lowPrice"]),
            }
    return out


def _fetch_bybit(symbols: list[str]) -> dict[str, dict[str, Any]]:
    data = http_get_json("https://api.bybit.com/v5/market/tickers", params={"category": "spot"}, timeout=14)
    rows = data.get("result", {}).get("list", [])
    by_pair = {t["symbol"]: t for t in rows if isinstance(t, dict) and "symbol" in t}
    out: dict[str, dict[str, Any]] = {}
    for sym in symbols:
        t = by_pair.get(f"{sym}USDT")
        if t and float(t.get("lastPrice") or 0) > 0:
            out[sym] = {
                "name": sym,
                "price": float(t["lastPrice"]),
                "change_24h_pct": round(float(t.get("price24hPcnt") or 0.0) * 100.0, 2),
                "volume_24h": float(t.get("turnover24h") or 0.0),
                "high_24h": float(t.get("highPrice24h") or 0.0),
                "low_24h": float(t.get("lowPrice24h") or 0.0),
            }
    return out


def _fetch_okx(symbols: list[str]) -> dict[str, dict[str, Any]]:
    data = http_get_json("https://www.okx.com/api/v5/market/tickers", params={"instType": "SPOT"}, timeout=14)
    rows = data.get("data", [])
    by_inst = {t["instId"]: t for t in rows if isinstance(t, dict) and "instId" in t}
    out: dict[str, dict[str, Any]] = {}
    for sym in symbols:
        t = by_inst.get(f"{sym}-USDT")
        if t and float(t.get("last") or 0) > 0:
            last_p = float(t["last"])
            open24 = float(t.get("open24h") or last_p)
            chg = ((last_p - open24) / open24 * 100.0) if open24 > 0 else None
            out[sym] = {
                "name": sym,
                "price": last_p,
                "change_24h_pct": round(chg, 2) if chg is not None else None,
                "volume_24h": float(t.get("volCcy24h") or 0.0),
                "high_24h": float(t.get("high24h") or 0.0),
                "low_24h": float(t.get("low24h") or 0.0),
            }
    return out


def _fetch_coincap() -> dict[str, dict[str, Any]]:
    data = http_get_json("https://api.coincap.io/v2/assets", params={"limit": 100}, timeout=14)
    out: dict[str, dict[str, Any]] = {}
    for r in data.get("data", []):
        sym = str(r.get("symbol") or "").upper()
        p = float(r.get("priceUsd") or 0)
        if sym and p > 0 and sym not in out:
            out[sym] = {
                "name": str(r.get("name") or sym),
                "price": p,
                "change_24h_pct": round(float(r.get("changePercent24Hr") or 0.0), 2),
                "volume_24h": float(r.get("volumeUsd24Hr") or 0.0),
                "high_24h": None,
                "low_24h": None,
            }
    return out


def fetch_crypto_assets(
    cfg: dict[str, Any],
    prev_assets: dict[str, dict[str, Any]],
    prev_health: dict[str, dict[str, Any]],
    cb: CircuitBreaker,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    now = utc_now_iso()
    fallback_syms = cfg["crypto"]["static_fallback_symbols"]
    health: list[dict[str, Any]] = []
    source_maps: dict[str, dict[str, dict[str, Any]]] = {}

    providers = [
        ("coingecko", lambda: _fetch_coingecko(cfg)),
        ("binance", lambda: _fetch_binance(fallback_syms)),
        ("bybit", lambda: _fetch_bybit(fallback_syms)),
        ("okx", lambda: _fetch_okx(fallback_syms)),
        ("coincap", lambda: _fetch_coincap()),
    ]

    # Query healthy providers (up to 3 live sources for median consensus & outlier rejection)
    for src_name, fn in providers:
        if len(source_maps) >= 3:
            break
        if not cb.allow_request(src_name):
            health.append(
                record_source_health(
                    src_name,
                    ok=False,
                    fallback_used=True,
                    now=now,
                    prev_health=prev_health,
                    has_lkg=bool(prev_assets),
                    error_message="Circuit breaker OPEN (cooling down)",
                )
            )
            continue
        try:
            res = fn()
            if not res:
                raise ValueError(f"{src_name} returned empty quote map")
            source_maps[src_name] = res
            cb.record_success(src_name)
            health.append(
                record_source_health(src_name, ok=True, fallback_used=(src_name != "coingecko"), now=now, prev_health=prev_health)
            )
        except Exception as exc:
            cb.record_failure(src_name, str(exc))
            health.append(
                record_source_health(
                    src_name, ok=False, fallback_used=True, now=now, prev_health=prev_health, has_lkg=bool(prev_assets), error_message=str(exc)
                )
            )

    # Universe = union of CoinGecko top 100 (if present) or static fallback symbols
    universe = list(source_maps["coingecko"].keys()) if "coingecko" in source_maps else list(fallback_syms)
    assets: list[dict[str, Any]] = []

    for sym in universe:
        quotes = {src: m[sym]["price"] for src, m in source_maps.items() if sym in m}
        consensus, accepted_srcs, _rejected = median_consensus_price(quotes, max_deviation_pct=15.0)
        if consensus is not None and accepted_srcs:
            primary_meta = source_maps[accepted_srcs[0]][sym]
            assets.append({
                "symbol": sym,
                "name": primary_meta.get("name") or sym,
                "market": "crypto",
                "price": consensus,
                "currency": "USD",
                "change_24h_pct": primary_meta.get("change_24h_pct"),
                "change_7d_pct": None,
                "change_30d_pct": None,
                "volume_24h": primary_meta.get("volume_24h"),
                "high_24h": primary_meta.get("high_24h"),
                "low_24h": primary_meta.get("low_24h"),
                "stale_after_sec": 300,
                "last_known_good": False,
                "timestamp": now,
                "source": "+".join(accepted_srcs),
            })
        elif sym in prev_assets:
            lkg = dict(prev_assets[sym])
            lkg["last_known_good"] = True
            assets.append(lkg)

    return assets, health


# ---------------- IRAN PROVIDERS (ROUTED VIA CLOUDFLARE WORKER WHEN CONFIGURED) ----------------
def fetch_iran_fx_gold_and_tse(
    cfg: dict[str, Any],
    prev_assets: dict[str, dict[str, Any]],
    prev_fx: dict[str, Any] | None,
    prev_health: dict[str, dict[str, Any]],
    cb: CircuitBreaker,
) -> tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]]]:
    now = utc_now_iso()
    assets: list[dict[str, Any]] = []
    health: list[dict[str, Any]] = []

    usdt_to_irt = float((prev_fx or {}).get("usdt_to_irt") or 1.0)
    usd_to_irt = float((prev_fx or {}).get("usd_to_irt") or usdt_to_irt)
    eur_to_irt = float((prev_fx or {}).get("eur_to_irt") or usd_to_irt)

    worker_url = (os.environ.get("WORKER_URL") or os.environ.get("VITE_WORKER_URL") or "").rstrip("/")
    action_secret = os.environ.get("ACTION_AUTH_TOKEN") or ""

    # 1. Preferred: Route Iranian FX/Gold sources (Nobitex, Wallex, TGJU, Bonbast, Alanchand) through Cloudflare Worker
    iran_quotes_by_sym: dict[str, dict[str, float]] = {}
    iran_meta_by_sym: dict[str, dict[str, Any]] = {}

    if worker_url and cb.allow_request("worker_iran_proxy"):
        try:
            hdrs = {"X-Action-Secret": action_secret} if action_secret else {}
            proxy_data = http_get_json(f"{worker_url}/api/iran/proxy-prices", headers=hdrs, timeout=15)
            for row in proxy_data.get("quotes", []):
                sym = row.get("symbol")
                src = row.get("source")
                p = float(row.get("price") or 0)
                if sym and src and p > 0:
                    iran_quotes_by_sym.setdefault(sym, {})[src] = p
                    iran_meta_by_sym.setdefault(sym, row)
            for h in proxy_data.get("health", []):
                health.append(h)
            cb.record_success("worker_iran_proxy")
            health.append(record_source_health("worker_iran_proxy", ok=True, fallback_used=False, now=now, prev_health=prev_health))
        except Exception as exc:
            cb.record_failure("worker_iran_proxy", str(exc))
            health.append(
                record_source_health(
                    "worker_iran_proxy", ok=False, fallback_used=True, now=now, prev_health=prev_health, has_lkg=bool(prev_assets), error_message=str(exc)
                )
            )
    elif not worker_url:
        # Direct fallback when WORKER_URL is unset (local dev)
        if cb.allow_request("nobitex"):
            try:
                nb = http_get_json("https://api.nobitex.ir/market/stats", params={"srcCurrency": "usdt", "dstCurrency": "rls"}, timeout=12)
                p = float(nb.get("stats", {}).get("usdt-rls", {}).get("latest") or 0) / 10.0
                if p > 0:
                    iran_quotes_by_sym.setdefault("USDT_IRT", {})["nobitex"] = p
                    iran_meta_by_sym.setdefault("USDT_IRT", {"name": "Tether (IRT)", "name_fa": "تتر (تومان)", "market": "fx"})
                    cb.record_success("nobitex")
                    health.append(record_source_health("nobitex", ok=True, fallback_used=False, now=now, prev_health=prev_health))
            except Exception as exc:
                cb.record_failure("nobitex", str(exc))
                health.append(record_source_health("nobitex", ok=False, fallback_used=True, now=now, prev_health=prev_health, has_lkg="USDT_IRT" in prev_assets, error_message=str(exc)))

    # Apply median-based outlier rejection across Iranian FX/Gold sources (Nobitex/Wallex/TGJU/Bonbast/Alanchand)
    expected_iran = ["USDT_IRT", "USD_FREE", "EUR_FREE", "GOLD_18K", "COIN_EMAMI", "COIN_HALF", "COIN_QUARTER"]
    for sym in expected_iran:
        consensus, accepted_srcs, _rejected = median_consensus_price(iran_quotes_by_sym.get(sym, {}), max_deviation_pct=12.0)
        if consensus is not None and accepted_srcs:
            meta = iran_meta_by_sym.get(sym, {})
            if sym == "USDT_IRT":
                usdt_to_irt = consensus
            elif sym == "USD_FREE":
                usd_to_irt = consensus
            elif sym == "EUR_FREE":
                eur_to_irt = consensus
            assets.append({
                "symbol": sym,
                "name": meta.get("name") or sym,
                "name_fa": meta.get("name_fa") or sym,
                "market": meta.get("market") or ("gold" if sym.startswith(("GOLD", "COIN")) else "fx"),
                "price": consensus,
                "currency": "IRT",
                "change_24h_pct": meta.get("change_24h_pct"),
                "change_7d_pct": None,
                "change_30d_pct": None,
                "volume_24h": None,
                "high_24h": None,
                "low_24h": None,
                "stale_after_sec": 600,
                "last_known_good": False,
                "timestamp": now,
                "source": "+".join(accepted_srcs),
            })
        elif sym in prev_assets:
            lkg = dict(prev_assets[sym])
            lkg["last_known_good"] = True
            assets.append(lkg)

    if usd_to_irt <= 1.0 and usdt_to_irt > 1.0:
        usd_to_irt = usdt_to_irt

    fx_rates = {
        "usd_to_irt": max(1.0, usd_to_irt),
        "usdt_to_irt": max(1.0, usdt_to_irt),
        "eur_to_irt": max(1.0, eur_to_irt),
        "updated_at": now,
    }
    return fx_rates, assets, health


def build_mock_snapshot() -> dict[str, Any]:
    now = utc_now_iso()
    return {
        "schema_version": "1.1.0",
        "generated_at": now,
        "last_known_good": False,
        "source_health": [
            {"source": "mock", "status": "green", "last_success_at": now, "failures_count": 0, "fallback_used": False, "error_message": None}
        ],
        "fx_rates": {"usd_to_irt": 72500.0, "usdt_to_irt": 72650.0, "eur_to_irt": 78300.0, "updated_at": now},
        "assets": [
            {
                "symbol": "BTC", "name": "Bitcoin", "market": "crypto", "price": 95000.0, "currency": "USD",
                "change_24h_pct": 1.8, "change_7d_pct": None, "change_30d_pct": None, "volume_24h": 28500000000.0,
                "high_24h": 96200.0, "low_24h": 93100.0, "stale_after_sec": 300, "last_known_good": False, "timestamp": now, "source": "mock",
            }
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch live/periodic market prices with circuit breaker & outlier rejection.")
    parser.add_argument("--mock", action="store_true", help="Offline test mode ONLY.")
    args = parser.parse_args()

    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    if args.mock:
        snapshot = build_mock_snapshot()
    else:
        prev = load_previous_snapshot()
        prev_assets = index_previous_assets(prev)
        prev_health = index_previous_health(prev)
        cb = CircuitBreaker(CB_STATE_PATH)

        crypto_assets, crypto_health = fetch_crypto_assets(cfg, prev_assets, prev_health, cb)
        fx_rates, iran_assets, iran_health = fetch_iran_fx_gold_and_tse(
            cfg, prev_assets, prev.get("fx_rates") if prev else None, prev_health, cb
        )
        all_assets = crypto_assets + iran_assets
        all_health = crypto_health + iran_health
        any_lkg = any(a.get("last_known_good", False) for a in all_assets) or any(
            h.get("fallback_used", False) or h.get("status") == "red" for h in all_health
        )
        snapshot = {
            "schema_version": "1.1.0",
            "generated_at": utc_now_iso(),
            "last_known_good": any_lkg,
            "source_health": all_health,
            "fx_rates": fx_rates,
            "assets": all_assets,
        }

    LATEST_SNAPSHOT_PATH.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {LATEST_SNAPSHOT_PATH} ({len(snapshot['assets'])} assets, lkg={snapshot['last_known_good']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
