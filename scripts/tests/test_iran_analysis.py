import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import analyze_iran as ai_iran
from lib.tsetmc_client import (
    compute_client_type_metrics,
    compute_market_breadth,
    compute_order_book_strength,
    compute_sector_rotation,
    fetch_tse_live_iran_block,
    resample_daily_to_weekly,
)


class TestItem5IranAnalysis(unittest.TestCase):
    def test_live_iran_block_populates_pe_eps_real_legal_and_marks_unavailable(self):
        def fake_get(url, **_kwargs):
            if "GetClientType" in url:
                return {"clientType": {"buy_I_Volume": 10_000_000, "sell_I_Volume": 5_000_000, "buy_N_Volume": 0, "sell_N_Volume": 5_000_000, "buy_CountI": 100, "sell_CountI": 100}}
            if "BestLimits" in url:
                return {"bestLimits": [{"qTitMeDem": 1000, "pMeDem": 5000, "qTitMeOf": 200, "pMeOf": 5000}]}
            if "GetInstrumentInfo" in url:
                # Provide estimatedEPS and sector, omit pB intentionally to verify unavailable marking
                return {"instrumentInfo": {"eps": {"estimatedEPS": 500}, "sector": {"lSecVal": "فلزات اساسی"}}}
            return None

        with patch("lib.tsetmc_client._get_json", side_effect=fake_get):
            block = fetch_tse_live_iran_block("12345", last_close_irr=5000.0, vol_vs_30d=1.8)
            self.assertEqual(block["eps"], 500.0)
            self.assertEqual(block["pe_ratio"], 10.0)
            self.assertIsNone(block["pb_ratio"])
            self.assertEqual(block["real_buyer_to_seller_ratio"], 2.0)
            self.assertEqual(block["sector_name"], "فلزات اساسی")
            self.assertEqual(block["data_availability"]["pe_ratio"], "available")
            self.assertEqual(block["data_availability"]["eps"], "available")
            self.assertEqual(block["data_availability"]["real_buyer_power"], "available")
            self.assertEqual(block["data_availability"]["pb_ratio"], "unavailable")

    def test_market_breadth_and_sector_rotation(self):
        rows = [
            {"symbol": "فولاد", "sector_name": "فلزات اساسی", "change_pct": 2.0, "trade_value_irt": 100, "above_ema20": True, "real_money_flow_irt": 500, "real_buyer_to_seller_ratio": 1.6},
            {"symbol": "فملی", "sector_name": "فلزات اساسی", "change_pct": 1.0, "trade_value_irt": 80, "above_ema20": True, "real_money_flow_irt": 300, "real_buyer_to_seller_ratio": 1.4},
            {"symbol": "شپنا", "sector_name": "پالایشی", "change_pct": -1.5, "trade_value_irt": 60, "above_ema20": False, "real_money_flow_irt": -200, "real_buyer_to_seller_ratio": 0.7},
        ]
        breadth = compute_market_breadth(rows)
        self.assertEqual(breadth["advancing"], 2)
        self.assertEqual(breadth["declining"], 1)
        self.assertEqual(breadth["advance_decline_ratio"], 2.0)
        self.assertEqual(breadth["net_real_money_flow_irt"], 600.0)

        sectors = compute_sector_rotation(rows)
        self.assertEqual(sectors[0]["sector_name"], "فلزات اساسی")
        self.assertEqual(sectors[0]["phase"], "leading")
        self.assertEqual(sectors[1]["sector_name"], "پالایشی")
        self.assertEqual(sectors[1]["phase"], "lagging")

    def test_live_iran_analysis_never_calls_synthetic_when_offline(self):
        with patch("lib.tsetmc_client.requests.get", side_effect=ConnectionError("offline")),              patch("analyze_iran.make_synthetic_ohlcv", side_effect=AssertionError("Synthetic called in live mode!")):
            payload = ai_iran.run_iran_analysis(mock=False, max_stocks=5)
            self.assertEqual(payload["items"], [])
            self.assertEqual(payload["sector_rotation"], [])
            self.assertIsNone(payload["market_breadth"])


if __name__ == "__main__":
    unittest.main()
