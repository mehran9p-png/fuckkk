"""Item 5 — Enhanced Iran Market Client (TSETMC, Nobitex UDF, TGJU History):
- Populates P/E, EPS, P/B, real/legal buyer-seller power, order-book strength, and sector_name in live mode
- Emits an explicit per-field `data_availability` map ("available" | "unavailable")
- Computes Market Breadth and Sector Rotation metrics
"""
from __future__ import annotations

import time
from typing import Any

import pandas as pd
import requests

HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; WealthMarketIntelBot/2.0)",
    "Accept": "application/json, text/plain, */*",
}

TGJU_HISTORY_SLUGS = {
    "USD_FREE": "price_dollar_rl",
    "EUR_FREE": "price_eur",
    "GOLD_18K": "geram18",
    "COIN_EMAMI": "sekee",
    "COIN_HALF": "nim",
    "COIN_QUARTER": "rob",
}

IRAN_TRACKED_FIELDS = [
    "real_buyer_power",
    "real_seller_power",
    "real_buyer_to_seller_ratio",
    "real_money_flow_irt",
    "legal_buy_share_pct",
    "legal_sell_share_pct",
    "pe_ratio",
    "eps",
    "pb_ratio",
    "order_book_strength",
    "volume_vs_30d_avg",
]


def _get_json(url: str, *, params: dict[str, Any] | None = None, timeout: int = 12) -> Any | None:
    try:
        r = requests.get(url, params=params, headers=HEADERS, timeout=timeout)
        if not r.ok:
            return None
        return r.json()
    except Exception:
        return None


def fetch_tse_market_watch(top_n: int = 100) -> dict[str, dict[str, Any]]:
    """Fetch TSE/IFB market watch: maps Persian ticker -> insCode, trade value, daily % change, and sector."""
    data = _get_json("https://cdn.tsetmc.com/api/ClosingPrice/GetMarketWatchInit", timeout=15)
    if not isinstance(data, dict):
        return {}
    rows = data.get("marketwatch") or data.get("closingPriceDaily") or []
    parsed: list[dict[str, Any]] = []
    for r in rows:
        sym = str(r.get("lva") or r.get("lVal18AFC") or "").strip()
        ins_code = str(r.get("insCode") or "").strip()
        if not sym or not ins_code:
            continue
        trade_val = float(r.get("qTotCap") or 0.0)
        last_close = float(r.get("pDrCotVal") or r.get("pClosing") or 0.0)
        yest_close = float(r.get("priceYesterday") or last_close or 0.0)
        chg_pct = ((last_close - yest_close) / yest_close * 100.0) if (yest_close > 0 and last_close > 0) else 0.0
        sector = str(r.get("lSecVal") or r.get("cSecVal") or "سایر").strip()
        parsed.append({
            "symbol": sym,
            "ins_code": ins_code,
            "trade_value_irr": trade_val,
            "last_close_irr": last_close,
            "change_pct": round(chg_pct, 2),
            "sector_name": sector,
        })
    parsed.sort(key=lambda x: x["trade_value_irr"], reverse=True)
    return {row["symbol"]: row for row in parsed[:top_n]}


def fetch_tse_daily_history(ins_code: str, days: int = 240) -> pd.DataFrame | None:
    data = _get_json(f"https://cdn.tsetmc.com/api/ClosingPrice/GetClosingPriceDailyList/{ins_code}/{days}", timeout=15)
    if not isinstance(data, dict):
        return None
    rows = data.get("closingPriceDaily") or []
    if len(rows) < 20:
        return None
    records = []
    for r in rows:
        o = float(r.get("priceFirst") or r.get("pClosing") or 0.0)
        h = float(r.get("priceMax") or o)
        l = float(r.get("priceMin") or o)
        c = float(r.get("pDrCotVal") or r.get("pClosing") or 0.0)
        v = float(r.get("qTotTran5J") or 0.0)
        dt = int(r.get("dEven") or 0)
        if c <= 0 or dt <= 0:
            continue
        records.append({"date_int": dt, "open": o, "high": h, "low": l, "close": c, "volume": v})
    if len(records) < 20:
        return None
    df = pd.DataFrame(records).drop_duplicates(subset=["date_int"]).sort_values("date_int").reset_index(drop=True)
    return df[["open", "high", "low", "close", "volume"]]


def compute_client_type_metrics(ct: dict[str, Any], last_close_irr: float) -> dict[str, float | None]:
    buy_i_vol = float(ct.get("buy_I_Volume") or 0.0)
    sell_i_vol = float(ct.get("sell_I_Volume") or 0.0)
    buy_n_vol = float(ct.get("buy_N_Volume") or 0.0)
    sell_n_vol = float(ct.get("sell_N_Volume") or 0.0)
    buy_i_cnt = float(ct.get("buy_CountI") or 0.0)
    sell_i_cnt = float(ct.get("sell_CountI") or 0.0)

    buyer_power = ((buy_i_vol * last_close_irr) / buy_i_cnt / 10.0) if (buy_i_cnt > 0 and last_close_irr > 0) else None
    seller_power = ((sell_i_vol * last_close_irr) / sell_i_cnt / 10.0) if (sell_i_cnt > 0 and last_close_irr > 0) else None
    ratio = (buyer_power / seller_power) if (buyer_power is not None and seller_power and seller_power > 0) else None
    money_flow_irt = ((buy_i_vol - sell_i_vol) * last_close_irr / 10.0) if last_close_irr > 0 else None

    tot_buy = buy_i_vol + buy_n_vol
    tot_sell = sell_i_vol + sell_n_vol
    legal_buy_pct = (buy_n_vol / tot_buy) * 100.0 if tot_buy > 0 else None
    legal_sell_pct = (sell_n_vol / tot_sell) * 100.0 if tot_sell > 0 else None

    return {
        "real_buyer_power": round(buyer_power, 2) if buyer_power is not None else None,
        "real_seller_power": round(seller_power, 2) if seller_power is not None else None,
        "real_buyer_to_seller_ratio": round(ratio, 3) if ratio is not None else None,
        "real_money_flow_irt": round(money_flow_irt, 2) if money_flow_irt is not None else None,
        "legal_buy_share_pct": round(legal_buy_pct, 2) if legal_buy_pct is not None else None,
        "legal_sell_share_pct": round(legal_sell_pct, 2) if legal_sell_pct is not None else None,
    }


def compute_order_book_strength(best_limits: list[dict[str, Any]]) -> float | None:
    if not best_limits:
        return None
    demand_val = 0.0
    supply_val = 0.0
    for row in best_limits[:5]:
        demand_val += float(row.get("qTitMeDem") or 0.0) * float(row.get("pMeDem") or 0.0)
        supply_val += float(row.get("qTitMeOf") or 0.0) * float(row.get("pMeOf") or 0.0)
    total = demand_val + supply_val
    return round(max(-1.0, min(1.0, (demand_val - supply_val) / total)), 3) if total > 0 else 0.0


def build_field_availability(block: dict[str, Any]) -> dict[str, str]:
    return {k: ("available" if block.get(k) is not None else "unavailable") for k in IRAN_TRACKED_FIELDS}


def fetch_tse_live_iran_block(
    ins_code: str, last_close_irr: float, vol_vs_30d: float | None, *, sector_fallback: str | None = None
) -> dict[str, Any]:
    """Fetch live TSETMC client type, best limits, and EPS/PE/PB/sector with explicit data_availability map."""
    ct_raw = _get_json(f"https://cdn.tsetmc.com/api/ClientType/GetClientType/{ins_code}/1/0", timeout=10)
    ct_obj = ct_raw.get("clientType") if isinstance(ct_raw, dict) else None
    ct_metrics = compute_client_type_metrics(ct_obj, last_close_irr) if isinstance(ct_obj, dict) else {
        "real_buyer_power": None, "real_seller_power": None, "real_buyer_to_seller_ratio": None,
        "real_money_flow_irt": None, "legal_buy_share_pct": None, "legal_sell_share_pct": None,
    }

    bl_raw = _get_json(f"https://cdn.tsetmc.com/api/BestLimits/{ins_code}", timeout=10)
    bl_rows = bl_raw.get("bestLimits") if isinstance(bl_raw, dict) else []
    ob_strength = compute_order_book_strength(bl_rows if isinstance(bl_rows, list) else [])

    info_raw = _get_json(f"https://cdn.tsetmc.com/api/Instrument/GetInstrumentInfo/{ins_code}", timeout=10)
    info = info_raw.get("instrumentInfo") if isinstance(info_raw, dict) else {}
    eps_obj = info.get("eps") if isinstance(info, dict) else {}
    sec_obj = info.get("sector") if isinstance(info, dict) else {}

    eps = None
    pe = None
    pb = None
    sector_name = (sec_obj.get("lSecVal") if isinstance(sec_obj, dict) else None) or sector_fallback

    if isinstance(eps_obj, dict):
        raw_eps = eps_obj.get("estimatedEPS") or eps_obj.get("epsValue")
        if raw_eps not in (None, "", 0):
            try:
                eps = round(float(raw_eps), 2)
                if eps > 0 and last_close_irr > 0:
                    pe = round(last_close_irr / eps, 2)
            except Exception:
                pass
    if isinstance(info, dict) and info.get("pB") not in (None, ""):
        try:
            pb = round(float(info["pB"]), 2)
        except Exception:
            pass

    block: dict[str, Any] = {
        **ct_metrics,
        "pe_ratio": pe,
        "eps": eps,
        "pb_ratio": pb,
        "order_book_strength": ob_strength,
        "volume_vs_30d_avg": vol_vs_30d,
        "sector_name": str(sector_name).strip() if sector_name else None,
    }
    block["data_availability"] = build_field_availability(block)
    return block


def compute_market_breadth(stock_rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute market breadth (advancing/declining/A-D ratio/% above EMA20/net real money flow)."""
    total = len(stock_rows)
    adv = sum(1 for r in stock_rows if float(r.get("change_pct") or 0) > 0.1)
    dec = sum(1 for r in stock_rows if float(r.get("change_pct") or 0) < -0.1)
    unch = total - adv - dec
    ad_ratio = round(adv / dec, 2) if dec > 0 else (float(adv) if adv > 0 else None)

    ema_eligible = [r for r in stock_rows if r.get("above_ema20") is not None]
    pct_above = round((sum(1 for r in ema_eligible if r["above_ema20"]) / len(ema_eligible)) * 100.0, 1) if ema_eligible else None
    flows = [float(r["real_money_flow_irt"]) for r in stock_rows if r.get("real_money_flow_irt") is not None]
    net_flow = round(sum(flows), 2) if flows else None

    return {
        "total_stocks": total,
        "advancing": adv,
        "declining": dec,
        "unchanged": unch,
        "advance_decline_ratio": ad_ratio,
        "pct_above_ema20": pct_above,
        "net_real_money_flow_irt": net_flow,
    }


def compute_sector_rotation(stock_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Aggregate stock performance & smart-money flow by TSE sector and classify rotation phase."""
    by_sec: dict[str, list[dict[str, Any]]] = {}
    for r in stock_rows:
        sec = str(r.get("sector_name") or "سایر").strip()
        by_sec.setdefault(sec, []).append(r)

    out: list[dict[str, Any]] = []
    for sec, rows in by_sec.items():
        avg_chg = round(sum(float(r.get("change_pct") or 0.0) for r in rows) / len(rows), 2)
        tot_val = round(sum(float(r.get("trade_value_irt") or 0.0) for r in rows), 2)
        net_flow = round(sum(float(r.get("real_money_flow_irt") or 0.0) for r in rows), 2)
        ratios = [float(r["real_buyer_to_seller_ratio"]) for r in rows if r.get("real_buyer_to_seller_ratio") is not None]
        avg_ratio = round(sum(ratios) / len(ratios), 2) if ratios else None

        if avg_chg > 0 and net_flow >= 0:
            phase = "leading"
        elif avg_chg <= 0 and net_flow > 0:
            phase = "improving"
        elif avg_chg > 0 and net_flow < 0:
            phase = "weakening"
        else:
            phase = "lagging"

        out.append({
            "sector_name": sec,
            "stock_count": len(rows),
            "avg_change_pct": avg_chg,
            "total_value_irt": tot_val,
            "net_real_money_flow_irt": net_flow,
            "avg_buyer_power_ratio": avg_ratio,
            "phase": phase,
        })

    out.sort(key=lambda x: (x["net_real_money_flow_irt"], x["avg_change_pct"]), reverse=True)
    return out


def aggregate_data_availability(iran_blocks: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    total = len(iran_blocks)
    summary: dict[str, dict[str, Any]] = {}
    for field in IRAN_TRACKED_FIELDS:
        avail = sum(1 for b in iran_blocks if b.get(field) is not None)
        status = "unavailable" if avail == 0 else ("available" if avail == total else "partial")
        summary[field] = {"available_count": avail, "total_count": total, "status": status}
    return summary


def fetch_nobitex_usdt_irt_history(days: int = 240) -> pd.DataFrame | None:
    now_ts = int(time.time())
    data = _get_json(
        "https://api.nobitex.ir/market/udf/history",
        params={"symbol": "USDTIRT", "resolution": "D", "from": now_ts - days * 86400, "to": now_ts},
        timeout=12,
    )
    if not isinstance(data, dict) or data.get("s") != "ok":
        return None
    closes = data.get("c") or []
    if len(closes) < 20:
        return None
    return pd.DataFrame({
        "open": [float(x) / 10.0 for x in data.get("o", closes)],
        "high": [float(x) / 10.0 for x in data.get("h", closes)],
        "low": [float(x) / 10.0 for x in data.get("l", closes)],
        "close": [float(x) / 10.0 for x in closes],
        "volume": [float(x) for x in data.get("v", [0.0] * len(closes))],
    })


def fetch_tgju_daily_history(symbol: str, days: int = 240) -> pd.DataFrame | None:
    slug = TGJU_HISTORY_SLUGS.get(symbol)
    if not slug:
        return None
    data = _get_json(f"https://api.tgju.org/v1/market/indicator/summary-table-data/{slug}", params={"length": days, "start": 0}, timeout=12)
    rows = data.get("data") if isinstance(data, dict) else None
    if not isinstance(rows, list) or len(rows) < 20:
        return None
    records = []
    for r in reversed(rows):
        if not isinstance(r, list) or len(r) < 4:
            continue
        try:
            o = float(str(r[0]).replace(",", "")) / 10.0
            l = float(str(r[1]).replace(",", "")) / 10.0
            h = float(str(r[2]).replace(",", "")) / 10.0
            c = float(str(r[3]).replace(",", "")) / 10.0
            if c > 0:
                records.append({"open": o, "high": h, "low": l, "close": c, "volume": 0.0})
        except Exception:
            continue
    return pd.DataFrame(records) if len(records) >= 20 else None


def resample_daily_to_weekly(df_daily: pd.DataFrame) -> pd.DataFrame:
    if len(df_daily) < 10:
        return df_daily.copy()
    groups = df_daily.index // 5
    return df_daily.groupby(groups).agg(
        open=("open", "first"), high=("high", "max"), low=("low", "min"), close=("close", "last"), volume=("volume", "sum")
    ).reset_index(drop=True)
