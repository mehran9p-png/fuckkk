import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import analyze_crypto as ac
from lib.indicators import compute_volume_profile, detect_rsi_divergence


class TestItem4CryptoFullAnalysis(unittest.TestCase):
    def test_volume_profile_poc_and_value_area_ordering(self):
        prices = np.concatenate([np.full(30, 100.0), np.linspace(90.0, 120.0, 30)])
        vols = np.concatenate([np.full(30, 5000.0), np.full(30, 100.0)])
        df = pd.DataFrame({"open": prices, "high": prices + 0.5, "low": prices - 0.5, "close": prices, "volume": vols})
        vp = compute_volume_profile(df)
        self.assertIsNotNone(vp["vp_poc"])
        self.assertLessEqual(vp["vp_val"], vp["vp_poc"])
        self.assertLessEqual(vp["vp_poc"], vp["vp_vah"])
        self.assertAlmostEqual(vp["vp_poc"], 100.0, delta=2.0)

    def test_rsi_divergence_bullish_and_bearish(self):
        # Explicit bullish divergence: 2 local price lows (100 -> 90) while RSI rises (25 -> 38)
        closes = [110, 108, 105, 100, 106, 110, 108, 102, 95, 90, 96, 102, 105, 108, 110, 112, 113, 114, 115, 116]
        rsis =   [50,  45,  35,  25,  42,  50,  48,  44,  40, 38, 45, 50,  52,  54,  55,  56,  57,  58,  59,  60]
        df = pd.DataFrame({"open": closes, "high": closes, "low": closes, "close": closes, "volume": [100] * len(closes)})
        self.assertEqual(detect_rsi_divergence(df, pd.Series(rsis)), "bullish")

        # Explicit bearish divergence: 2 local price highs (100 -> 115) while RSI falls (78 -> 62)
        closes_b = [90, 94, 97, 100, 95, 92, 96, 105, 110, 115, 108, 102, 99, 97, 96, 95, 94, 93, 92, 91]
        rsis_b =   [50, 58, 68, 78,  60, 52, 55, 60,  61,  62,  55,  50,  48, 47, 46, 45, 44, 43, 42, 41]
        df_b = pd.DataFrame({"open": closes_b, "high": closes_b, "low": closes_b, "close": closes_b, "volume": [100] * len(closes_b)})
        self.assertEqual(detect_rsi_divergence(df_b, pd.Series(rsis_b)), "bearish")

    def test_combine_mtf_signals_and_boards(self):
        items = [
            {"symbol": "BTC", "timeframe": "1w", "indicators": {"close": 95000, "rsi_14": 60, "volatility_30d_annualized_pct": 55, "rsi_divergence": "none", "vp_poc": 90000}, "signal": {"composite_score": 80.0, "bias": "bullish", "confidence": 0.7, "risk_reward": 2.5}},
            {"symbol": "BTC", "timeframe": "1d", "indicators": {"close": 95000, "rsi_14": 62, "volatility_30d_annualized_pct": 55, "rsi_divergence": "bullish", "vp_poc": 90000}, "signal": {"composite_score": 74.0, "bias": "bullish", "confidence": 0.65, "risk_reward": 2.5}},
            {"symbol": "MEME", "timeframe": "1d", "indicators": {"close": 1.0, "rsi_14": 82, "volatility_30d_annualized_pct": 140, "rsi_divergence": "bearish", "vp_poc": 1.2}, "derivatives": {"funding_rate": 0.001}, "signal": {"composite_score": 30.0, "bias": "bearish", "confidence": 0.5, "risk_reward": 1.5}},
        ]
        mtf, boards = ac.combine_mtf_signals_and_boards(items)
        self.assertEqual(mtf[0]["symbol"], "BTC")
        self.assertEqual(mtf[0]["alignment"], "full_bullish")
        self.assertEqual(boards["top_opportunities"][0]["symbol"], "BTC")
        self.assertEqual(boards["high_risk_board"][0]["symbol"], "MEME")

    def test_live_crypto_analysis_never_uses_synthetic_when_offline(self):
        with patch("analyze_crypto.requests.get", side_effect=ConnectionError("offline")),              patch("analyze_crypto.make_synthetic_ohlcv", side_effect=AssertionError("Synthetic called in live mode!")):
            payload = ac.run_crypto_analysis(mock=False, max_symbols=3)
            self.assertEqual(payload["items"], [])
            self.assertEqual(payload["combined_mtf_signals"], [])


if __name__ == "__main__":
    unittest.main()
