"""Validate JSON Schema Draft 2020-12 files, public/data snapshots, and AI metric_ref grounding."""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parents[1]
SCHEMAS_DIR = ROOT / "schemas"
PUBLIC_DATA_DIR = ROOT / "public" / "data"

DATA_DIR_SCHEMA_MAP = {
    "prices": "market-snapshot.schema.json",
    "analysis": "analysis-signal.schema.json",
    "backtests": "backtest-track-record.schema.json",
    "ai": "ai-analysis.schema.json",
    "news": "news-calendar.schema.json",
    "calendar": "news-calendar.schema.json",
}

_SELECTOR_RE = re.compile(r"^([a-zA-Z0-9_]+)\[([a-zA-Z0-9_]+)=([^\]]+)\]$")


def resolve_metric_ref(payload: Any, metric_ref: str) -> tuple[bool, Any]:
    """Resolve a dot-path with optional array index or key=value selector (e.g. items[symbol=BTC].indicators.rsi_14)."""
    current = payload
    for part in metric_ref.split("."):
        m = _SELECTOR_RE.match(part)
        if m:
            list_key, field, target = m.groups()
            if not isinstance(current, dict) or list_key not in current or not isinstance(current[list_key], list):
                return False, None
            match = next((el for el in current[list_key] if isinstance(el, dict) and str(el.get(field)) == target), None)
            if match is None:
                return False, None
            current = match
        elif isinstance(current, list) and part.isdigit():
            idx = int(part)
            if idx < 0 or idx >= len(current):
                return False, None
            current = current[idx]
        elif isinstance(current, dict) and part in current:
            current = current[part]
        else:
            return False, None
    return True, current


def validate_instance(instance: Any, schema_path: Path) -> list[str]:
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    errors = []
    for err in sorted(validator.iter_errors(instance), key=lambda e: list(e.path)):
        loc = ".".join(str(p) for p in err.path) or "<root>"
        errors.append(f"{loc}: {err.message}")
    return errors


def validate_ai_output(ai_json: dict[str, Any], input_payload: dict[str, Any], *, raw_llm: bool = True) -> list[str]:
    """Validate AI JSON against ai-analysis.schema.json, reject LLM-fabricated confidence, and verify every metric_ref."""
    errors: list[str] = []
    if raw_llm and ("model_confidence" in ai_json or "code_injected" in ai_json):
        errors.append("Raw LLM output must not contain 'model_confidence' or 'code_injected' (computed by code).")

    errors.extend(validate_instance(ai_json, SCHEMAS_DIR / "ai-analysis.schema.json"))

    for idx, driver in enumerate(ai_json.get("key_drivers", [])):
        ref = driver.get("metric_ref", "")
        found, actual = resolve_metric_ref(input_payload, ref)
        if not found:
            errors.append(f"key_drivers[{idx}].metric_ref '{ref}' does not exist in input payload.")
            continue
        observed = driver.get("observed_value")
        if isinstance(actual, (int, float)) and isinstance(observed, (int, float)):
            if abs(float(actual) - float(observed)) > 1e-6:
                errors.append(
                    f"key_drivers[{idx}].observed_value ({observed}) does not match payload value ({actual}) at '{ref}'."
                )
        elif str(actual) != str(observed):
            errors.append(
                f"key_drivers[{idx}].observed_value ({observed!r}) does not match payload value ({actual!r}) at '{ref}'."
            )
    return errors


def validate_all_schemas() -> list[str]:
    errors: list[str] = []
    for sf in sorted(SCHEMAS_DIR.glob("*.schema.json")):
        try:
            schema = json.loads(sf.read_text(encoding="utf-8"))
            Draft202012Validator.check_schema(schema)
            print(f"[SCHEMA OK] {sf.name}")
        except Exception as exc:
            errors.append(f"{sf.name}: {exc}")
    return errors


def validate_public_data() -> list[str]:
    errors: list[str] = []
    if not PUBLIC_DATA_DIR.exists():
        return errors
    for subdir, schema_name in DATA_DIR_SCHEMA_MAP.items():
        target_dir = PUBLIC_DATA_DIR / subdir
        if not target_dir.exists():
            continue
        schema_path = SCHEMAS_DIR / schema_name
        for jf in sorted(target_dir.glob("*.json")):
            data = json.loads(jf.read_text(encoding="utf-8"))
            file_errors = validate_instance(data, schema_path)
            if file_errors:
                for fe in file_errors:
                    errors.append(f"{jf.relative_to(ROOT)} -> {fe}")
            else:
                print(f"[DATA OK] {jf.relative_to(ROOT)}")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate JSON Schemas, public/data JSON files, and AI payloads.")
    parser.add_argument("--ai-file", type=Path, help="Optional AI output JSON file to validate.")
    parser.add_argument("--input-file", type=Path, help="Input payload JSON file for metric_ref grounding check.")
    parser.add_argument("--post-injected", action="store_true", help="Allow code_injected block on --ai-file.")
    args = parser.parse_args()

    errors = validate_all_schemas()
    errors.extend(validate_public_data())

    if args.ai_file:
        if not args.input_file:
            print("--input-file is required with --ai-file", file=sys.stderr)
            return 2
        ai_data = json.loads(args.ai_file.read_text(encoding="utf-8"))
        inp_data = json.loads(args.input_file.read_text(encoding="utf-8"))
        ai_errs = validate_ai_output(ai_data, inp_data, raw_llm=not args.post_injected)
        if ai_errs:
            errors.extend(ai_errs)
        else:
            print(f"[AI OK] {args.ai_file}")

    if errors:
        print("\nValidation failed:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
