import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import backtest_signals as bt
from lib.indicators import make_synthetic_ohlcv


class TestPhaseABacktestIntegrity(unittest.TestCase):
    def test_zero_lookahead_future_perturbation_invariance(self):
        """Corrupting all bars after index t must NEVER change any signal flag on bars [0..t]."""
        df = make_synthetic_ohlcv(777, 40000.0, bars=300, drift=0.001, vol=0.025)
        cutoff = 200
        perturbed = df.copy()
        # Aggressively spike & crash future bars (cutoff+1 .. end)
        perturbed.loc[cutoff + 1 :, ["open", "high", "low", "close"]] *= 5.0
        perturbed.loc[cutoff + 1 :, "volume"] *= 20.0

        for sig_type in ["ema_trend_pullback", "rsi_mean_reversion", "breakout_momentum", "iran_smart_money_flow"]:
            base_flags = bt.compute_causal_signal_flags(df, sig_type).iloc[: cutoff + 1]
            pert_flags = bt.compute_causal_signal_flags(perturbed, sig_type).iloc[: cutoff + 1]
            self.assertTrue(
                base_flags.equals(pert_flags),
                f"Look-ahead leak detected in {sig_type}: signal flags before cutoff changed when future bars were modified!",
            )

    def test_stop_loss_checked_before_take_profit_same_bar(self):
        """When a single candle hits BOTH stop-loss and take-profit, conservative stop-first tie-break must win."""
        # Build flat warmup then a trigger bar followed by a giant outside bar hitting both SL and TP
        n = 80
        closes = np.linspace(100.0, 130.0, n)
        df = pd.DataFrame({
            "open": closes,
            "high": closes + 1.0,
            "low": closes - 1.0,
            "close": closes,
            "volume": np.full(n, 1000.0),
        })
        # Make bar 60 a clear breakout trigger
        df.loc[60, "close"] = 140.0
        df.loc[60, "high"] = 141.0
        # Entry bar 61 opens at 140, and swings wildly both down to 10 (SL) and up to 500 (TP)
        df.loc[61, "open"] = 140.0
        df.loc[61, "low"] = 10.0
        df.loc[61, "high"] = 500.0
        df.loc[61, "close"] = 300.0

        trades = bt.simulate_trades_window(df, "breakout_momentum", start_idx=60, end_idx=63, fee_slippage_bps=15.0)
        self.assertEqual(len(trades), 1)
        self.assertLess(trades[0], 0.0, "Expected conservative stop-loss exit (negative return) on ambiguous outside bar.")

    def test_oos_split_and_min_trades_threshold_flag(self):
        """Verify OOS split computes IS/OOS separately and flags insufficient_sample when OOS trades < threshold."""
        df = make_synthetic_ohlcv(909, 50000.0, bars=260, drift=0.0005, vol=0.02)
        res = bt.evaluate_universe_oos(
            {"BTC": df},
            "rsi_mean_reversion",
            "crypto",
            data_source="unit_test_fixture",
            lookback_days=260,
            fee_slippage_bps=15.0,
            min_trades_threshold=50,
            oos_ratio=0.30,
        )
        self.assertIn("in_sample", res)
        self.assertIn("out_of_sample", res)
        self.assertEqual(res["sample_size"], res["out_of_sample"]["sample_size"])
        self.assertTrue(res["insufficient_sample"])
        self.assertTrue(any("INSUFFICIENT SAMPLE" in c for c in res["honesty_caveats"]))

    def test_live_path_never_uses_synthetic_data_on_network_failure(self):
        """If Binance fails in live mode (mock=False), live path must NOT fall back to synthetic data."""
        with patch("backtest_signals.requests.get", side_effect=ConnectionError("offline")),              patch("backtest_signals.make_synthetic_ohlcv", side_effect=AssertionError("Synthetic data called in live path!")):
            payload = bt.run_backtests(mock=False, lookback_days=365, max_symbols=2)
            for row in payload["by_signal_type"]:
                self.assertEqual(row["sample_size"], 0)
                self.assertEqual(row["symbols_tested"], [])
                self.assertTrue(row["insufficient_sample"])
                self.assertNotEqual(row["data_source"], "mock_offline_test")


if __name__ == "__main__":
    unittest.main()
