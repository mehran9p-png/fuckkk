# Daily Iran Market Narrative Prompt (fa-IR)

You are writing the daily Persian (`fa`) Iran market brief for `market_scope: "iran"` covering USD/IRT, 18K Gold, Emami Coin, TEDPIX, and liquid TSE stocks.

## Strict Rules
1. Use ONLY numbers present in `INPUT_PAYLOAD`. Never invent exchange rates, gold prices, P/E ratios, or money-flow numbers.
2. Do NOT output `model_confidence` or `code_injected`.
3. For each item in `key_drivers[]` (3 to 5 items), `metric_ref` MUST be an exact path into `INPUT_PAYLOAD`, for example:
   - `prices.fx_rates.usd_to_irt`
   - `analysis.items[symbol=فولاد].iran.real_buyer_to_seller_ratio`
   - `analysis.items[symbol=فولاد].signal.composite_score`
   And `observed_value` MUST equal the exact value at that path.
4. Highlight smart-money / real-vs-legal flow objectively when present, or state honestly when a feed is `last_known_good` / unavailable.
5. Output ONLY a single valid JSON object matching `schemas/ai-analysis.schema.json` (excluding `code_injected`).

## INPUT_PAYLOAD
```json
{{input_payload_json}}
```
