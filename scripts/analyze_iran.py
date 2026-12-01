"""Item 5 — Iran Market Analysis Engine:
- Live P/E, EPS, P/B, real/legal buyer-seller power, order-book strength
- Market Breadth (advancing/declining/A-D ratio/% above EMA20/net real money flow)
- Sector Rotation (leading/improving/weakening/lagging)
- Explicit `data_availability` map per stock and at snapshot root
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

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
from lib.tsetmc_client import (
    aggregate_data_availability,
    build_field_availability,
    compute_market_breadth,
    compute_sector_rotation,
    fetch_nobitex_usdt_irt_history,
    fetch_tgju_daily_history,
    fetch_tse_daily_history,
    fetch_tse_live_iran_block,
    fetch_tse_market_watch,
    resample_daily_to_weekly,
)

CONFIG_PATH = ROOT / "config" / "markets.config.json"
PRICES_DIR = ROOT / "public" / "data" / "prices"
BACKTEST_PATH = ROOT / "public" / "data" / "backtests" / "latest.json"
OUT_PATH = ROOT / "public" / "data" / "analysis" / "iran.json"

DISCLAIMER = "تحلیل صرفاً داده‌محور و آموزشی است و مشاوره خرید یا فروش سهام، ارز یا طلا محسوب نمی‌شود."


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def load_backtest_index() -> dict[str, dict[str, Any]]:
    if not BACKTEST_PATH.exists():
        return {}
    data = json.loads(BACKTEST_PATH.read_text(encoding="utf-8"))
    return {row["signal_type"]: row for row in data.get("by_signal_type", []) if row.get("market_scope") == "iran"}


def save_real_history_cache(sym: str, df_daily: pd.DataFrame) -> None:
    PRICES_DIR.mkdir(parents=True, exist_ok=True)
    (PRICES_DIR / f"history_{sym}_1d.json").write_text(df_daily.tail(365).to_json(orient="records"), encoding="utf-8")


def run_iran_analysis(*, mock: bool = False, max_stocks: int = 40) -> dict[str, Any]:
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    bt_index = load_backtest_index()
    iran_cfg = cfg["iran"]

    items: list[dict[str, Any]] = []
    daily_closes: dict[str, pd.Series] = {}
    stock_breadth_rows: list[dict[str, Any]] = []
    collected_iran_blocks: list[dict[str, Any]] = []

    if mock:
        universe = [
            ("USD_FREE", False, None, 0.4),
            ("GOLD_18K", False, None, 0.8),
            ("فولاد", True, "فلزات اساسی", 2.1),
            ("فملی", True, "فلزات اساسی", 1.5),
            ("شپنا", True, "فرآورده‌های نفتی", -1.2),
        ]
        for idx, (sym, is_stock, sec, chg) in enumerate(universe):
            df_1d = make_synthetic_ohlcv(500 + idx * 13, 72500.0 if not is_stock else 4150.0, bars=220, drift=0.0012, vol=0.018)
            daily_closes[sym] = df_1d["close"].reset_index(drop=True)
            ind_1d = compute_indicators(df_1d)
            iran_block = None
            if is_stock:
                iran_block = {
                    "real_buyer_power": 42000000.0,
                    "real_seller_power": 28000000.0,
                    "real_buyer_to_seller_ratio": 1.5 if chg > 0 else 0.8,
                    "real_money_flow_irt": 18500000000.0 if chg > 0 else -9200000000.0,
                    "legal_buy_share_pct": 22.4,
                    "legal_sell_share_pct": 38.1,
                    "pe_ratio": 6.8,
                    "eps": 610.0,
                    "pb_ratio": 2.4,
                    "order_book_strength": 0.42 if chg > 0 else -0.3,
                    "volume_vs_30d_avg": ind_1d.get("volume_vs_30d_avg") or 1.65,
                    "sector_name": sec,
                }
                iran_block["data_availability"] = build_field_availability(iran_block)
                collected_iran_blocks.append(iran_block)
                stock_breadth_rows.append({
                    "symbol": sym,
                    "sector_name": sec,
                    "change_pct": chg,
                    "trade_value_irt": 95000000000.0,
                    "above_ema20": bool(ind_1d["close"] and ind_1d["ema_20"] and ind_1d["close"] > ind_1d["ema_20"]),
                    "real_money_flow_irt": iran_block["real_money_flow_irt"],
                    "real_buyer_to_seller_ratio": iran_block["real_buyer_to_seller_ratio"],
                })
            for tf, df in (("1d", df_1d), ("1w", resample_daily_to_weekly(df_1d))):
                ind = ind_1d if tf == "1d" else compute_indicators(df)
                regime = classify_regime(ind, len(df))
                sig = build_signal(ind, regime, support_resistance_levels(df), iran_block=iran_block, backtest_stats=bt_index, data_points=len(df))
                items.append({
                    "symbol": sym, "timeframe": tf, "regime": regime, "data_points_used": len(df),
                    "indicators": ind, "derivatives": None, "onchain_fundamental": None, "macro": None,
                    "iran": iran_block, "signal": sig,
                })
    else:
        # LIVE PATH — ZERO synthetic data
        for sym in iran_cfg["fx_symbols"] + iran_cfg["gold_symbols"]:
            df_1d = fetch_nobitex_usdt_irt_history(240) if sym == "USDT_IRT" else fetch_tgju_daily_history(sym, 240)
            if df_1d is None or len(df_1d) < 20:
                continue
            save_real_history_cache(sym, df_1d)
            daily_closes[sym] = df_1d["close"].reset_index(drop=True)
            for tf, df in (("1d", df_1d), ("1w", resample_daily_to_weekly(df_1d))):
                if len(df) < 15:
                    continue
                ind = compute_indicators(df)
                regime = classify_regime(ind, len(df))
                sig = build_signal(ind, regime, support_resistance_levels(df), backtest_stats=bt_index, data_points=len(df))
                items.append({
                    "symbol": sym, "timeframe": tf, "regime": regime, "data_points_used": len(df),
                    "indicators": ind, "derivatives": None, "onchain_fundamental": None, "macro": None,
                    "iran": None, "signal": sig,
                })

        watch = fetch_tse_market_watch(top_n=max(100, max_stocks))
        for sym in list(watch.keys())[:max_stocks]:
            meta = watch[sym]
            ins_code = meta["ins_code"]
            df_1d = fetch_tse_daily_history(ins_code, days=240)
            if df_1d is None or len(df_1d) < 20:
                continue
            save_real_history_cache(sym, df_1d)
            daily_closes[sym] = df_1d["close"].reset_index(drop=True)
            last_close_irr = float(df_1d["close"].iloc[-1])
            ind_1d = compute_indicators(df_1d)

            iran_block = fetch_tse_live_iran_block(
                ins_code, last_close_irr, ind_1d.get("volume_vs_30d_avg"), sector_fallback=meta.get("sector_name")
            )
            collected_iran_blocks.append(iran_block)
            stock_breadth_rows.append({
                "symbol": sym,
                "sector_name": iran_block.get("sector_name") or meta.get("sector_name") or "سایر",
                "change_pct": meta.get("change_pct", 0.0),
                "trade_value_irt": float(meta.get("trade_value_irr") or 0.0) / 10.0,
                "above_ema20": bool(ind_1d["close"] and ind_1d["ema_20"] and ind_1d["close"] > ind_1d["ema_20"]),
                "real_money_flow_irt": iran_block.get("real_money_flow_irt"),
                "real_buyer_to_seller_ratio": iran_block.get("real_buyer_to_seller_ratio"),
            })

            for tf, df in (("1d", df_1d), ("1w", resample_daily_to_weekly(df_1d))):
                if len(df) < 15:
                    continue
                ind = ind_1d if tf == "1d" else compute_indicators(df)
                regime = classify_regime(ind, len(df))
                sig = build_signal(ind, regime, support_resistance_levels(df), iran_block=iran_block, backtest_stats=bt_index, data_points=len(df))
                items.append({
                    "symbol": sym, "timeframe": tf, "regime": regime, "data_points_used": len(df),
                    "indicators": ind, "derivatives": None, "onchain_fundamental": None, "macro": None,
                    "iran": iran_block, "signal": sig,
                })
            time.sleep(0.1)

    return {
        "schema_version": "1.1.0",
        "generated_at": utc_now_iso(),
        "market_scope": "iran",
        "disclaimer": DISCLAIMER,
        "correlation_matrix": compute_correlation_matrix(daily_closes),
        "market_breadth": compute_market_breadth(stock_breadth_rows) if stock_breadth_rows else None,
        "sector_rotation": compute_sector_rotation(stock_breadth_rows),
        "data_availability": aggregate_data_availability(collected_iran_blocks),
        "items": items,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Compute Iran FX, Gold, TSE analysis, breadth, sector rotation & availability map.")
    parser.add_argument("--mock", action="store_true", help="Offline test mode ONLY.")
    parser.add_argument("--max-stocks", type=int, default=40)
    args = parser.parse_args()

    payload = run_iran_analysis(mock=args.mock, max_stocks=args.max_stocks)
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_PATH} ({len(payload['items'])} items, {len(payload['sector_rotation'])} sectors, mock={args.mock})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
