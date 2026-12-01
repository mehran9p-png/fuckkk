import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import fetch_prices as fp
from lib.resilience import CircuitBreaker, median_consensus_price


class TestItem2PriceEngineResilience(unittest.TestCase):
    def test_circuit_breaker_trips_persists_and_recovers(self):
        with tempfile.TemporaryDirectory() as td:
            state_file = Path(td) / "cb.json"
            cb = CircuitBreaker(state_file, failure_threshold=3, cooldown_sec=600)
            self.assertTrue(cb.allow_request("coingecko", now=1000.0))
            cb.record_failure("coingecko", "err1", now=1001.0)
            cb.record_failure("coingecko", "err2", now=1002.0)
            self.assertTrue(cb.allow_request("coingecko", now=1003.0))
            cb.record_failure("coingecko", "err3", now=1004.0)

            # Reload from disk to prove persistence across runs
            cb2 = CircuitBreaker(state_file, failure_threshold=3, cooldown_sec=600)
            self.assertEqual(cb2.get_status("coingecko"), "open")
            self.assertFalse(cb2.allow_request("coingecko", now=1100.0))
            # After cooldown -> half_open probe allowed
            self.assertTrue(cb2.allow_request("coingecko", now=1700.0))
            self.assertEqual(cb2.get_status("coingecko"), "half_open")
            cb2.record_success("coingecko")
            self.assertEqual(cb2.get_status("coingecko"), "closed")

    def test_median_consensus_rejects_glitch_outlier(self):
        quotes = {"coingecko": 95000.0, "binance": 95100.0, "bybit": 94950.0, "bad_feed": 950000.0}
        price, accepted, rejected = median_consensus_price(quotes, max_deviation_pct=15.0)
        self.assertEqual(price, 95000.0)
        self.assertEqual(set(accepted), {"coingecko", "binance", "bybit"})
        self.assertEqual(rejected, [("bad_feed", 950000.0)])

    def test_crypto_falls_back_to_bybit_okx_coincap(self):
        cfg = {"crypto": {"dynamic_source": {"endpoint": "https://cg.invalid", "params": {}}, "static_fallback_symbols": ["BTC"]}}
        with tempfile.TemporaryDirectory() as td:
            cb = CircuitBreaker(Path(td) / "cb.json")
            with patch("fetch_prices._fetch_coingecko", side_effect=RuntimeError("429")),                  patch("fetch_prices._fetch_binance", side_effect=RuntimeError("geo")),                  patch("fetch_prices._fetch_bybit", return_value={"BTC": {"name": "BTC", "price": 95100.0, "change_24h_pct": 1.0}}),                  patch("fetch_prices._fetch_okx", return_value={"BTC": {"name": "BTC", "price": 95000.0, "change_24h_pct": 1.1}}),                  patch("fetch_prices._fetch_coincap", return_value={"BTC": {"name": "Bitcoin", "price": 95050.0, "change_24h_pct": 1.0}}):
                assets, health = fp.fetch_crypto_assets(cfg, {}, {}, cb)
                self.assertEqual(len(assets), 1)
                self.assertEqual(assets[0]["price"], 95050.0)
                self.assertIn("bybit", assets[0]["source"])
                self.assertIn("okx", assets[0]["source"])
                self.assertIn("coincap", assets[0]["source"])

    def test_iran_routes_via_cloudflare_worker_and_rejects_outlier(self):
        cfg = {"iran": {"stocks": {"top_n": 10, "static_fallback_symbols": []}}}
        mock_proxy = {
            "quotes": [
                {"symbol": "USD_FREE", "name": "USD", "name_fa": "دلار", "market": "fx", "price": 72500.0, "source": "tgju"},
                {"symbol": "USD_FREE", "name": "USD", "name_fa": "دلار", "market": "fx", "price": 72700.0, "source": "bonbast"},
                {"symbol": "USD_FREE", "name": "USD", "name_fa": "دلار", "market": "fx", "price": 72600.0, "source": "alanchand"},
                {"symbol": "USD_FREE", "name": "USD", "name_fa": "دلار", "market": "fx", "price": 150000.0, "source": "glitch_src"},
            ],
            "health": [{"source": "tgju", "status": "green", "last_success_at": "2026-12-01T00:00:00Z", "failures_count": 0, "fallback_used": False, "error_message": None}],
        }
        with tempfile.TemporaryDirectory() as td:
            cb = CircuitBreaker(Path(td) / "cb.json")
            with patch.dict(os.environ, {"VITE_WORKER_URL": "https://test.workers.dev"}),                  patch("fetch_prices.http_get_json", return_value=mock_proxy) as mock_get:
                fx, assets, _ = fp.fetch_iran_fx_gold_and_tse(cfg, {}, None, {}, cb)
                mock_get.assert_called_once()
                self.assertIn("https://test.workers.dev/api/iran/proxy-prices", mock_get.call_args[0][0])
                self.assertEqual(fx["usd_to_irt"], 72600.0)
                usd_asset = next(a for a in assets if a["symbol"] == "USD_FREE")
                self.assertNotIn("glitch_src", usd_asset["source"])


if __name__ == "__main__":
    unittest.main()
