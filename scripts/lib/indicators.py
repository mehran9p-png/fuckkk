"""Deterministic quant indicators, regime classifier, composite scoring, trade-plan math, and correlations."""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd


def ema(series: pd.Series, span: int) -> pd.Series:
    return series.ewm(span=span, adjust=False).mean()


def rsi(series: pd.Series, period: int = 14) -> pd.Series:
    delta = series.diff()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)
    avg_gain = gain.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0, np.nan)
    out = 100.0 - (100.0 / (1.0 + rs))
    return out.fillna(50.0)


def macd(series: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9) -> tuple[pd.Series, pd.Series, pd.Series]:
    macd_line = ema(series, fast) - ema(series, slow)
    signal_line = ema(macd_line, signal)
    hist = macd_line - signal_line
    return macd_line, signal_line, hist


def atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    high_low = df["high"] - df["low"]
    high_close = (df["high"] - df["close"].shift(1)).abs()
    low_close = (df["low"] - df["close"].shift(1)).abs()
    tr = pd.concat([high_low, high_close, low_close], axis=1).max(axis=1)
    return tr.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()


def bollinger(series: pd.Series, period: int = 20, std_mult: float = 2.0) -> tuple[pd.Series, pd.Series, pd.Series]:
    mid = series.rolling(window=period, min_periods=period).mean()
    std = series.rolling(window=period, min_periods=period).std(ddof=0)
    return mid + std_mult * std, mid, mid - std_mult * std


def safe_float(val: Any, digits: int = 4) -> float | None:
    if val is None or (isinstance(val, float) and (math.isnan(val) or math.isinf(val))):
        return None
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, digits)
    except Exception:
        return None



def compute_volume_profile(df: pd.DataFrame, bins: int = 24, lookback: int = 90) -> dict[str, float | None]:
    """Compute deterministic Volume Profile (POC, VAH, VAL covering 70% of volume) over recent bars."""
    recent = df.tail(lookback)
    if len(recent) < 10 or "volume" not in recent.columns:
        return {"vp_poc": None, "vp_vah": None, "vp_val": None}
    prices = ((recent["high"].astype(float) + recent["low"].astype(float) + recent["close"].astype(float)) / 3.0).to_numpy()
    vols = recent["volume"].astype(float).clip(lower=0.0).to_numpy()
    total_vol = float(vols.sum())
    if total_vol <= 0 or float(prices.max()) <= float(prices.min()):
        return {"vp_poc": None, "vp_vah": None, "vp_val": None}

    hist, edges = np.histogram(prices, bins=bins, weights=vols)
    mids = (edges[:-1] + edges[1:]) / 2.0
    poc_idx = int(np.argmax(hist))
    poc = float(mids[poc_idx])

    # Expand outward from POC until >= 70% of total volume is captured
    lo_idx = poc_idx
    hi_idx = poc_idx
    cum_vol = float(hist[poc_idx])
    target_vol = 0.70 * total_vol
    while cum_vol < target_vol and (lo_idx > 0 or hi_idx < bins - 1):
        left_v = float(hist[lo_idx - 1]) if lo_idx > 0 else -1.0
        right_v = float(hist[hi_idx + 1]) if hi_idx < bins - 1 else -1.0
        if right_v >= left_v and hi_idx < bins - 1:
            hi_idx += 1
            cum_vol += float(hist[hi_idx])
        elif lo_idx > 0:
            lo_idx -= 1
            cum_vol += float(hist[lo_idx])
        else:
            break

    return {
        "vp_poc": safe_float(poc, 4),
        "vp_vah": safe_float(float(edges[hi_idx + 1]), 4),
        "vp_val": safe_float(float(edges[lo_idx]), 4),
    }


def detect_rsi_divergence(df: pd.DataFrame, rsi_series: pd.Series, lookback: int = 40) -> str:
    """Detect deterministic swing-pivot bullish or bearish RSI divergence over the last `lookback` bars."""
    if len(df) < 20:
        return "none"
    closes = df["close"].astype(float).tail(lookback).reset_index(drop=True)
    rsis = rsi_series.astype(float).tail(lookback).reset_index(drop=True)
    n = len(closes)
    if n < 12:
        return "none"

    lows_idx = [i for i in range(2, n - 2) if closes[i] <= closes[i - 1] and closes[i] <= closes[i - 2] and closes[i] <= closes[i + 1] and closes[i] <= closes[i + 2]]
    highs_idx = [i for i in range(2, n - 2) if closes[i] >= closes[i - 1] and closes[i] >= closes[i - 2] and closes[i] >= closes[i + 1] and closes[i] >= closes[i + 2]]

    if len(lows_idx) >= 2:
        i1, i2 = lows_idx[-2], lows_idx[-1]
        if closes[i2] < closes[i1] and rsis[i2] > rsis[i1] + 2.0:
            return "bullish"
    if len(highs_idx) >= 2:
        i1, i2 = highs_idx[-2], highs_idx[-1]
        if closes[i2] > closes[i1] and rsis[i2] < rsis[i1] - 2.0:
            return "bearish"
    return "none"


def compute_indicators(df: pd.DataFrame) -> dict[str, Any]:
    close = df["close"].astype(float)
    n = len(df)
    rsi_14 = rsi(close, 14)
    m_line, m_sig, m_hist = macd(close)
    e20 = ema(close, 20)
    e50 = ema(close, 50)
    e200 = ema(close, 200) if n >= 200 else pd.Series([np.nan] * n, index=df.index)
    atr_14 = atr(df, 14)
    bb_up, _, bb_lo = bollinger(close, 20, 2.0)

    rets = close.pct_change().dropna()
    vol_30d = float(rets.tail(30).std() * math.sqrt(365) * 100.0) if len(rets) >= 10 else None
    ath = float(df["high"].max()) if n > 0 else None
    last_close = float(close.iloc[-1])
    dd_ath = ((last_close - ath) / ath) * 100.0 if ath and ath > 0 else None
    if dd_ath is not None and dd_ath > 0:
        dd_ath = 0.0

    vol_ratio = None
    if "volume" in df.columns and len(df) >= 30:
        avg_v = float(df["volume"].tail(30).mean())
        if avg_v > 0:
            vol_ratio = float(df["volume"].iloc[-1]) / avg_v

    return {
        "close": safe_float(last_close, 6),
        "rsi_14": safe_float(rsi_14.iloc[-1], 2),
        "macd": safe_float(m_line.iloc[-1], 6),
        "macd_signal": safe_float(m_sig.iloc[-1], 6),
        "macd_hist": safe_float(m_hist.iloc[-1], 6),
        "ema_20": safe_float(e20.iloc[-1], 6),
        "ema_50": safe_float(e50.iloc[-1], 6),
        "ema_200": safe_float(e200.iloc[-1], 6),
        "atr_14": safe_float(atr_14.iloc[-1], 6),
        "bb_upper": safe_float(bb_up.iloc[-1], 6),
        "bb_lower": safe_float(bb_lo.iloc[-1], 6),
        "volatility_30d_annualized_pct": safe_float(vol_30d, 2),
        "drawdown_from_ath_pct": safe_float(dd_ath, 2),
        "volume_vs_30d_avg": safe_float(vol_ratio, 2),
        **compute_volume_profile(df),
        "rsi_divergence": detect_rsi_divergence(df, rsi_14),
    }


def classify_regime(ind: dict[str, Any], data_points: int) -> str:
    if data_points < 50:
        return "insufficient_data"
    vol = ind.get("volatility_30d_annualized_pct")
    if vol is not None and vol >= 110.0:
        return "high_volatility"
    c, e20, e50 = ind.get("close"), ind.get("ema_20"), ind.get("ema_50")
    if c is not None and e20 is not None and e50 is not None:
        if c > e20 > e50:
            return "trending_up"
        if c < e20 < e50:
            return "trending_down"
    return "ranging"


def support_resistance_levels(df: pd.DataFrame) -> dict[str, list[float]]:
    if len(df) < 10:
        return {"support": [], "resistance": []}
    last_close = float(df["close"].iloc[-1])
    recent = df.tail(60)
    lows = sorted({round(float(recent["low"].quantile(q)), 4) for q in (0.05, 0.20) if float(recent["low"].quantile(q)) < last_close})
    highs = sorted({round(float(recent["high"].quantile(q)), 4) for q in (0.80, 0.95) if float(recent["high"].quantile(q)) > last_close})
    return {"support": lows[-2:], "resistance": highs[:2]}


def build_signal(
    ind: dict[str, Any],
    regime: str,
    levels: dict[str, list[float]],
    *,
    derivatives: dict[str, Any] | None = None,
    iran_block: dict[str, Any] | None = None,
    backtest_stats: dict[str, Any] | None = None,
    data_points: int = 0,
) -> dict[str, Any]:
    score = 50.0
    c = ind.get("close")
    e20, e50, e200 = ind.get("ema_20"), ind.get("ema_50"), ind.get("ema_200")
    rsi_v = ind.get("rsi_14")
    m_hist = ind.get("macd_hist")

    if c and e20 and e50:
        if c > e20 > e50:
            score += 14.0
        elif c < e20 < e50:
            score -= 14.0
    if c and e200:
        score += 8.0 if c > e200 else -8.0
    if rsi_v is not None:
        if 52 <= rsi_v <= 68:
            score += 8.0
        elif rsi_v < 30:
            score += 6.0  # oversold mean-reversion tilt
        elif rsi_v > 75:
            score -= 6.0
        elif 32 <= rsi_v <= 48:
            score -= 6.0
    if m_hist is not None:
        score += 6.0 if m_hist > 0 else -6.0
    div = ind.get("rsi_divergence")
    if div == "bullish":
        score += 6.0
    elif div == "bearish":
        score -= 6.0

    # Optional derivatives tilt (crowded funding penalty / alignment)
    if derivatives:
        fr = derivatives.get("funding_rate")
        if fr is not None:
            if fr > 0.0005:
                score -= 5.0
            elif fr < -0.0003:
                score += 5.0

    # Optional Iran real-money & order-book tilt
    if iran_block:
        power_ratio = iran_block.get("real_buyer_to_seller_ratio")
        ob = iran_block.get("order_book_strength")
        vol_ratio = iran_block.get("volume_vs_30d_avg")
        if power_ratio is not None:
            if power_ratio >= 1.3:
                score += 10.0
            elif power_ratio <= 0.75:
                score -= 10.0
        if ob is not None:
            score += max(-8.0, min(8.0, ob * 8.0))
        if vol_ratio is not None and vol_ratio >= 1.5 and score > 50:
            score += 5.0

    composite = round(max(0.0, min(100.0, score)), 1)
    if composite >= 62.0:
        bias = "bullish"
    elif composite <= 38.0:
        bias = "bearish"
    else:
        bias = "neutral"

    # Choose signal_type transparently
    if iran_block and (iran_block.get("real_buyer_to_seller_ratio") or 0) >= 1.3:
        signal_type = "iran_smart_money_flow"
    elif rsi_v is not None and (rsi_v < 30 or rsi_v > 75):
        signal_type = "rsi_mean_reversion"
    elif regime in ("trending_up", "trending_down"):
        signal_type = "ema_trend_pullback"
    else:
        signal_type = "breakout_momentum"

    # Honest confidence derived from distance from neutral + sample size cap
    raw_conf = min(0.85, abs(composite - 50.0) / 55.0)
    if data_points < 50:
        raw_conf = min(raw_conf, 0.30)

    bt_wr = None
    bt_n = 0
    if backtest_stats and signal_type in backtest_stats:
        bt_wr = backtest_stats[signal_type].get("win_rate")
        bt_n = int(backtest_stats[signal_type].get("sample_size") or 0)
        if bt_n < 20:
            raw_conf = min(raw_conf, 0.45)

    atr_v = ind.get("atr_14")
    entry_zone = None
    stop_loss = None
    targets: list[dict[str, Any]] = []
    risk_reward = None
    invalidation_level = None
    invalidation_text = None

    if bias != "neutral" and c and atr_v and atr_v > 0:
        if bias == "bullish":
            e_low = round(c - 0.35 * atr_v, 4)
            e_high = round(c + 0.15 * atr_v, 4)
            sl = round(e_low - 1.5 * atr_v, 4)
            risk = max(c - sl, 1e-9)
            targets = [
                {"label": "T1 (1.5R)", "price": round(c + 1.5 * risk, 4), "r_multiple": 1.5},
                {"label": "T2 (2.5R)", "price": round(c + 2.5 * risk, 4), "r_multiple": 2.5},
                {"label": "T3 (4.0R)", "price": round(c + 4.0 * risk, 4), "r_multiple": 4.0},
            ]
            entry_zone = {"low": e_low, "high": e_high}
            stop_loss = sl
            invalidation_level = sl
            invalidation_text = f"Bullish setup invalidated on daily close below {sl}."
            risk_reward = 2.5
        else:
            e_low = round(c - 0.15 * atr_v, 4)
            e_high = round(c + 0.35 * atr_v, 4)
            sl = round(e_high + 1.5 * atr_v, 4)
            risk = max(sl - c, 1e-9)
            targets = [
                {"label": "T1 (1.5R)", "price": round(max(0.0, c - 1.5 * risk), 4), "r_multiple": 1.5},
                {"label": "T2 (2.5R)", "price": round(max(0.0, c - 2.5 * risk), 4), "r_multiple": 2.5},
            ]
            entry_zone = {"low": e_low, "high": e_high}
            stop_loss = sl
            invalidation_level = sl
            invalidation_text = f"Bearish setup invalidated on daily close above {sl}."
            risk_reward = 2.0
    else:
        invalidation_text = "No directional edge (neutral composite score); waiting for regime breakout."

    return {
        "signal_type": signal_type,
        "bias": bias,
        "composite_score": composite,
        "confidence": round(raw_conf, 2),
        "entry_zone": entry_zone,
        "stop_loss": stop_loss,
        "targets": targets,
        "risk_reward": risk_reward,
        "invalidation_level": invalidation_level,
        "invalidation_text": invalidation_text,
        "historical_win_rate": bt_wr,
        "sample_size": bt_n,
        "key_levels": levels,
    }


def compute_correlation_matrix(price_series: dict[str, pd.Series]) -> dict[str, dict[str, float]]:
    if len(price_series) < 2:
        return {}
    df = pd.DataFrame(price_series).pct_change().dropna()
    if len(df) < 10:
        return {}
    corr = df.corr().fillna(0.0)
    out: dict[str, dict[str, float]] = {}
    for row_sym in corr.index:
        out[row_sym] = {col_sym: round(float(max(-1.0, min(1.0, corr.loc[row_sym, col_sym]))), 3) for col_sym in corr.columns}
    return out


def make_synthetic_ohlcv(seed: int, base_price: float, bars: int = 240, drift: float = 0.0008, vol: float = 0.02) -> pd.DataFrame:
    """Deterministic synthetic OHLCV generator for offline --mock testing."""
    rng = np.random.default_rng(seed)
    rets = rng.normal(drift, vol, size=bars)
    closes = base_price * np.exp(np.cumsum(rets))
    opens = np.concatenate([[base_price], closes[:-1]])
    spread = np.abs(rng.normal(0.008, 0.004, size=bars))
    highs = np.maximum(opens, closes) * (1.0 + spread)
    lows = np.minimum(opens, closes) * (1.0 - spread)
    volumes = rng.uniform(1e6, 5e6, size=bars)
    return pd.DataFrame({"open": opens, "high": highs, "low": lows, "close": closes, "volume": volumes})
