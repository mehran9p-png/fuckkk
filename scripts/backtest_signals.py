"""Phase A — Honest Walk-Forward Backtester on REAL Historical OHLCV Data.
Guarantees:
1. ZERO synthetic data in the live path (Binance /api/v3/klines for crypto; real cached history files for Iran).
2. Strict chronological In-Sample (70%) / Out-of-Sample (30%) split; headline metrics report Out-of-Sample performance.
3. Zero look-ahead bias: causal rolling indicators only; bar t signal enters at bar t+1 open; stop-loss checked before target.
4. Explicit min_trades_threshold enforcement with insufficient_sample flag and honesty_caveats.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from lib.indicators import atr, ema, make_synthetic_ohlcv, rsi

CONFIG_PATH = ROOT / "config" / "markets.config.json"
PRICES_DIR = ROOT / "public" / "data" / "prices"
OUT_PATH = ROOT / "public" / "data" / "backtests" / "latest.json"

BINANCE_KLINES_URL = "https://api.binance.com/api/v3/klines"
DEFAULT_CRYPTO_BACKTEST_SYMBOLS = ["BTC", "ETH", "SOL", "BNB", "XRP", "ADA", "AVAX", "LINK", "DOGE", "DOT"]
WARMUP_BARS = 55


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def fetch_binance_daily_history(symbol: str, lookback_days: int = 730, timeout: int = 12) -> pd.DataFrame | None:
    """Fetch real daily OHLCV candles from Binance public API (supports >1000 days via pagination)."""
    pair = f"{symbol.upper()}USDT" if not symbol.upper().endswith("USDT") else symbol.upper()
    remaining = max(120, lookback_days)
    end_time_ms: int | None = None
    chunks: list[list[Any]] = []

    while remaining > 0:
        batch_limit = min(1000, remaining)
        params: dict[str, Any] = {"symbol": pair, "interval": "1d", "limit": batch_limit}
        if end_time_ms is not None:
            params["endTime"] = end_time_ms
        try:
            resp = requests.get(BINANCE_KLINES_URL, params=params, timeout=timeout)
            if not resp.ok:
                return None
            rows = resp.json()
            if not isinstance(rows, list) or not rows:
                break
            chunks.append(rows)
            remaining -= len(rows)
            if len(rows) < batch_limit:
                break
            end_time_ms = int(rows[0][0]) - 1
            time.sleep(0.15)
        except Exception:
            return None

    if not chunks:
        return None

    all_rows: list[Any] = []
    for chunk in reversed(chunks):
        all_rows.extend(chunk)

    df = pd.DataFrame(
        [
            {
                "open_time": int(c[0]),
                "open": float(c[1]),
                "high": float(c[2]),
                "low": float(c[3]),
                "close": float(c[4]),
                "volume": float(c[5]),
            }
            for c in all_rows
        ]
    )
    df = df.drop_duplicates(subset=["open_time"]).sort_values("open_time").reset_index(drop=True)
    return df


def load_real_iran_histories(symbols: list[str]) -> dict[str, pd.DataFrame]:
    """Load real Iran historical daily OHLCV snapshots from public/data/prices/history_<sym>_1d.json if available."""
    out: dict[str, pd.DataFrame] = {}
    for sym in symbols:
        p = PRICES_DIR / f"history_{sym}_1d.json"
        if not p.exists():
            continue
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            df = pd.DataFrame(raw)
            if {"open", "high", "low", "close", "volume"}.issubset(df.columns) and len(df) >= 120:
                out[sym] = df.reset_index(drop=True)
        except Exception:
            continue
    return out


def compute_causal_signal_flags(df: pd.DataFrame, signal_type: str) -> pd.Series:
    """Compute strictly causal boolean signal triggers on bar i using ONLY data from bars [0..i]."""
    close = df["close"].astype(float)
    high = df["high"].astype(float)
    volume = df["volume"].astype(float)

    e20 = ema(close, 20)
    e50 = ema(close, 50)
    r14 = rsi(close, 14)

    flags = pd.Series(False, index=df.index, dtype=bool)
    if signal_type == "ema_trend_pullback":
        flags = (close > e20) & (e20 > e50) & (r14 >= 45.0) & (r14 <= 62.0)
    elif signal_type == "rsi_mean_reversion":
        flags = r14 < 32.0
    elif signal_type == "breakout_momentum":
        prev_20_high = high.shift(1).rolling(window=20, min_periods=20).max()
        flags = close >= prev_20_high
    elif signal_type == "iran_smart_money_flow":
        prev_20_vol = volume.shift(1).rolling(window=20, min_periods=20).mean()
        flags = (prev_20_vol > 0) & (volume > 1.4 * prev_20_vol) & (close > e20)

    flags.iloc[:WARMUP_BARS] = False
    return flags.fillna(False)


def simulate_trades_window(
    df: pd.DataFrame,
    signal_type: str,
    *,
    start_idx: int,
    end_idx: int,
    fee_slippage_bps: float = 15.0,
    max_hold_bars: int = 15,
) -> list[float]:
    """Simulate trades where signal fires at bar i in [start_idx, end_idx - 2] and enters at bar i+1 open."""
    flags = compute_causal_signal_flags(df, signal_type)
    a14 = atr(df, 14)
    round_trip_cost = (fee_slippage_bps * 2.0) / 10000.0

    trades_pct: list[float] = []
    i = max(WARMUP_BARS, start_idx)
    limit = min(len(df), end_idx)

    while i < limit - 1:
        if not bool(flags.iloc[i]):
            i += 1
            continue

        entry_idx = i + 1
        entry = float(df["open"].iloc[entry_idx])
        if entry <= 0:
            i += 1
            continue

        atr_val = float(a14.iloc[i]) if not np.isnan(a14.iloc[i]) and a14.iloc[i] > 0 else entry * 0.02
        sl = entry - 1.5 * atr_val
        tp = entry + 2.5 * atr_val

        last_bar = min(entry_idx + max_hold_bars - 1, limit - 1)
        exit_price = float(df["close"].iloc[last_bar])
        exit_idx = last_bar

        for j in range(entry_idx, last_bar + 1):
            # Conservative tie-break: stop-loss checked strictly before take-profit
            if float(df["low"].iloc[j]) <= sl:
                exit_price = sl
                exit_idx = j
                break
            if float(df["high"].iloc[j]) >= tp:
                exit_price = tp
                exit_idx = j
                break

        ret = ((exit_price - entry) / entry) - round_trip_cost
        trades_pct.append(ret * 100.0)
        i = exit_idx + 1

    return trades_pct


def summarize_trades(trades_pct: list[float]) -> dict[str, Any]:
    sample = len(trades_pct)
    wins = [t for t in trades_pct if t > 0]
    losses = [t for t in trades_pct if t <= 0]
    win_rate = round(len(wins) / sample, 4) if sample > 0 else 0.0
    avg_win = round(float(np.mean(wins)), 2) if wins else 0.0
    avg_loss = round(float(np.mean(losses)), 2) if losses else 0.0
    gross_profit = sum(wins)
    gross_loss = abs(sum(losses))
    profit_factor = round(gross_profit / gross_loss, 2) if gross_loss > 0 else (None if gross_profit == 0 else 99.0)
    expectancy = round(float(np.mean(trades_pct)), 2) if sample > 0 else 0.0

    equity = 1.0
    peak = 1.0
    max_dd = 0.0
    for t_pct in trades_pct:
        equity *= max(0.0, 1.0 + t_pct / 100.0)
        peak = max(peak, equity)
        if peak > 0:
            max_dd = min(max_dd, ((equity - peak) / peak) * 100.0)

    return {
        "sample_size": sample,
        "win_rate": win_rate,
        "avg_win_pct": avg_win,
        "avg_loss_pct": avg_loss,
        "profit_factor": profit_factor,
        "max_drawdown_pct": round(min(0.0, max_dd), 2),
        "expectancy_pct": expectancy,
    }


def evaluate_universe_oos(
    dfs_by_symbol: dict[str, pd.DataFrame],
    signal_type: str,
    market_scope: str,
    *,
    data_source: str,
    lookback_days: int,
    fee_slippage_bps: float,
    min_trades_threshold: int,
    oos_ratio: float = 0.30,
) -> dict[str, Any]:
    is_trades: list[float] = []
    oos_trades: list[float] = []
    tested_symbols: list[str] = []

    for sym, df in dfs_by_symbol.items():
        if len(df) < WARMUP_BARS + 30:
            continue
        tested_symbols.append(sym)
        split_idx = max(WARMUP_BARS + 10, int(len(df) * (1.0 - oos_ratio)))
        is_trades.extend(
            simulate_trades_window(df, signal_type, start_idx=WARMUP_BARS, end_idx=split_idx, fee_slippage_bps=fee_slippage_bps)
        )
        oos_trades.extend(
            simulate_trades_window(df, signal_type, start_idx=split_idx, end_idx=len(df), fee_slippage_bps=fee_slippage_bps)
        )

    is_summary = summarize_trades(is_trades)
    oos_summary = summarize_trades(oos_trades)
    insufficient = oos_summary["sample_size"] < min_trades_threshold

    caveats = [
        f"Headline metrics reflect strict Out-of-Sample (last {int(oos_ratio * 100)}%) trades after {fee_slippage_bps} bps per-side fee/slippage.",
        "Past walk-forward performance does not guarantee future results; live volatility and gaps can exceed modeled slippage.",
    ]
    if not tested_symbols:
        caveats.insert(0, f"No real historical OHLCV data fetched for {market_scope} ({data_source}); synthetic data is strictly forbidden in live mode.")
    elif insufficient:
        caveats.insert(
            0,
            f"INSUFFICIENT SAMPLE: Out-of-Sample trade count ({oos_summary['sample_size']}) is below minimum threshold ({min_trades_threshold}); treat win rate as statistically unreliable.",
        )

    return {
        "signal_type": signal_type,
        "market_scope": market_scope,
        "data_source": data_source,
        "symbols_tested": tested_symbols,
        "lookback_days": lookback_days,
        "min_trades_threshold": min_trades_threshold,
        "insufficient_sample": insufficient,
        "oos_ratio": oos_ratio,
        # Headline metrics = conservative Out-of-Sample performance
        "sample_size": oos_summary["sample_size"],
        "win_rate": oos_summary["win_rate"],
        "avg_win_pct": oos_summary["avg_win_pct"],
        "avg_loss_pct": oos_summary["avg_loss_pct"],
        "profit_factor": oos_summary["profit_factor"],
        "max_drawdown_pct": oos_summary["max_drawdown_pct"],
        "expectancy_pct": oos_summary["expectancy_pct"],
        "fee_slippage_bps": fee_slippage_bps,
        "in_sample": is_summary,
        "out_of_sample": oos_summary,
        "honesty_caveats": caveats,
    }


def simulate_strategy(df: pd.DataFrame, signal_type: str, fee_slippage_bps: float = 15.0) -> dict[str, Any]:
    """Backward-compatible single-DataFrame helper used by unit tests."""
    trades = simulate_trades_window(df, signal_type, start_idx=WARMUP_BARS, end_idx=len(df), fee_slippage_bps=fee_slippage_bps)
    summary = summarize_trades(trades)
    caveats = [f"Includes {fee_slippage_bps} bps per-side fee/slippage; next-bar open entry, stop-first tie-break."]
    if summary["sample_size"] < 20:
        caveats.insert(0, f"Low sample size ({summary['sample_size']} < 20).")
    return {**summary, "fee_slippage_bps": fee_slippage_bps, "honesty_caveats": caveats}


def run_backtests(*, mock: bool = False, lookback_days: int | None = None, max_symbols: int = 10) -> dict[str, Any]:
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    bt_cfg = cfg["backtest_defaults"]
    lb = int(lookback_days or max(730, int(bt_cfg["lookback_days"])))
    bps = float(bt_cfg["fee_slippage_bps"])
    min_trades = int(bt_cfg.get("min_sample_size_warning", 20))

    crypto_dfs: dict[str, pd.DataFrame] = {}
    iran_dfs: dict[str, pd.DataFrame] = {}

    if mock:
        # Strictly gated behind --mock for offline CI tests only
        for idx, sym in enumerate(["BTC", "ETH", "SOL"]):
            crypto_dfs[sym] = make_synthetic_ohlcv(101 + idx * 17, 60000.0 / (idx + 1), bars=lb, drift=0.0008, vol=0.025)
        for idx, sym in enumerate(["فولاد", "فملی"]):
            iran_dfs[sym] = make_synthetic_ohlcv(505 + idx * 19, 3500.0, bars=lb, drift=0.001, vol=0.018)
        crypto_src = "mock_offline_test"
        iran_src = "mock_offline_test"
    else:
        # LIVE PATH: Real Binance historical klines ONLY; zero synthetic fallback
        symbols = DEFAULT_CRYPTO_BACKTEST_SYMBOLS[:max_symbols]
        for sym in symbols:
            df = fetch_binance_daily_history(sym, lookback_days=lb)
            if df is not None and len(df) >= WARMUP_BARS + 30:
                crypto_dfs[sym] = df
        crypto_src = "binance_api_klines_1d"

        iran_universe = cfg["iran"]["fx_symbols"] + cfg["iran"]["gold_symbols"] + cfg["iran"]["stocks"]["static_fallback_symbols"][:max_symbols]
        iran_dfs = load_real_iran_histories(iran_universe)
        iran_src = "real_iran_history_cache" if iran_dfs else "unavailable_no_synthetic_fallback"

    by_signal = []
    for st in ["ema_trend_pullback", "rsi_mean_reversion", "breakout_momentum"]:
        by_signal.append(
            evaluate_universe_oos(
                crypto_dfs,
                st,
                "crypto",
                data_source=crypto_src,
                lookback_days=lb,
                fee_slippage_bps=bps,
                min_trades_threshold=min_trades,
            )
        )

    for st in ["ema_trend_pullback", "iran_smart_money_flow"]:
        by_signal.append(
            evaluate_universe_oos(
                iran_dfs,
                st,
                "iran",
                data_source=iran_src,
                lookback_days=lb,
                fee_slippage_bps=bps,
                min_trades_threshold=min_trades,
            )
        )

    existing_log: list[dict[str, Any]] = []
    if OUT_PATH.exists():
        try:
            existing_log = json.loads(OUT_PATH.read_text(encoding="utf-8")).get("signal_log", [])
        except Exception:
            existing_log = []

    return {
        "schema_version": "1.1.0",
        "generated_at": utc_now_iso(),
        "methodology_notes": (
            "Real historical OHLCV walk-forward backtest (no synthetic data in live mode). "
            "Chronological 70% In-Sample / 30% Out-of-Sample split; headline stats report Out-of-Sample only. "
            "Causal indicators, next-bar open entry, stop-first intrabar tie-break, round-trip fee+slippage deducted."
        ),
        "by_signal_type": by_signal,
        "signal_log": existing_log[-250:],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Run honest walk-forward backtests on real historical OHLCV data.")
    parser.add_argument("--mock", action="store_true", help="Offline test mode ONLY (uses synthetic data).")
    parser.add_argument("--lookback-days", type=int, default=730)
    parser.add_argument("--max-symbols", type=int, default=10)
    args = parser.parse_args()

    payload = run_backtests(mock=args.mock, lookback_days=args.lookback_days, max_symbols=args.max_symbols)
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_PATH} ({len(payload['by_signal_type'])} strategies, mock={args.mock})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
