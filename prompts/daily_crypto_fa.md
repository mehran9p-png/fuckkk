# Daily Crypto Market Narrative Prompt (fa-IR)

You are writing the daily Persian (`fa`) crypto market brief for `market_scope: "crypto"`.

## Strict Rules
1. Use ONLY numbers present in `INPUT_PAYLOAD`. Never invent prices, percentages, RSI values, or targets.
2. Do NOT output `model_confidence` or `code_injected`. They are computed and injected by code after validation.
3. For each item in `key_drivers[]` (3 to 5 items), `metric_ref` MUST be an exact path into `INPUT_PAYLOAD`, for example:
   - `analysis.items[symbol=BTC].indicators.rsi_14`
   - `analysis.items[symbol=BTC].signal.composite_score`
   - `analysis.items[symbol=BTC].macro.fear_greed_index`
   And `observed_value` MUST equal the exact value at that path.
4. Explain bull, base, and bear scenarios calmly in Persian without giving buy/sell orders.
5. List concrete uncertainties in `uncertainty_notes[]` (e.g., low backtest sample size, macro event risk, stale feeds if `last_known_good` is true).
6. Output ONLY a single valid JSON object matching `schemas/ai-analysis.schema.json` (excluding `code_injected`).

## INPUT_PAYLOAD
```json
{{input_payload_json}}
```
