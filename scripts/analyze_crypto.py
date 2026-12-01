"""Item 4 — Full ~100-Coin Crypto Quant Engine:
- Analyzes all ~100 non-stablecoin crypto assets across 4h, 1d, 1w (concurrent ThreadPoolExecutor)
- Real DXY & US10Y yields + BTC Dominance + Fear & Greed
- Volume Profile (POC/VAH/VAL) & RSI Divergence
- One combined Multi-Timeframe (MTF) signal per coin
- Top-Opportunities & High-Risk Boards
"""
from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from lib.indicators import (
    build_signal,
    classify_regime,
    compute_correlation_matrix,
    compute_indicators,
    make_synthetic_ohlcv,
    support_resistance_levels,
)

CONFIG_PATH = ROOT / "config" / "markets.config.json"
PRICES_PATH = ROOT / "public" / "data" / "prices" / "latest.json"
BACKTEST_PATH = ROOT / "public" / "data" / "backtests" / "latest.json"
OUT_PATH = ROOT / "public" / "data" / "analysis" / "crypto.json"

DISCLAIMER = "Informational quantitative analysis only — not financial advice. Past backtest accuracy does not guarantee future results."
STABLECOINS = {"USDT", "USDC", "DAI", "FDUSD", "TUSD", "USDE", "USDD", "PYUSD"}
TF_WEIGHTS = {"1w": 0.45, "1d": 0.35, "4h": 0.20}
CHAIN_TVL_MAP = {
    "ETH": "Ethereum", "SOL": "Solana", "BNB": "BSC", "TRX": "Tron",
    "AVAX": "Avalanche", "ARB": "Arbitrum", "OP": "Optimism", "TON": "TON",
    "SUI": "Sui", "ADA": "Cardano", "POL": "Polygon",
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def load_backtest_index() -> dict[str, dict[str, Any]]:
    if not BACKTEST_PATH.exists():
        return {}
    data = json.loads(BACKTEST_PATH.read_text(encoding="utf-8"))
    return {row["signal_type"]: row for row in data.get("by_signal_type", []) if row.get("market_scope") == "crypto"}


def compute_oi_change_pct(oi_hist_rows: list[dict[str, Any]]) -> float | None:
    if len(oi_hist_rows) < 2:
        return None
    try:
        prev_oi = float(oi_hist_rows[-2]["sumOpenInterestValue"])
        curr_oi = float(oi_hist_rows[-1]["sumOpenInterestValue"])
        return round(((curr_oi - prev_oi) / prev_oi) * 100.0, 2) if prev_oi > 0 else None
    except Exception:
        return None


def parse_coingecko_fundamentals(rows: list[dict[str, Any]], tvl_by_chain: dict[str, float]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for r in rows:
        sym = str(r.get("symbol") or "").upper()
        if not sym or sym in out:
            continue
        mcap = float(r["market_cap"]) if r.get("market_cap") is not None else None
        circ = r.get("circulating_supply")
        denom = r.get("max_supply") or r.get("total_supply")
        circ_pct = round(max(0.0, min(100.0, (float(circ) / float(denom)) * 100.0)), 2) if (circ is not None and denom and float(denom) > 0) else None
        chain_name = CHAIN_TVL_MAP.get(sym)
        tvl = tvl_by_chain.get(chain_name) if chain_name else None
        out[sym] = {
            "market_cap_usd": round(mcap, 2) if mcap is not None else None,
            "exchange_netflow_24h": None,
            "active_addresses_24h": None,
            "mvrv_ratio": None,
            "nvt_ratio": None,
            "tvl_usd": round(tvl, 2) if tvl is not None else None,
            "circulating_supply_pct": circ_pct,
        }
    return out


def fetch_fundamentals_batch() -> dict[str, dict[str, Any]]:
    tvl_by_chain: dict[str, float] = {}
    try:
        r_tvl = requests.get("https://api.llama.fi/v2/chains", timeout=10)
        if r_tvl.ok:
            for ch in r_tvl.json():
                if ch.get("name") and ch.get("tvl") is not None:
                    tvl_by_chain[str(ch["name"])] = float(ch["tvl"])
    except Exception:
        pass
    try:
        r_cg = requests.get(
            "https://api.coingecko.com/api/v3/coins/markets",
            params={"vs_currency": "usd", "order": "market_cap_desc", "per_page": 100, "page": 1},
            timeout=12,
        )
        if r_cg.ok and isinstance(r_cg.json(), list):
            return parse_coingecko_fundamentals(r_cg.json(), tvl_by_chain)
    except Exception:
        pass
    return {}


def _fetch_yahoo_last_close(ticker: str) -> float | None:
    try:
        r = requests.get(
            f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}",
            params={"range": "5d", "interval": "1d"},
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=8,
        )
        if not r.ok:
            return None
        res = r.json().get("chart", {}).get("result", [])
        if not res:
            return None
        closes = [c for c in res[0].get("indicators", {}).get("quote", [{}])[0].get("close", []) if c is not None]
        return round(float(closes[-1]), 3) if closes else None
    except Exception:
        return None


def fetch_macro_block() -> dict[str, Any]:
    macro: dict[str, Any] = {
        "dxy": _fetch_yahoo_last_close("DX-Y.NYB"),
        "us10y_yield_pct": _fetch_yahoo_last_close("%5ETNX"),
        "btc_dominance_pct": None,
        "fear_greed_index": None,
        "global_liquidity_trend": None,
        "iran_inflation_yoy_pct": None,
    }
    try:
        fng = requests.get("https://api.alternative.me/fng/?limit=1", timeout=8)
        if fng.ok:
            macro["fear_greed_index"] = int(fng.json()["data"][0]["value"])
    except Exception:
        pass
    try:
        gl = requests.get("https://api.coingecko.com/api/v3/global", timeout=8)
        if gl.ok:
            gdata = gl.json().get("data", {})
            dom = gdata.get("market_cap_percentage", {}).get("btc")
            if dom is not None:
                macro["btc_dominance_pct"] = round(float(dom), 2)
            chg = gdata.get("market_cap_change_percentage_24h_usd")
            if chg is not None:
                fchg = float(chg)
                macro["global_liquidity_trend"] = "expanding" if fchg > 2.0 else ("contracting" if fchg < -2.0 else "neutral")
    except Exception:
        pass
    return macro


def fetch_binance_ohlcv(symbol: str, interval: str, limit: int = 240) -> pd.DataFrame | None:
    pair = f"{symbol}USDT" if not symbol.endswith("USDT") else symbol
    try:
        r = requests.get("https://api.binance.com/api/v3/klines", params={"symbol": pair, "interval": interval, "limit": limit}, timeout=10)
        if not r.ok:
            return None
        rows = r.json()
        if not isinstance(rows, list) or not rows:
            return None
        return pd.DataFrame(
            [{"open": float(c[1]), "high": float(c[2]), "low": float(c[3]), "close": float(c[4]), "volume": float(c[5])} for c in rows]
        )
    except Exception:
        return None


def fetch_binance_derivatives(symbol: str) -> dict[str, Any] | None:
    pair = f"{symbol}USDT"
    out: dict[str, Any] = {
        "funding_rate": None, "open_interest_usd": None,
        "open_interest_change_24h_pct": None, "long_short_ratio": None, "liquidations_24h_usd": None,
    }
    mark_price = None
    any_ok = False
    try:
        fr = requests.get("https://fapi.binance.com/fapi/v1/premiumIndex", params={"symbol": pair}, timeout=6)
        if fr.ok:
            j = fr.json()
            out["funding_rate"] = float(j.get("lastFundingRate", 0.0))
            mark_price = float(j.get("markPrice", 0.0)) or None
            any_ok = True
    except Exception:
        pass
    try:
        oi = requests.get("https://fapi.binance.com/fapi/v1/openInterest", params={"symbol": pair}, timeout=6)
        if oi.ok and mark_price:
            out["open_interest_usd"] = round(float(oi.json().get("openInterest", 0.0)) * mark_price, 2)
            any_ok = True
    except Exception:
        pass
    try:
        oih = requests.get("https://fapi.binance.com/futures/data/openInterestHist", params={"symbol": pair, "period": "1d", "limit": 2}, timeout=6)
        if oih.ok and isinstance(oih.json(), list):
            out["open_interest_change_24h_pct"] = compute_oi_change_pct(oih.json())
            any_ok = True
    except Exception:
        pass
    try:
        ls = requests.get("https://fapi.binance.com/futures/data/globalLongShortAccountRatio", params={"symbol": pair, "period": "1d", "limit": 1}, timeout=6)
        if ls.ok and isinstance(ls.json(), list) and ls.json():
            out["long_short_ratio"] = round(float(ls.json()[0].get("longShortRatio", 1.0)), 3)
            any_ok = True
    except Exception:
        pass
    return out if any_ok else None


def combine_mtf_signals_and_boards(items: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, list[dict[str, Any]]]]:
    """Combine 4h/1d/1w signals into one weighted MTF signal per coin + build Top-Opportunities & High-Risk boards."""
    by_sym: dict[str, dict[str, dict[str, Any]]] = {}
    for it in items:
        by_sym.setdefault(it["symbol"], {})[it["timeframe"]] = it

    mtf_list: list[dict[str, Any]] = []
    opps: list[dict[str, Any]] = []
    risks: list[dict[str, Any]] = []

    for sym, tf_map in by_sym.items():
        w_sum = 0.0
        weighted_score = 0.0
        weighted_conf = 0.0
        biases = []
        for tf, it in tf_map.items():
            w = TF_WEIGHTS.get(tf, 0.25)
            w_sum += w
            weighted_score += w * float(it["signal"]["composite_score"])
            weighted_conf += w * float(it["signal"]["confidence"])
            biases.append(it["signal"]["bias"])

        mtf_score = round(weighted_score / w_sum, 1) if w_sum > 0 else 50.0
        mtf_conf = round(weighted_conf / w_sum, 2) if w_sum > 0 else 0.0
        mtf_bias = "bullish" if mtf_score >= 62.0 else ("bearish" if mtf_score <= 38.0 else "neutral")
        if all(b == "bullish" for b in biases):
            alignment = "full_bullish"
        elif all(b == "bearish" for b in biases):
            alignment = "full_bearish"
        else:
            alignment = "mixed"

        d1 = tf_map.get("1d") or next(iter(tf_map.values()))
        ind = d1["indicators"]
        vol_30d = ind.get("volatility_30d_annualized_pct")
        rsi_div = ind.get("rsi_divergence")
        poc = ind.get("vp_poc")
        rr = d1["signal"].get("risk_reward")

        mtf_list.append({
            "symbol": sym,
            "mtf_composite_score": mtf_score,
            "mtf_bias": mtf_bias,
            "alignment": alignment,
            "timeframes_used": sorted(tf_map.keys()),
            "confidence": mtf_conf,
            "rsi_divergence_1d": rsi_div,
            "vp_poc_1d": poc,
            "volatility_30d_pct": vol_30d,
            "risk_reward_1d": rr,
        })

        # Top Opportunities criteria
        if mtf_bias == "bullish":
            reasons = [f"MTF score {mtf_score}/100 ({alignment})"]
            if rsi_div == "bullish":
                reasons.append("Bullish RSI divergence (1d)")
            if poc and ind.get("close") and float(ind["close"]) > float(poc):
                reasons.append("Trading above Volume Profile POC")
            if rr and rr >= 1.5:
                reasons.append(f"R:R {rr}")
            opps.append({"symbol": sym, "mtf_composite_score": mtf_score, "mtf_bias": mtf_bias, "risk_reward": rr, "reasons": reasons})

        # High-Risk Board scoring
        r_score = 0.0
        r_flags: list[str] = []
        if vol_30d is not None and vol_30d >= 80.0:
            r_score += min(45.0, (vol_30d - 60.0) * 0.6)
            r_flags.append(f"High 30d annualized volatility ({vol_30d}%)")
        if rsi_div == "bearish":
            r_score += 20.0
            r_flags.append("Bearish RSI divergence (1d)")
        rsi_v = ind.get("rsi_14")
        if rsi_v is not None and (rsi_v > 75 or rsi_v < 25):
            r_score += 15.0
            r_flags.append(f"Extreme RSI(14): {rsi_v}")
        fr = (d1.get("derivatives") or {}).get("funding_rate")
        if fr is not None and abs(fr) >= 0.0005:
            r_score += 20.0
            r_flags.append(f"Crowded funding rate ({fr * 100:.3f}%)")
        if r_flags:
            risks.append({"symbol": sym, "risk_score": round(min(100.0, r_score), 1), "volatility_30d_pct": vol_30d, "risk_flags": r_flags})

    mtf_list.sort(key=lambda x: x["mtf_composite_score"], reverse=True)
    opps.sort(key=lambda x: x["mtf_composite_score"], reverse=True)
    risks.sort(key=lambda x: x["risk_score"], reverse=True)
    return mtf_list, {"top_opportunities": opps[:10], "high_risk_board": risks[:10]}


def run_crypto_analysis(*, mock: bool = False, max_symbols: int = 100) -> dict[str, Any]:
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    bt_index = load_backtest_index()
    timeframes = cfg["crypto"]["timeframes"]  # ["4h", "1d", "1w"]

    symbols: list[str] = []
    if PRICES_PATH.exists():
        snap = json.loads(PRICES_PATH.read_text(encoding="utf-8"))
        symbols = [a["symbol"] for a in snap.get("assets", []) if a.get("market") == "crypto"]
    if not symbols:
        symbols = cfg["crypto"]["static_fallback_symbols"]
    symbols = [s for s in symbols if s not in STABLECOINS][:max_symbols]
    if mock:
        symbols = ["BTC", "ETH", "SOL", "BNB", "AVAX"]

    macro = (
        {"dxy": 104.2, "us10y_yield_pct": 4.25, "btc_dominance_pct": 56.4, "fear_greed_index": 64, "global_liquidity_trend": "neutral", "iran_inflation_yoy_pct": None}
        if mock
        else fetch_macro_block()
    )
    fundamentals_map = {} if mock else fetch_fundamentals_batch()

    items: list[dict[str, Any]] = []
    daily_closes: dict[str, pd.Series] = {}

    def analyze_one(idx: int, sym: str) -> tuple[list[dict[str, Any]], pd.Series | None]:
        sym_items: list[dict[str, Any]] = []
        d1_close = None
        deriv = (
            {"funding_rate": 0.00012, "open_interest_usd": 18500000000.0, "open_interest_change_24h_pct": 2.4, "long_short_ratio": 1.18, "liquidations_24h_usd": None}
            if mock
            else (fetch_binance_derivatives(sym) if idx < 35 else None)
        )
        onchain = (
            {"market_cap_usd": 1800000000000.0 / (idx + 1), "exchange_netflow_24h": None, "active_addresses_24h": None, "mvrv_ratio": None, "nvt_ratio": None, "tvl_usd": 65000000000.0 if sym == "ETH" else None, "circulating_supply_pct": 94.2}
            if mock
            else fundamentals_map.get(sym)
        )
        for tf in timeframes:
            df = make_synthetic_ohlcv(100 + idx * 7 + len(tf), 95000.0 / (idx + 1), bars=240) if mock else fetch_binance_ohlcv(sym, tf)
            if df is None or len(df) < 20:
                continue
            if tf == "1d":
                d1_close = df["close"].reset_index(drop=True)
            ind = compute_indicators(df)
            regime = classify_regime(ind, len(df))
            levels = support_resistance_levels(df)
            sig = build_signal(ind, regime, levels, derivatives=deriv, backtest_stats=bt_index, data_points=len(df))
            sym_items.append({
                "symbol": sym, "timeframe": tf, "regime": regime, "data_points_used": len(df),
                "indicators": ind, "derivatives": deriv, "onchain_fundamental": onchain,
                "macro": macro, "iran": None, "signal": sig,
            })
        return sym_items, d1_close

    with ThreadPoolExecutor(max_workers=1 if mock else 6) as pool:
        futs = {pool.submit(analyze_one, i, s): s for i, s in enumerate(symbols)}
        for fut in as_completed(futs):
            sym = futs[fut]
            sym_items, d1_close = fut.result()
            items.extend(sym_items)
            if d1_close is not None and len(daily_closes) < 15:
                daily_closes[sym] = d1_close

    mtf_signals, boards = combine_mtf_signals_and_boards(items)
    return {
        "schema_version": "1.1.0",
        "generated_at": utc_now_iso(),
        "market_scope": "crypto",
        "disclaimer": DISCLAIMER,
        "correlation_matrix": compute_correlation_matrix(daily_closes),
        "combined_mtf_signals": mtf_signals,
        "boards": boards,
        "items": items,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Compute ~100-coin crypto analysis, MTF signals & boards.")
    parser.add_argument("--mock", action="store_true", help="Offline test mode ONLY.")
    parser.add_argument("--max-symbols", type=int, default=100)
    args = parser.parse_args()

    payload = run_crypto_analysis(mock=args.mock, max_symbols=args.max_symbols)
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_PATH} ({len(payload['items'])} items, {len(payload['combined_mtf_signals'])} MTF signals, mock={args.mock})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
