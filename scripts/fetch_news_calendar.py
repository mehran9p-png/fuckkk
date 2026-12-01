"""Fetch crypto & macro RSS headlines and build public/data/news/latest.json conforming to news-calendar.schema.json."""
from __future__ import annotations

import argparse
import hashlib
import json
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import requests

ROOT = Path(__file__).resolve().parents[1]
OUT_PATH = ROOT / "public" / "data" / "news" / "latest.json"

RSS_FEEDS = [
    ("CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/", ["crypto", "macro"]),
    ("Cointelegraph", "https://cointelegraph.com/rss", ["crypto"]),
]

POS_WORDS = {"surge", "rally", "gain", "bull", "approval", "etf", "inflow", "record", "growth", "adoption"}
NEG_WORDS = {"crash", "drop", "hack", "exploit", "lawsuit", "ban", "outflow", "recession", "inflation", "default"}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def score_sentiment(title: str) -> tuple[str, float]:
    words = {w.strip(".,!?:;()[]\"'").lower() for w in title.split()}
    pos = len(words & POS_WORDS)
    neg = len(words & NEG_WORDS)
    if pos == neg:
        return "neutral", 0.0
    score = max(-1.0, min(1.0, (pos - neg) / max(pos + neg, 1)))
    return ("positive" if score > 0 else "negative"), round(score, 2)


def fetch_rss() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for source_name, url, tags in RSS_FEEDS:
        try:
            resp = requests.get(url, timeout=12, headers={"User-Agent": "WealthMarketIntelBot/1.1"})
            resp.raise_for_status()
            root = ET.fromstring(resp.text)
            for item in root.findall(".//item")[:10]:
                title = (item.findtext("title") or "").strip()
                link = (item.findtext("link") or "").strip()
                pub = (item.findtext("pubDate") or "").strip()
                if not title or not link:
                    continue
                try:
                    dt = parsedate_to_datetime(pub).astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
                except Exception:
                    dt = utc_now_iso()
                label, score = score_sentiment(title)
                items.append({
                    "id": hashlib.sha256(link.encode("utf-8")).hexdigest()[:12],
                    "title": title,
                    "source": source_name,
                    "url": link,
                    "published_at": dt,
                    "sentiment_label": label,
                    "sentiment_score": score,
                    "market_tags": tags,
                })
        except Exception:
            continue
    return items


def build_payload(mock: bool) -> dict[str, Any]:
    now = utc_now_iso()
    if mock:
        news = [
            {
                "id": "mock0001",
                "title": "Bitcoin spot ETF sees steady institutional inflow",
                "source": "MockWire",
                "url": "https://example.com/news/1",
                "published_at": now,
                "sentiment_label": "positive",
                "sentiment_score": 1.0,
                "market_tags": ["crypto", "macro"],
            }
        ]
    else:
        news = fetch_rss()

    calendar_events = [
        {
            "id": "cal_us_cpi",
            "title": "US CPI YoY Release",
            "country": "US",
            "impact": "high",
            "scheduled_at": now,
            "forecast": None,
            "previous": None,
            "actual": None,
        }
    ]
    return {
        "schema_version": "1.0.0",
        "generated_at": now,
        "news": news,
        "calendar_events": calendar_events,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mock", action="store_true")
    args = parser.parse_args()
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = build_payload(args.mock)
    OUT_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_PATH} ({len(payload['news'])} news, {len(payload['calendar_events'])} events)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
