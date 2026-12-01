"""Module 5 — Daily AI Layer: calls Gemini API with computed indicators & news, validates raw LLM output
strictly against ai-analysis.schema.json + metric_ref existence, then injects code-computed model_confidence.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from validate_schemas import resolve_metric_ref, validate_ai_output

PROMPTS_DIR = ROOT / "prompts"
DATA_DIR = ROOT / "public" / "data"
AI_OUT_DIR = DATA_DIR / "ai"

DEFAULT_MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
DISCLAIMER_FA = "این گزارش صرفاً تحلیل داده‌محور و آموزشی است و مشاوره مالی یا توصیه خرید و فروش محسوب نمی‌شود."


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def load_json_if_exists(path: Path) -> dict[str, Any]:
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return {}


def build_input_payload(scope: str) -> dict[str, Any]:
    prices = load_json_if_exists(DATA_DIR / "prices" / "latest.json")
    analysis = load_json_if_exists(DATA_DIR / "analysis" / f"{scope}.json")
    backtests = load_json_if_exists(DATA_DIR / "backtests" / "latest.json")
    news_cal = load_json_if_exists(DATA_DIR / "news" / "latest.json")

    # Keep daily timeframe items (top 15) so prompt stays focused and within token budget
    daily_items = [it for it in analysis.get("items", []) if it.get("timeframe") == "1d"][:15]
    if not daily_items:
        daily_items = analysis.get("items", [])[:15]

    scope_bt = [r for r in backtests.get("by_signal_type", []) if r.get("market_scope") == scope]
    top_news = news_cal.get("news", [])[:8]

    return {
        "generated_at": utc_now_iso(),
        "market_scope": scope,
        "prices": {
            "last_known_good": prices.get("last_known_good", False),
            "fx_rates": prices.get("fx_rates", {}),
            "source_health": prices.get("source_health", []),
        },
        "analysis": {
            "items": daily_items,
            "correlation_matrix": analysis.get("correlation_matrix", {}),
        },
        "backtests": {
            "by_signal_type": scope_bt,
        },
        "news": top_news,
    }


def compute_code_injected_metadata(input_payload: dict[str, Any]) -> dict[str, Any]:
    items = input_payload.get("analysis", {}).get("items", [])
    confs = [float(it["signal"]["confidence"]) for it in items if it.get("signal", {}).get("confidence") is not None]
    avg_conf = sum(confs) / len(confs) if confs else 0.35

    if input_payload.get("prices", {}).get("last_known_good"):
        avg_conf = max(0.15, avg_conf - 0.15)

    bt_rows = input_payload.get("backtests", {}).get("by_signal_type", [])
    total_samples = sum(int(r.get("sample_size") or 0) for r in bt_rows)
    if total_samples > 0:
        weighted_wr = sum(float(r.get("win_rate") or 0.0) * int(r.get("sample_size") or 0) for r in bt_rows) / total_samples
        lookback = max(int(r.get("lookback_days") or 0) for r in bt_rows)
    else:
        weighted_wr = None
        lookback = 0

    if total_samples < 20:
        avg_conf = min(avg_conf, 0.45)

    return {
        "model_confidence": round(max(0.0, min(1.0, avg_conf)), 2),
        "past_accuracy_ref": {
            "win_rate": round(weighted_wr, 4) if weighted_wr is not None else None,
            "sample_size": total_samples,
            "lookback_days": lookback,
        },
    }


def build_mock_llm_response(scope: str, input_payload: dict[str, Any]) -> dict[str, Any]:
    """Deterministic mock LLM JSON referencing actual keys from input_payload (for offline CI/tests)."""
    now = utc_now_iso()
    items = input_payload.get("analysis", {}).get("items", [])
    drivers: list[dict[str, Any]] = []

    if items:
        first = items[0]
        sym = first["symbol"]
        score_ref = f"analysis.items[symbol={sym}].signal.composite_score"
        ok, val = resolve_metric_ref(input_payload, score_ref)
        if ok:
            drivers.append({
                "title_fa": f"امتیاز ترکیبی {sym}",
                "explanation_fa": f"امتیاز ترکیبی محاسبه‌شده برای {sym} برابر {val} از ۱۰۰ است که وضعیت فعلی روند و مومنتوم را نشان می‌دهد.",
                "metric_ref": score_ref,
                "observed_value": val,
            })
        rsi_ref = f"analysis.items[symbol={sym}].indicators.rsi_14"
        ok_r, val_r = resolve_metric_ref(input_payload, rsi_ref)
        if ok_r and val_r is not None:
            drivers.append({
                "title_fa": f"شاخص RSI(14) برای {sym}",
                "explanation_fa": f"مقدار RSI در تایم‌فریم روزانه عدد {val_r} را ثبت کرده است.",
                "metric_ref": rsi_ref,
                "observed_value": val_r,
            })

    if scope == "iran":
        fx_ref = "prices.fx_rates.usd_to_irt"
        ok_fx, val_fx = resolve_metric_ref(input_payload, fx_ref)
        if ok_fx:
            drivers.append({
                "title_fa": "نرخ دلار آزاد",
                "explanation_fa": f"نرخ مرجع دلار در آخرین اسنپ‌شات برابر {val_fx} تومان ثبت شده است.",
                "metric_ref": fx_ref,
                "observed_value": val_fx,
            })

    if not drivers:
        drivers.append({
            "title_fa": "وضعیت اسنپ‌شات بازار",
            "explanation_fa": "داده‌های اسنپ‌شات بازار برای ارزیابی روزانه بارگذاری شده است.",
            "metric_ref": "market_scope",
            "observed_value": scope,
        })

    return {
        "schema_version": "1.1.0",
        "generated_at": now,
        "model_id": f"{DEFAULT_MODEL}-mock",
        "language": "fa",
        "market_scope": scope,
        "headline_fa": f"گزارش روزانه داده‌محور بازار {'رمزارزها' if scope == 'crypto' else 'ایران'}",
        "summary_fa": "این جمع‌بندی صرفاً بر اساس شاخص‌های محاسبه‌شده در کد و آمار بک‌تست تولید شده است و هیچ عدد جدیدی خارج از داده‌های ورودی اضافه نشده است.",
        "key_drivers": drivers,
        "scenarios": {
            "bull_case_fa": "در صورت حفظ سطوح حمایتی و بهبود حجم معاملات، احتمال تداوم مومنتوم مثبت وجود دارد.",
            "base_case_fa": "نوسان محدود در بازه فعلی تا مشخص شدن کاتالیزورهای جدید کلان.",
            "bear_case_fa": "از دست رفتن حمایت‌های کلیدی و کاهش تقاضا می‌تواند منجر به اصلاح عمیق‌تر شود.",
        },
        "uncertainty_notes": [
            "عملکرد تاریخی بک‌تست تضمینی برای آینده نیست و در شرایط اخبار ناگهانی ممکن است خطا افزایش یابد.",
            "در صورت فعال بودن حالت last_known_good، برخی قیمت‌ها ممکن است با تأخیر به‌روزرسانی شده باشند.",
        ],
        "not_financial_advice_fa": DISCLAIMER_FA,
    }


def call_gemini(system_prompt: str, user_prompt: str, model_id: str) -> dict[str, Any]:
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY environment variable is not set.")
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=api_key)
    resp = client.models.generate_content(
        model=model_id,
        contents=user_prompt,
        config=types.GenerateContentConfig(
            system_instruction=system_prompt,
            temperature=0.2,
            response_mime_type="application/json",
        ),
    )
    text = (resp.text or "").strip()
    return json.loads(text)


def run_scope(scope: str, *, mock: bool, max_retries: int = 2) -> Path:
    input_payload = build_input_payload(scope)
    sys_prompt = (PROMPTS_DIR / "system_honesty_guardrails.md").read_text(encoding="utf-8")
    tmpl_name = "daily_crypto_fa.md" if scope == "crypto" else "daily_iran_fa.md"
    user_prompt = (PROMPTS_DIR / tmpl_name).read_text(encoding="utf-8").replace(
        "{{input_payload_json}}", json.dumps(input_payload, ensure_ascii=False)
    )

    last_errors: list[str] = []
    raw_output: dict[str, Any] | None = None

    for attempt in range(max_retries + 1):
        if mock:
            candidate = build_mock_llm_response(scope, input_payload)
        else:
            prompt_to_send = user_prompt
            if last_errors:
                prompt_to_send += "\n\nPREVIOUS VALIDATION ERRORS (fix ALL of these strictly):\n- " + "\n- ".join(last_errors)
            candidate = call_gemini(sys_prompt, prompt_to_send, DEFAULT_MODEL)

        errs = validate_ai_output(candidate, input_payload, raw_llm=True)
        if not errs:
            raw_output = candidate
            break
        last_errors = errs
        print(f"[{scope}] Attempt {attempt + 1} failed validation: {errs}", file=sys.stderr)

    if raw_output is None:
        raise RuntimeError(f"AI output for {scope} failed strict schema/metric_ref validation: {last_errors}")

    # Deterministically inject model_confidence & past_accuracy_ref from code
    final_doc = dict(raw_output)
    final_doc["code_injected"] = compute_code_injected_metadata(input_payload)

    post_errs = validate_ai_output(final_doc, input_payload, raw_llm=False)
    if post_errs:
        raise RuntimeError(f"Post-injection validation failed for {scope}: {post_errs}")

    AI_OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = AI_OUT_DIR / f"{scope}.json"
    out_path.write_text(json.dumps(final_doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {out_path} (model_confidence={final_doc['code_injected']['model_confidence']})")
    return out_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Module 5 daily Gemini AI layer with strict validation.")
    parser.add_argument("--scope", choices=["crypto", "iran", "all"], default="all")
    parser.add_argument("--mock", action="store_true", help="Run offline mock LLM response through full validator.")
    args = parser.parse_args()

    scopes = ["crypto", "iran"] if args.scope == "all" else [args.scope]
    for sc in scopes:
        run_scope(sc, mock=args.mock)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
