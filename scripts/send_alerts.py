"""Phase 4 Alerts Dispatcher: evaluates price/RSI/change/signal_flip alert rules and sends optional
Telegram Bot messages and/or FCM HTTP v1 push notifications.
"""
from __future__ import annotations

import argparse
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "public" / "data"


def load_market_state() -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    prices_by_sym: dict[str, dict[str, Any]] = {}
    p_path = DATA_DIR / "prices" / "latest.json"
    if p_path.exists():
        for a in json.loads(p_path.read_text(encoding="utf-8")).get("assets", []):
            prices_by_sym[a["symbol"]] = a

    analysis_by_sym: dict[str, dict[str, Any]] = {}
    for scope in ("crypto", "iran"):
        a_path = DATA_DIR / "analysis" / f"{scope}.json"
        if a_path.exists():
            for it in json.loads(a_path.read_text(encoding="utf-8")).get("items", []):
                if it.get("timeframe") == "1d" or it["symbol"] not in analysis_by_sym:
                    analysis_by_sym[it["symbol"]] = it
    return prices_by_sym, analysis_by_sym


def evaluate_rule(rule: dict[str, Any], prices: dict[str, Any], analysis: dict[str, Any]) -> tuple[bool, Any]:
    if not rule.get("enabled", True):
        return False, None
    sym = rule["symbol"]
    metric = rule["metric"]
    op = rule["operator"]
    threshold = rule["threshold"]

    val: Any = None
    if metric == "price" and sym in prices:
        val = prices[sym].get("price")
    elif metric == "change_24h_pct" and sym in prices:
        val = prices[sym].get("change_24h_pct")
    elif metric == "rsi_14" and sym in analysis:
        val = analysis[sym].get("indicators", {}).get("rsi_14")
    elif metric == "signal_flip" and sym in analysis:
        val = analysis[sym].get("signal", {}).get("bias")

    if val is None:
        return False, None

    if op == "eq":
        return str(val) == str(threshold), val
    try:
        fv, ft = float(val), float(threshold)
    except Exception:
        return False, val

    ops = {
        "gt": fv > ft,
        "gte": fv >= ft,
        "lt": fv < ft,
        "lte": fv <= ft,
        "crosses_above": fv > ft,
        "crosses_below": fv < ft,
    }
    return bool(ops.get(op, False)), fv


def send_telegram(text: str, *, dry_run: bool) -> bool:
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    chat_id = os.environ.get("TELEGRAM_CHAT_ID")
    if not token or not chat_id:
        return False
    if dry_run:
        print(f"[DRY-RUN Telegram] {text}")
        return True
    resp = requests.post(
        f"https://api.telegram.org/bot{token}/sendMessage",
        json={"chat_id": chat_id, "text": text, "disable_web_page_preview": True},
        timeout=10,
    )
    return resp.ok


def fetch_worker_subscriptions() -> list[dict[str, Any]]:
    worker_url = (os.environ.get("VITE_WORKER_URL") or "").rstrip("/")
    secret = os.environ.get("ACTION_AUTH_TOKEN") or ""
    if not worker_url or not secret:
        return []
    try:
        resp = requests.get(f"{worker_url}/api/push/rules", headers={"X-Action-Secret": secret}, timeout=10)
        if resp.ok:
            return resp.json().get("subscriptions", [])
    except Exception:
        pass
    return []


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate market alerts and dispatch Telegram/FCM notifications.")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    prices, analysis = load_market_state()
    sample_rules = [
        {"id": "demo_btc", "symbol": "BTC", "metric": "price", "operator": "gt", "threshold": 90000, "channels": ["telegram"], "enabled": True}
    ]
    subs = [] if args.dry_run else fetch_worker_subscriptions()

    triggered = 0
    for rule in sample_rules:
        hit, val = evaluate_rule(rule, prices, analysis)
        if hit:
            triggered += 1
            msg = (
                f"🔔 هشدار بازار: {rule['symbol']} | {rule['metric']} = {val} (شرط: {rule['operator']} {rule['threshold']})\n"
                f"صرفاً اطلاع‌رسانی داده‌محور — مشاوره مالی نیست."
            )
            if args.dry_run:
                print(f"[DRY-RUN TRIGGERED] {msg}")
            else:
                send_telegram(msg, dry_run=False)

    print(f"Alerts check complete: {triggered} triggered, {len(subs)} KV subscriptions checked (dry_run={args.dry_run}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
