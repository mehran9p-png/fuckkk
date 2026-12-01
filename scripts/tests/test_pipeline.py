import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from lib.indicators import build_signal, classify_regime, compute_indicators, make_synthetic_ohlcv, support_resistance_levels
from backtest_signals import simulate_strategy
from validate_schemas import validate_ai_output


class TestQuantAndValidation(unittest.TestCase):
    def test_indicators_and_signal_bounds(self):
        df = make_synthetic_ohlcv(101, 50000.0, bars=240)
        ind = compute_indicators(df)
        self.assertIsNotNone(ind["rsi_14"])
        self.assertGreaterEqual(ind["rsi_14"], 0.0)
        self.assertLessEqual(ind["rsi_14"], 100.0)
        regime = classify_regime(ind, len(df))
        sig = build_signal(ind, regime, support_resistance_levels(df), data_points=len(df))
        self.assertGreaterEqual(sig["composite_score"], 0.0)
        self.assertLessEqual(sig["composite_score"], 100.0)
        self.assertGreaterEqual(sig["confidence"], 0.0)
        self.assertLessEqual(sig["confidence"], 1.0)

    def test_backtest_honesty_caveats_present(self):
        df = make_synthetic_ohlcv(202, 1000.0, bars=300)
        res = simulate_strategy(df, "ema_trend_pullback", fee_slippage_bps=15.0)
        self.assertGreaterEqual(len(res["honesty_caveats"]), 1)
        self.assertLessEqual(res["max_drawdown_pct"], 0.0)

    def test_ai_validator_rejects_llm_model_confidence_and_bad_metric_ref(self):
        inp = {"items": [{"symbol": "BTC", "indicators": {"rsi_14": 55.2}}]}
        base_doc = {
            "schema_version": "1.1.0",
            "generated_at": "2026-12-01T12:00:00Z",
            "model_id": "gemini-2.5-flash",
            "language": "fa",
            "market_scope": "crypto",
            "headline_fa": "گزارش روزانه داده‌محور بازار رمزارزها",
            "summary_fa": "شاخص قدرت نسبی بیت‌کوین در سطح ۵۵.۲ قرار دارد و وضعیت بازار متعادل ارزیابی می‌شود.",
            "key_drivers": [
                {
                    "title_fa": "شاخص RSI",
                    "explanation_fa": "مقدار RSI عدد ۵۵.۲ را نشان می‌دهد.",
                    "metric_ref": "items[symbol=BTC].indicators.rsi_14",
                    "observed_value": 55.2,
                }
            ],
            "scenarios": {"bull_case_fa": "صعود", "base_case_fa": "خنثی", "bear_case_fa": "نزول"},
            "uncertainty_notes": ["داده‌های تاریخی تضمینی برای آینده نیستند."],
            "not_financial_advice_fa": "این گزارش صرفاً آموزشی است و مشاوره مالی محسوب نمی‌شود.",
        }
        self.assertEqual(validate_ai_output(base_doc, inp, raw_llm=True), [])
        self.assertTrue(len(validate_ai_output({**base_doc, "model_confidence": 0.9}, inp, raw_llm=True)) > 0)
        bad_ref = {**base_doc, "key_drivers": [{**base_doc["key_drivers"][0], "metric_ref": "items[symbol=BTC].indicators.nonexistent"}]}
        self.assertTrue(len(validate_ai_output(bad_ref, inp, raw_llm=True)) > 0)


if __name__ == "__main__":
    unittest.main()
