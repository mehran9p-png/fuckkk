# Prompt Templates (Module 5 — AI Layer)

All prompts follow the **Code-Computes, LLM-Explains** rule:
1. Python scripts compute all technical indicators, regimes, backtest win rates, and portfolio metrics.
2. The LLM receives a read-only JSON payload and must produce output matching `schemas/ai-analysis.schema.json`.
3. Every `key_drivers[]` item must cite an exact `metric_ref` from the input payload.
4. Any response that fails JSON Schema validation is rejected by GitHub Actions and never published.
